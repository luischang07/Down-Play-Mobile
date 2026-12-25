package com.downplay.plugin

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * Headless offscreen WebView scraper matching desktop `webview_import`:
 * loads Spotify, Amazon Music, or Apple Music in a desktop-UA WebView,
 * injects the provider scraper before page scripts run, and resolves with raw scraped JSON.
 */
object HeadlessPlaylistScraper {
    private const val CHROME_DESKTOP_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    private const val TIMEOUT_MS = 95_000L

    @SuppressLint("SetJavaScriptEnabled")
    fun scrape(
        activity: Activity,
        provider: String,
        url: String,
        onComplete: (scrapedJson: String?, error: String?) -> Unit
    ) {
        val normProvider = provider.lowercase()
        if (ProviderNavigationPolicy.classify(normProvider, url) != ProviderNavigationPolicy.Decision.ALLOW) {
            onComplete(null, "Disallowed target URL for provider $normProvider")
            return
        }

        val script = loadScraperScript(activity, normProvider)
        if (script == null) {
            onComplete(null, "Unsupported scraper provider: $normProvider")
            return
        }

        val nonce = secureRandomHex(16)
        val renderedScript = script
            .replace("__DOWNPLAY_NONCE__", nonce)
            .replace("__DOWNPLAY_BRIDGE_HOST__", BridgeChunkAssembler.BRIDGE_HOST)
        val assembler = BridgeChunkAssembler(nonce)

        activity.runOnUiThread {
            val decor = activity.window?.decorView as? ViewGroup
            if (decor == null || activity.isFinishing || activity.isDestroyed) {
                onComplete(null, "Activity unavailable for WebView scrape")
                return@runOnUiThread
            }

            val mainHandler = Handler(Looper.getMainLooper())
            var finished = false
            var webView: WebView? = null
            var timeoutRunnable: Runnable? = null

            fun finishWith(json: String?, err: String?) {
                if (finished) return
                finished = true
                timeoutRunnable?.let { mainHandler.removeCallbacks(it) }
                val wv = webView
                webView = null
                if (wv != null) {
                    runCatching {
                        wv.stopLoading()
                        wv.loadUrl("about:blank")
                        wv.webViewClient = WebViewClient()
                        wv.webChromeClient = null
                        (wv.parent as? ViewGroup)?.removeView(wv)
                        wv.removeAllViews()
                        wv.destroy()
                    }
                }
                onComplete(json, err)
            }

            val wv = try {
                WebView(activity)
            } catch (e: Exception) {
                finishWith(null, "Failed to create WebView: ${e.message}")
                return@runOnUiThread
            }
            webView = wv

            // True 1280x960 CSS desktop viewport kept on-screen behind the opaque app window
            // so Chromium runs IntersectionObserver & virtualized pagination (Spotify/Amazon) at full speed
            val density = activity.resources.displayMetrics.density.coerceAtLeast(1f)
            val widthPx = (1280f * density).toInt()
            val heightPx = (960f * density).toInt()
            wv.layoutParams = FrameLayout.LayoutParams(widthPx, heightPx)
            wv.alpha = 0.01f
            wv.translationX = 0f
            wv.isFocusable = false
            wv.isFocusableInTouchMode = false
            wv.isClickable = false
            wv.setOnTouchListener { _, _ -> false }
            wv.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS

            val settings = wv.settings
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            @Suppress("DEPRECATION")
            settings.allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            settings.allowUniversalAccessFromFileURLs = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.userAgentString = CHROME_DESKTOP_UA

            if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
                runCatching {
                    WebSettingsCompat.setRequestedWithHeaderOriginAllowList(settings, emptySet())
                }
            }

            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                val origins = ProviderNavigationPolicy.scraperAllowedOrigins(normProvider)
                if (origins.isNotEmpty()) {
                    runCatching {
                        WebViewCompat.addDocumentStartJavaScript(wv, renderedScript, origins)
                    }
                }
            }

            wv.webChromeClient = WebChromeClient()
            wv.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val reqUrl = request?.url?.toString() ?: return true
                    return when (ProviderNavigationPolicy.classify(normProvider, reqUrl)) {
                        ProviderNavigationPolicy.Decision.BRIDGE -> {
                            if (request.isForMainFrame) {
                                when (val res = assembler.acceptUrl(reqUrl)) {
                                    is BridgeChunkAssembler.ChunkResult.Complete -> {
                                        finishWith(res.json, null)
                                    }
                                    else -> Unit
                                }
                            }
                            true
                        }
                        ProviderNavigationPolicy.Decision.ALLOW -> {
                            if (request.isForMainFrame &&
                                ProviderNavigationPolicy.isAuthRedirectUrl(normProvider, reqUrl)
                            ) {
                                finishWith(
                                    """{"domTracks":[],"apiTracks":[],"error":"AUTH_REQUIRED"}""",
                                    null
                                )
                                true
                            } else {
                                false
                            }
                        }
                        ProviderNavigationPolicy.Decision.DENY -> true
                    }
                }

                override fun onPageStarted(view: WebView?, pageUrl: String?, favicon: Bitmap?) {
                    super.onPageStarted(view, pageUrl, favicon)
                    if (pageUrl != null && ProviderNavigationPolicy.isAuthRedirectUrl(normProvider, pageUrl)) {
                        finishWith(
                            """{"domTracks":[],"apiTracks":[],"error":"AUTH_REQUIRED"}""",
                            null
                        )
                        return
                    }
                    if (pageUrl != null && ProviderNavigationPolicy.isScraperContentHost(normProvider, pageUrl)) {
                        wv.evaluateJavascript(renderedScript, null)
                    }
                }

                override fun onPageFinished(view: WebView?, pageUrl: String?) {
                    super.onPageFinished(view, pageUrl)
                    if (pageUrl != null && ProviderNavigationPolicy.isScraperContentHost(normProvider, pageUrl)) {
                        wv.evaluateJavascript(renderedScript, null)
                    }
                }
            }

            val runnable = Runnable {
                finishWith(null, "ERR_${normProvider.uppercase()}_TIMEOUT")
            }
            timeoutRunnable = runnable
            mainHandler.postDelayed(runnable, TIMEOUT_MS)

            decor.addView(wv, 0)
            wv.loadUrl(url)
        }
    }

    private fun loadScraperScript(activity: Activity, provider: String): String? {
        val fileName = when (provider) {
            "spotify" -> "spotify.js"
            "amazon" -> "amazon.js"
            "apple" -> "apple.js"
            else -> return null
        }
        return runCatching {
            val prelude = activity.assets.open("scrapers/bridge_prelude.js")
                .bufferedReader().use { it.readText() }
            val scraper = activity.assets.open("scrapers/$fileName")
                .bufferedReader().use { it.readText() }
            "(function() {\n$prelude\n$scraper\n})();"
        }.getOrNull()
    }
}
