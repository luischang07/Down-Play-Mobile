package com.downplay.plugin

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.File

/**
 * Reusable in-app WebView browser for:
 *  - YouTube sign-in -> Netscape `cookies.txt` export
 *  - Spotify / Amazon Music / Apple Music playlist scraping via injected desktop scrapers
 */
class LoginBrowserActivity : AppCompatActivity() {
    companion object {
        const val EXTRA_PROVIDER = "provider"
        const val EXTRA_URL = "url"
        const val EXTRA_SITE_DOMAIN = "siteDomain"

        const val RESULT_COOKIES_FILE = "cookiesFile"
        const val RESULT_SCRAPED_JSON = "scrapedJson"
        const val RESULT_ERROR = "error"

        private const val CHROME_MOBILE_UA =
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
        private const val CHROME_DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

        fun youtubeCookiesFile(activity: android.content.Context): File {
            return SiteCookieJar.siteCookiesFile(activity)
        }

        fun clearAllCookies(onDone: (() -> Unit)? = null) {
            val cm = CookieManager.getInstance()
            cm.removeAllCookies {
                cm.flush()
                onDone?.invoke()
            }
        }
    }

    private lateinit var provider: String
    private lateinit var targetUrl: String
    private var siteDomain: String = ""
    private lateinit var webView: WebView
    private lateinit var domainLabel: TextView
    private lateinit var desktopToggleBtn: Button
    private var desktopMode = false
    private var bridgeNonce: String = ""
    private var chunkAssembler: BridgeChunkAssembler? = null
    private var scraperScript: String? = null
    private var finished = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        provider = intent.getStringExtra(EXTRA_PROVIDER)?.lowercase() ?: "youtube"
        targetUrl = intent.getStringExtra(EXTRA_URL) ?: "https://accounts.google.com/ServiceLogin?service=youtube"
        siteDomain = intent.getStringExtra(EXTRA_SITE_DOMAIN)?.trim()?.lowercase() ?: ""
        if (siteDomain.isEmpty()) {
            siteDomain = runCatching {
                SiteCookieJar.normalizeRootDomain(java.net.URI(targetUrl).host ?: "")
            }.getOrDefault("")
        }
        desktopMode = provider == "amazon" || provider == "apple" || provider == "spotify" || provider == "site"

        val initialDecision = if (provider == "site") {
            ProviderNavigationPolicy.classifySiteLogin(targetUrl, siteDomain)
        } else {
            ProviderNavigationPolicy.classify(provider, targetUrl)
        }
        if (initialDecision != ProviderNavigationPolicy.Decision.ALLOW) {
            val out = Intent().apply {
                putExtra(RESULT_ERROR, "Disallowed target URL for provider $provider")
            }
            setResult(Activity.RESULT_CANCELED, out)
            finish()
            return
        }

        if (provider != "youtube" && provider != "site") {
            bridgeNonce = generateNonce()
            chunkAssembler = BridgeChunkAssembler(bridgeNonce)
            scraperScript = loadScraperScript(provider, bridgeNonce)
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0F111A"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#151826"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }

        val closeBtn = Button(this).apply {
            text = "✕"
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.TRANSPARENT)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setOnClickListener {
                setResult(Activity.RESULT_CANCELED)
                finish()
            }
        }

        domainLabel = TextView(this).apply {
            text = provider.replaceFirstChar { it.uppercase() }
            setTextColor(Color.parseColor("#E2E8F0"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            maxLines = 1
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = dp(8)
                marginEnd = dp(8)
            }
        }

        desktopToggleBtn = Button(this).apply {
            text = if (desktopMode) "Mobile" else "Desktop"
            setTextColor(Color.parseColor("#94A3B8"))
            setBackgroundColor(Color.TRANSPARENT)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setOnClickListener {
                desktopMode = !desktopMode
                text = if (desktopMode) "Mobile" else "Desktop"
                webView.settings.userAgentString = if (desktopMode) CHROME_DESKTOP_UA else CHROME_MOBILE_UA
                webView.reload()
            }
        }

        val doneBtn = Button(this).apply {
            text = "Done"
            setTextColor(Color.parseColor("#FB7185"))
            setBackgroundColor(Color.TRANSPARENT)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setOnClickListener { handleDoneClicked() }
        }

        toolbar.addView(closeBtn)
        toolbar.addView(domainLabel)
        toolbar.addView(desktopToggleBtn)
        toolbar.addView(doneBtn)

        webView = WebView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }

        root.addView(toolbar)
        root.addView(webView)
        setContentView(root)

        configureWebView()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    setResult(Activity.RESULT_CANCELED)
                    finish()
                }
            }
        })

        webView.loadUrl(targetUrl)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(webView, true)

        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        @Suppress("DEPRECATION")
        settings.allowFileAccessFromFileURLs = false
        @Suppress("DEPRECATION")
        settings.allowUniversalAccessFromFileURLs = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.userAgentString = if (desktopMode) CHROME_DESKTOP_UA else CHROME_MOBILE_UA

        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            runCatching {
                WebSettingsCompat.setRequestedWithHeaderOriginAllowList(settings, emptySet())
            }
        }

        if (provider != "youtube" && provider != "site") {
            scraperScript?.let { script ->
                if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                    val origins = ProviderNavigationPolicy.scraperAllowedOrigins(provider)
                    if (origins.isNotEmpty()) {
                        runCatching {
                            WebViewCompat.addDocumentStartJavaScript(webView, script, origins)
                        }
                    }
                }
            }
        }

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return true
                val decision = if (provider == "site") {
                    ProviderNavigationPolicy.classifySiteLogin(url, siteDomain)
                } else {
                    ProviderNavigationPolicy.classify(provider, url)
                }
                return when (decision) {
                    ProviderNavigationPolicy.Decision.BRIDGE -> {
                        if (request.isForMainFrame) {
                            handleBridgeUrl(url)
                        }
                        true
                    }
                    ProviderNavigationPolicy.Decision.ALLOW -> false
                    ProviderNavigationPolicy.Decision.DENY -> true
                }
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (provider != "youtube" && provider != "site" && url != null && ProviderNavigationPolicy.isScraperContentHost(provider, url)) {
                    scraperScript?.let { script ->
                        webView.evaluateJavascript(script, null)
                    }
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (url != null) {
                    runCatching {
                        domainLabel.text = java.net.URI(url).host ?: provider
                    }
                }
                if (provider == "youtube") {
                    if (hasYouTubeAuthCookies()) {
                        exportYouTubeCookiesAndFinish()
                    }
                } else if (provider != "site" && url != null && ProviderNavigationPolicy.isScraperContentHost(provider, url)) {
                    scraperScript?.let { script ->
                        webView.evaluateJavascript(script, null)
                    }
                }
            }
        }
    }

    private fun handleBridgeUrl(url: String) {
        val assembler = chunkAssembler ?: return
        when (val res = assembler.acceptUrl(url)) {
            is BridgeChunkAssembler.ChunkResult.Complete -> {
                if (finished) return
                finished = true
                val out = Intent().apply {
                    putExtra(RESULT_SCRAPED_JSON, res.json)
                }
                setResult(Activity.RESULT_OK, out)
                finish()
            }
            is BridgeChunkAssembler.ChunkResult.Rejected -> Unit
            else -> Unit
        }
    }

    private fun handleDoneClicked() {
        when (provider) {
            "youtube" -> exportYouTubeCookiesAndFinish()
            "site" -> exportSiteCookiesAndFinish()
            else -> {
                val currentUrl = webView.url
                if (currentUrl != null && ProviderNavigationPolicy.isScraperContentHost(provider, currentUrl)) {
                    scraperScript?.let { script ->
                        webView.evaluateJavascript(script, null)
                    }
                }
            }
        }
    }

    private fun hasYouTubeAuthCookies(): Boolean {
        val cm = CookieManager.getInstance()
        val ytCookies = cm.getCookie("https://www.youtube.com") ?: ""
        return ytCookies.contains("SAPISID=") || ytCookies.contains("__Secure-3PSID=")
    }

    private fun exportYouTubeCookiesAndFinish() {
        if (finished) return
        val cm = CookieManager.getInstance()
        cm.flush()

        val entries = mutableListOf<NetscapeCookieWriter.CookieEntry>()
        val domains = listOf(
            "youtube.com" to "https://www.youtube.com",
            "music.youtube.com" to "https://music.youtube.com",
            "google.com" to "https://www.google.com",
            "accounts.google.com" to "https://accounts.google.com"
        )
        for ((domain, url) in domains) {
            entries.addAll(NetscapeCookieWriter.parseHeaderString(domain, cm.getCookie(url)))
        }

        if (entries.isEmpty()) {
            val out = Intent().apply {
                putExtra(RESULT_ERROR, "No cookies captured yet. Sign in first.")
            }
            setResult(Activity.RESULT_CANCELED, out)
            finish()
            return
        }

        val outFile = SiteCookieJar.mergeAndSave(this, "youtube.com", entries)
        finished = true
        val out = Intent().apply {
            putExtra(RESULT_COOKIES_FILE, outFile.absolutePath)
        }
        setResult(Activity.RESULT_OK, out)
        finish()
    }

    private fun exportSiteCookiesAndFinish() {
        if (finished) return
        val cm = CookieManager.getInstance()
        cm.flush()

        val root = SiteCookieJar.normalizeRootDomain(siteDomain).ifEmpty { "youtube.com" }
        val targets = linkedMapOf<String, String>()
        targets[root] = "https://$root"
        targets["www.$root"] = "https://www.$root"
        targets["m.$root"] = "https://m.$root"
        if (root == "youtube.com") {
            targets["music.youtube.com"] = "https://music.youtube.com"
            targets["google.com"] = "https://www.google.com"
            targets["accounts.google.com"] = "https://accounts.google.com"
        } else if (root == "x.com") {
            targets["twitter.com"] = "https://twitter.com"
        }
        webView.url?.let { currentUrl ->
            runCatching {
                val host = java.net.URI(currentUrl).host?.lowercase()
                if (!host.isNullOrBlank()) {
                    targets[host] = "https://$host"
                }
            }
        }

        val entries = mutableListOf<NetscapeCookieWriter.CookieEntry>()
        val apexSeen = mutableSetOf<Pair<String, String>>()
        for ((domain, url) in targets) {
            val parsed = NetscapeCookieWriter.parseHeaderString(domain, cm.getCookie(url))
            val isApex = !domain.startsWith("www.", ignoreCase = true) &&
                !domain.startsWith("m.", ignoreCase = true) &&
                SiteCookieJar.normalizeRootDomain(domain) == domain.lowercase()
            for (entry in parsed) {
                val key = entry.name to entry.value
                if (isApex) {
                    apexSeen.add(key)
                    entries.add(entry)
                } else if (key !in apexSeen) {
                    entries.add(entry)
                }
            }
        }

        if (entries.isEmpty()) {
            val out = Intent().apply {
                putExtra(RESULT_ERROR, "No cookies captured yet. Sign in first.")
            }
            setResult(Activity.RESULT_CANCELED, out)
            finish()
            return
        }

        val outFile = SiteCookieJar.mergeAndSave(this, root, entries)
        finished = true
        val out = Intent().apply {
            putExtra(RESULT_COOKIES_FILE, outFile.absolutePath)
        }
        setResult(Activity.RESULT_OK, out)
        finish()
    }

    private fun loadScraperScript(provider: String, nonce: String): String? {
        val fileName = when (provider) {
            "spotify" -> "spotify.js"
            "amazon" -> "amazon.js"
            "apple" -> "apple.js"
            else -> return null
        }
        val prelude = assets.open("scrapers/bridge_prelude.js").bufferedReader().use { it.readText() }
        val scraper = assets.open("scrapers/$fileName").bufferedReader().use { it.readText() }
        return "(function() {\n$prelude\n$scraper\n})();"
            .replace("__DOWNPLAY_NONCE__", nonce)
            .replace("__DOWNPLAY_BRIDGE_HOST__", BridgeChunkAssembler.BRIDGE_HOST)
    }

    private fun generateNonce(): String {
        return secureRandomHex(16)
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            webView.onResume()
        }
    }

    override fun onPause() {
        if (::webView.isInitialized) {
            webView.onPause()
        }
        super.onPause()
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.apply {
                stopLoading()
                loadUrl("about:blank")
                webViewClient = WebViewClient()
                webChromeClient = null
                (parent as? ViewGroup)?.removeView(this)
                removeAllViews()
                destroy()
            }
        }
        super.onDestroy()
    }
}
