package com.downplay.plugin

import android.app.Activity
import android.app.DownloadManager
import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.Settings
import android.util.Rational
import android.view.OrientationEventListener
import android.view.Surface
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference

@InvokeArg
class YtDlpExecArgs {
    var taskId: String = ""
    var args: List<String> = emptyList()
    var onLine: Channel? = null
}

@InvokeArg
class TaskIdArgs {
    var taskId: String = ""
}

@InvokeArg
class FfmpegExecArgs {
    var args: List<String> = emptyList()
}

@InvokeArg
class PublishMediaArgs {
    var tempPath: String = ""
    var kind: String = "video"
    var subdir: String? = null
    var publicStorage: Boolean = true
}

@InvokeArg
class OverwriteMediaArgs {
    var targetPath: String = ""
    var tempPath: String = ""
}

@InvokeArg
class DeleteMediaArgs {
    var paths: List<String> = emptyList()
}

@InvokeArg
class LoginBrowserArgs {
    var provider: String = "youtube"
    var url: String = ""
    var siteDomain: String = ""
}

@InvokeArg
class SignOutSiteArgs {
    var domain: String = ""
}

@InvokeArg
class ScrapePlaylistArgs {
    var provider: String = ""
    var url: String = ""
}

@InvokeArg
class PlaybackStateArgs {
    var title: String = "Down-Play"
    var artist: String = ""
    var artworkUrl: String? = null
    var durationMs: Long = 0L
    var positionMs: Long = 0L
    var isPlaying: Boolean = false
    var hasPrevious: Boolean = false
    var hasNext: Boolean = false
}

@InvokeArg
class PathArg {
    var path: String = ""
}

@InvokeArg
class FullscreenArgs {
    var enabled: Boolean = false
    var landscape: Boolean = true
    var orientation: String? = null
}

@InvokeArg
class DownloadNotificationArgs {
    var activeCount: Int = 0
    var title: String = ""
    var progress: Int = 0
    var speed: String = ""
    var finishedTitle: String? = null
}

@InvokeArg
class EnterPipArgs {
    var aspectW: Int = 16
    var aspectH: Int = 9
}

@InvokeArg
class AutoPipArgs {
    var enabled: Boolean = false
}

@InvokeArg
class StatusBarStyleArgs {
    var light: Boolean = false
}

@TauriPlugin
class DownPlayPlugin(private val activity: Activity) : Plugin(activity) {
    companion object {
        private const val REQ_PICK_FOLDER = 9103
        private val SHAREABLE_EXTENSIONS = setOf(
            "mp3", "m4a", "aac", "ogg", "opus", "flac", "wav", "wma", "weba",
            "mp4", "mkv", "webm", "mov", "avi", "m4v", "3gp", "ts",
            "jpg", "jpeg", "png", "webp",
            "lrc", "vtt", "srt", "ass", "ssa"
        )

        @Volatile
        private var instance: WeakReference<DownPlayPlugin>? = null

        @Volatile
        private var hostWebView: WeakReference<WebView>? = null

        @Volatile
        var autoPipOnLeave: Boolean = false

        @Volatile
        private var lastPipAspectW: Int = 16

        @Volatile
        private var lastPipAspectH: Int = 9

        fun enterSystemPipFromHost() {
            instance?.get()?.enterSystemPipInternal(lastPipAspectW, lastPipAspectH)
        }

        private fun dispatchWebEvent(name: String, detailJson: String) {
            val wv = hostWebView?.get() ?: return
            wv.post {
                val js = "window.dispatchEvent(new CustomEvent('downplay:$name',{detail:$detailJson}));"
                runCatching { wv.evaluateJavascript(js, null) }
            }
        }

        private fun buildPipParams(aspectW: Int, aspectH: Int): PictureInPictureParams.Builder {
            val safeW = aspectW.coerceAtLeast(1)
            val safeH = aspectH.coerceAtLeast(1)
            // Android requires PiP aspect ratio within [1/2.39, 2.39/1]
            val ratioFloat = safeW.toFloat() / safeH.toFloat()
            val rational = when {
                ratioFloat > 2.35f -> Rational(235, 100)
                ratioFloat < 0.43f -> Rational(43, 100)
                else -> Rational(safeW, safeH)
            }
            return PictureInPictureParams.Builder().setAspectRatio(rational)
        }

        fun notifyPipModeChanged(active: Boolean) {
            instance?.get()?.trigger("pip-mode-changed", JSObject().put("active", active))
            dispatchWebEvent("pip-mode-changed", "{active:$active}")
        }

        fun notifyRotateSuggestion(visible: Boolean) {
            dispatchWebEvent("rotate-suggestion", "{visible:$visible}")
        }

        fun keepWebViewAliveInBackground() {
            val wv = hostWebView?.get() ?: return
            // Resume synchronously when already on main thread so Chromium doesn't cut video audio for a frame
            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
                runCatching {
                    wv.onResume()
                    wv.resumeTimers()
                }
            }
            wv.post {
                runCatching {
                    wv.onResume()
                    wv.resumeTimers()
                }
            }
        }

        fun handleActivityResult(requestCode: Int, resultCode: Int, data: Intent? = null) {
            instance?.get()?.onHostActivityResult(requestCode, resultCode, data)
        }

        fun handleRequestPermissionsResult(requestCode: Int) {
            instance?.get()?.onHostRequestPermissionsResult(requestCode)
        }

        fun resolveTreeUriToPath(uri: Uri): String? {
            return try {
                val docId = DocumentsContract.getTreeDocumentId(uri) ?: return null
                val split = docId.split(":", limit = 2)
                val type = split.getOrNull(0) ?: return null
                val rel = split.getOrNull(1)?.trimStart('/') ?: ""
                val base = if (type.equals("primary", ignoreCase = true)) {
                    Environment.getExternalStorageDirectory().absolutePath
                } else {
                    "/storage/$type"
                }
                if (rel.isEmpty()) base else "$base/$rel"
            } catch (_: Exception) {
                null
            }
        }
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var pendingPermissionInvoke: Invoke? = null

    @Volatile
    private var pendingFolderInvoke: Invoke? = null

    private var fsOrientationListener: OrientationEventListener? = null

    @Volatile
    private var rotateSuggestionShown: Boolean = false

    private fun stopFsOrientationListener() {
        fsOrientationListener?.disable()
        fsOrientationListener = null
        if (rotateSuggestionShown) {
            rotateSuggestionShown = false
            notifyRotateSuggestion(false)
        }
    }

    private fun startLandscapeReleaseSensor() {
        stopFsOrientationListener()
        var landscapeHeldSinceMs = 0L
        var portraitHeldSinceMs = 0L
        var sawNonPortrait = false

        val listener = object : OrientationEventListener(activity) {
            override fun onOrientationChanged(degrees: Int) {
                if (degrees == ORIENTATION_UNKNOWN) return
                val now = System.currentTimeMillis()
                val autoRotateOn = runCatching {
                    Settings.System.getInt(
                        activity.contentResolver,
                        Settings.System.ACCELEROMETER_ROTATION,
                        0
                    ) == 1
                }.getOrDefault(false)

                val isPhysicallyLandscape = (degrees in 55..125) || (degrees in 235..305)
                val isPhysicallyPortrait = (degrees in 0..30) || (degrees in 330..360)

                if (isPhysicallyLandscape) {
                    portraitHeldSinceMs = 0L
                    if (rotateSuggestionShown) {
                        rotateSuggestionShown = false
                        notifyRotateSuggestion(false)
                    }
                    if (landscapeHeldSinceMs == 0L) {
                        landscapeHeldSinceMs = now
                    } else if (now - landscapeHeldSinceMs >= 200L) {
                        sawNonPortrait = true
                        if (autoRotateOn) {
                            // Auto-rotate is ON and phone is sideways: unlock to FULL_USER so turning upright rotates to vertical fullscreen
                            stopFsOrientationListener()
                            activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_USER
                        }
                    }
                } else if (isPhysicallyPortrait) {
                    landscapeHeldSinceMs = 0L
                    if (!autoRotateOn && sawNonPortrait) {
                        if (portraitHeldSinceMs == 0L) {
                            portraitHeldSinceMs = now
                        } else if (now - portraitHeldSinceMs >= 250L && !rotateSuggestionShown) {
                            // Auto-rotate is OFF: ask before rotating to vertical (never auto-rotate uninvited)
                            rotateSuggestionShown = true
                            notifyRotateSuggestion(true)
                        }
                    } else {
                        portraitHeldSinceMs = 0L
                    }
                } else {
                    if (degrees in 45..315) {
                        sawNonPortrait = true
                    }
                    landscapeHeldSinceMs = 0L
                    portraitHeldSinceMs = 0L
                }
            }
        }
        if (listener.canDetectOrientation()) {
            fsOrientationListener = listener
            listener.enable()
        }
    }

    override fun load(webView: WebView) {
        super.load(webView)
        instance = WeakReference(this)
        hostWebView = WeakReference(webView)
        ShareIntentHandler.setListener { url ->
            trigger("shared-url", JSObject().put("url", url))
            dispatchWebEvent("shared-url", "{url:${JSONObject.quote(url)}}")
        }
        PlaybackService.actionCallback = { action, posMs ->
            val obj = JSObject().put("action", action)
            if (posMs != null) obj.put("positionMs", posMs)
            trigger("playback-action", obj)
            val posJson = posMs?.toString() ?: "null"
            dispatchWebEvent("playback-action", "{action:${JSONObject.quote(action)},positionMs:$posJson}")
        }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        super.onDestroy(activity)
        stopFsOrientationListener()
        pendingPermissionInvoke = null
        pendingFolderInvoke = null
        if (instance?.get() === this) {
            instance = null
            hostWebView = null
            ShareIntentHandler.setListener(null)
            PlaybackService.actionCallback = null
        }
        scope.cancel()
    }

    @Command
    fun ytdlpExec(invoke: Invoke) {
        val args = invoke.parseArgs(YtDlpExecArgs::class.java)
        scope.launch {
            try {
                val res = YtDlpBridge.exec(activity, args.taskId, args.args) { line ->
                    args.onLine?.send(
                        JSObject()
                            .put("taskId", args.taskId)
                            .put("line", line)
                    )
                }
                invoke.resolve(
                    JSObject()
                        .put("code", res.code)
                        .put("stdout", res.stdout)
                        .put("stderr", res.stderr)
                )
            } catch (e: Exception) {
                invoke.reject(e.message ?: "yt-dlp execution failed")
            }
        }
    }

    @Command
    fun ytdlpCancel(invoke: Invoke) {
        val args = invoke.parseArgs(TaskIdArgs::class.java)
        val cancelled = YtDlpBridge.cancel(args.taskId)
        invoke.resolve(JSObject().put("cancelled", cancelled))
    }

    @Command
    fun ytdlpUpdate(invoke: Invoke) {
        scope.launch {
            try {
                val (status, ver) = YtDlpBridge.update(activity)
                invoke.resolve(
                    JSObject()
                        .put("status", status)
                        .put("version", ver)
                )
            } catch (e: Exception) {
                invoke.reject(e.message ?: "yt-dlp update failed")
            }
        }
    }

    @Command
    fun ytdlpVersion(invoke: Invoke) {
        scope.launch {
            val ver = YtDlpBridge.version(activity)
            val ffReady = FfmpegBridge.isReady(activity)
            invoke.resolve(
                JSObject()
                    .put("version", ver)
                    .put("ffmpegReady", ffReady)
            )
        }
    }

    @Command
    fun ffmpegExec(invoke: Invoke) {
        val args = invoke.parseArgs(FfmpegExecArgs::class.java)
        scope.launch {
            try {
                val res = FfmpegBridge.exec(activity, args.args)
                invoke.resolve(
                    JSObject()
                        .put("code", res.code)
                        .put("stdout", res.stdout)
                        .put("stderr", res.stderr)
                )
            } catch (e: Exception) {
                invoke.reject(e.message ?: "ffmpeg execution failed")
            }
        }
    }

    @Command
    fun publishMedia(invoke: Invoke) {
        val args = invoke.parseArgs(PublishMediaArgs::class.java)
        scope.launch {
            try {
                val finalPath = MediaStoreBridge.publishMedia(
                    context = activity,
                    tempPath = args.tempPath,
                    kind = args.kind,
                    subdir = args.subdir,
                    publicStorage = args.publicStorage
                )
                invoke.resolve(JSObject().put("finalPath", finalPath))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "Failed to publish media")
            }
        }
    }

    @Command
    fun overwriteMedia(invoke: Invoke) {
        val args = invoke.parseArgs(OverwriteMediaArgs::class.java)
        scope.launch {
            try {
                val ok = MediaStoreBridge.overwriteMediaFile(
                    context = activity,
                    targetPath = args.targetPath,
                    tempPath = args.tempPath
                )
                invoke.resolve(JSObject().put("overwritten", ok))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "Failed to overwrite media")
            }
        }
    }

    @Command
    fun deleteMedia(invoke: Invoke) {
        val args = invoke.parseArgs(DeleteMediaArgs::class.java)
        activity.runOnUiThread {
            try {
                MediaStoreBridge.deleteMediaFiles(activity, args.paths) { deleted, count ->
                    invoke.resolve(
                        JSObject()
                            .put("deleted", deleted)
                            .put("count", count)
                    )
                }
            } catch (e: Exception) {
                invoke.reject(e.message ?: "Failed to delete media")
            }
        }
    }

    @Command
    fun getPublicDirs(invoke: Invoke) {
        val musicDir = MediaStoreBridge.publicMusicDir().apply { mkdirs() }.absolutePath
        val moviesDir = MediaStoreBridge.publicMoviesDir().apply { mkdirs() }.absolutePath
        val privateDir = MediaStoreBridge.privateMediaDir(activity).apply { mkdirs() }.absolutePath
        val cacheDir = MediaStoreBridge.cacheStagingDir(activity).apply { mkdirs() }.absolutePath
        invoke.resolve(
            JSObject()
                .put("musicDir", musicDir)
                .put("moviesDir", moviesDir)
                .put("privateDir", privateDir)
                .put("cacheDir", cacheDir)
        )
    }

    @Command
    fun checkStoragePermission(invoke: Invoke) {
        val granted = MediaStoreBridge.hasStoragePermission(activity)
        invoke.resolve(
            JSObject()
                .put("granted", granted)
                .put("canRequest", !granted)
                .put("sdkInt", Build.VERSION.SDK_INT)
        )
    }

    @Command
    fun requestStoragePermission(invoke: Invoke) {
        if (MediaStoreBridge.hasStoragePermission(activity)) {
            invoke.resolve(
                JSObject()
                    .put("granted", true)
                    .put("canRequest", false)
                    .put("sdkInt", Build.VERSION.SDK_INT)
            )
            return
        }
        pendingPermissionInvoke = invoke
        activity.runOnUiThread {
            MediaStoreBridge.requestStoragePermission(activity)
        }
    }

    @Command
    fun openLoginBrowser(invoke: Invoke) {
        val args = invoke.parseArgs(LoginBrowserArgs::class.java)
        val intent = Intent(activity, LoginBrowserActivity::class.java).apply {
            putExtra(LoginBrowserActivity.EXTRA_PROVIDER, args.provider)
            putExtra(LoginBrowserActivity.EXTRA_URL, args.url)
            putExtra(LoginBrowserActivity.EXTRA_SITE_DOMAIN, args.siteDomain)
        }
        startActivityForResult(invoke, intent, "onLoginBrowserResult")
    }

    @app.tauri.annotation.ActivityCallback
    fun onLoginBrowserResult(invoke: Invoke, result: androidx.activity.result.ActivityResult) {
        val data = result.data
        if (result.resultCode == Activity.RESULT_OK && data != null) {
            invoke.resolve(
                JSObject()
                    .put("success", true)
                    .put("cancelled", false)
                    .put("cookiesFile", data.getStringExtra(LoginBrowserActivity.RESULT_COOKIES_FILE))
                    .put("scrapedJson", data.getStringExtra(LoginBrowserActivity.RESULT_SCRAPED_JSON))
                    .put("error", null)
            )
        } else {
            val err = data?.getStringExtra(LoginBrowserActivity.RESULT_ERROR)
            invoke.resolve(
                JSObject()
                    .put("success", false)
                    .put("cancelled", err == null)
                    .put("cookiesFile", null)
                    .put("scrapedJson", null)
                    .put("error", err)
            )
        }
    }

    @Command
    fun clearLoginBrowserData(invoke: Invoke) {
        activity.runOnUiThread {
            LoginBrowserActivity.clearAllCookies {
                val file = LoginBrowserActivity.youtubeCookiesFile(activity)
                if (file.exists()) file.delete()
                invoke.resolve()
            }
        }
    }

    @Command
    fun scrapePlaylist(invoke: Invoke) {
        val args = invoke.parseArgs(ScrapePlaylistArgs::class.java)
        HeadlessPlaylistScraper.scrape(activity, args.provider, args.url) { json, err ->
            if (json != null) {
                invoke.resolve(
                    JSObject()
                        .put("scrapedJson", json)
                        .put("error", null)
                )
            } else {
                invoke.resolve(
                    JSObject()
                        .put("scrapedJson", null)
                        .put("error", err ?: "Scrape failed")
                )
            }
        }
    }

    private fun buildConnectedSitesPayload(sites: List<SiteCookieJar.ConnectedSiteInfo>): JSObject {
        val file = SiteCookieJar.siteCookiesFile(activity)
        val arr = org.json.JSONArray()
        for (site in sites) {
            arr.put(
                org.json.JSONObject()
                    .put("domain", site.domain)
                    .put("label", site.label)
                    .put("cookieCount", site.cookieCount)
                    .put("updatedAtMs", site.updatedAtMs)
            )
        }
        return JSObject()
            .put("cookiesFile", if (file.isFile && file.length() > 0L) file.absolutePath else null)
            .put("sites", arr)
    }

    @Command
    fun getConnectedSites(invoke: Invoke) {
        val sites = SiteCookieJar.listConnectedSites(activity)
        invoke.resolve(buildConnectedSitesPayload(sites))
    }

    @Command
    fun signOutSite(invoke: Invoke) {
        val args = invoke.parseArgs(SignOutSiteArgs::class.java)
        val remaining = SiteCookieJar.removeSite(activity, args.domain)
        if (remaining.isEmpty()) {
            activity.runOnUiThread {
                LoginBrowserActivity.clearAllCookies {
                    invoke.resolve(buildConnectedSitesPayload(remaining))
                }
            }
        } else {
            invoke.resolve(buildConnectedSitesPayload(remaining))
        }
    }

    @Command
    fun getYoutubeCookieStatus(invoke: Invoke) {
        val sites = SiteCookieJar.listConnectedSites(activity)
        val yt = sites.firstOrNull { it.domain == "youtube.com" }
        val file = SiteCookieJar.siteCookiesFile(activity)
        if (yt != null && file.isFile && file.length() > 0) {
            invoke.resolve(
                JSObject()
                    .put("signedIn", true)
                    .put("cookiesFile", file.absolutePath)
                    .put("updatedAtMs", yt.updatedAtMs)
            )
        } else {
            invoke.resolve(
                JSObject()
                    .put("signedIn", false)
                    .put("cookiesFile", null)
                    .put("updatedAtMs", null)
            )
        }
    }

    @Command
    fun signOutYoutube(invoke: Invoke) {
        val remaining = SiteCookieJar.removeSite(activity, "youtube.com")
        if (remaining.isEmpty()) {
            activity.runOnUiThread {
                LoginBrowserActivity.clearAllCookies {
                    invoke.resolve()
                }
            }
        } else {
            invoke.resolve()
        }
    }

    @Command
    fun updatePlaybackState(invoke: Invoke) {
        val args = invoke.parseArgs(PlaybackStateArgs::class.java)
        PlaybackService.isActivelyPlaying = args.isPlaying
        val intent = Intent(activity, PlaybackService::class.java).apply {
            action = PlaybackService.ACTION_UPDATE_STATE
            putExtra(PlaybackService.EXTRA_INTERNAL_TOKEN, PlaybackService.INTERNAL_TOKEN)
            putExtra(PlaybackService.EXTRA_TITLE, args.title)
            putExtra(PlaybackService.EXTRA_ARTIST, args.artist)
            putExtra(PlaybackService.EXTRA_ARTWORK_URL, args.artworkUrl)
            putExtra(PlaybackService.EXTRA_DURATION_MS, args.durationMs)
            putExtra(PlaybackService.EXTRA_POSITION_MS, args.positionMs)
            putExtra(PlaybackService.EXTRA_IS_PLAYING, args.isPlaying)
            putExtra(PlaybackService.EXTRA_HAS_PREVIOUS, args.hasPrevious)
            putExtra(PlaybackService.EXTRA_HAS_NEXT, args.hasNext)
        }
        if (!PlaybackService.isForegroundRunning) {
            ContextCompat.startForegroundService(activity, intent)
        } else {
            val started = runCatching { activity.startService(intent) }.isSuccess
            if (!started) {
                runCatching { ContextCompat.startForegroundService(activity, intent) }
            }
        }
        invoke.resolve()
    }

    @Command
    fun stopPlaybackService(invoke: Invoke) {
        PlaybackService.isActivelyPlaying = false
        PlaybackService.isForegroundRunning = false
        PlaybackService.playbackActiveListener?.invoke(false)
        runCatching { activity.stopService(Intent(activity, PlaybackService::class.java)) }
        invoke.resolve()
    }

    @Command
    fun shareFile(invoke: Invoke) {
        val args = invoke.parseArgs(PathArg::class.java)
        val file = runCatching { File(args.path).canonicalFile }.getOrNull()
        if (file == null || !file.isFile) {
            invoke.reject("File not found: ${args.path}")
            return
        }
        if (!MediaStoreBridge.isAllowedMediaPath(activity, file)) {
            invoke.reject("Sharing files outside allowed media directories is not permitted")
            return
        }
        if (file.extension.lowercase() !in SHAREABLE_EXTENSIONS) {
            invoke.reject("Sharing this file type is not permitted")
            return
        }
        val authority = "${activity.packageName}.fileprovider"
        val uri = FileProvider.getUriForFile(activity, authority, file)
        val mime = activity.contentResolver.getType(uri) ?: "*/*"
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = mime
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        activity.startActivity(Intent.createChooser(shareIntent, file.name))
        invoke.resolve()
    }

    @Command
    fun installApk(invoke: Invoke) {
        val args = invoke.parseArgs(PathArg::class.java)
        try {
            ApkInstaller.install(activity, args.path)
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message ?: "APK install failed")
        }
    }

    @Command
    fun getInitialSharedUrl(invoke: Invoke) {
        val url = ShareIntentHandler.consumeInitialUrl()
        invoke.resolve(JSObject().put("url", url))
    }

    @Command
    fun setFullscreen(invoke: Invoke) {
        val args = invoke.parseArgs(FullscreenArgs::class.java)
        activity.runOnUiThread {
            val window = activity.window
            val decor = window.decorView
            val controller = WindowCompat.getInsetsController(window, decor)
            if (args.enabled) {
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
                val mode = args.orientation?.lowercase() ?: if (args.landscape) "landscape" else "auto"
                when (mode) {
                    "portrait" -> {
                        stopFsOrientationListener()
                        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT
                    }
                    "landscape" -> {
                        val autoRotateOn = runCatching {
                            Settings.System.getInt(
                                activity.contentResolver,
                                Settings.System.ACCELEROMETER_ROTATION,
                                0
                            ) == 1
                        }.getOrDefault(false)
                        val userRotation = runCatching {
                            Settings.System.getInt(
                                activity.contentResolver,
                                Settings.System.USER_ROTATION,
                                Surface.ROTATION_0
                            )
                        }.getOrDefault(Surface.ROTATION_0)
                        val lockedInLandscape = !autoRotateOn &&
                            (userRotation == Surface.ROTATION_90 || userRotation == Surface.ROTATION_270)
                        if (lockedInLandscape) {
                            stopFsOrientationListener()
                            activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_USER
                        } else {
                            activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE
                            startLandscapeReleaseSensor()
                        }
                    }
                    else -> {
                        stopFsOrientationListener()
                        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_USER
                    }
                }
            } else {
                stopFsOrientationListener()
                controller.show(WindowInsetsCompat.Type.systemBars())
                activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            }
            invoke.resolve()
        }
    }

    @Command
    fun pickFolder(invoke: Invoke) {
        pendingFolderInvoke?.resolve(JSObject().put("path", null as String?))
        pendingFolderInvoke = invoke
        activity.runOnUiThread {
            try {
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                    addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION or
                            Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                    )
                }
                @Suppress("DEPRECATION")
                activity.startActivityForResult(intent, REQ_PICK_FOLDER)
            } catch (e: Exception) {
                pendingFolderInvoke = null
                invoke.reject(e.message ?: "Unable to open folder picker")
            }
        }
    }

    @Command
    fun openFolder(invoke: Invoke) {
        val args = invoke.parseArgs(PathArg::class.java)
        activity.runOnUiThread {
            try {
                val target = File(args.path)
                val dir = if (target.isFile) target.parentFile ?: target else target
                val extRoot = Environment.getExternalStorageDirectory().absolutePath
                val absPath = dir.absolutePath
                val rel = when {
                    absPath.startsWith(extRoot) -> absPath.removePrefix(extRoot).trimStart('/')
                    absPath.startsWith("/storage/emulated/0") -> absPath.removePrefix("/storage/emulated/0").trimStart('/')
                    else -> ""
                }
                val docId = if (rel.isEmpty()) "primary:" else "primary:$rel"
                val docUri = DocumentsContract.buildDocumentUri(
                    "com.android.externalstorage.documents",
                    docId
                )

                val openedPrimary = runCatching {
                    val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(docUri, DocumentsContract.Document.MIME_TYPE_DIR)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(viewIntent)
                }.isSuccess
                if (openedPrimary) {
                    invoke.resolve()
                    return@runOnUiThread
                }

                val openedResourceFolder = runCatching {
                    val altIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(docUri, "resource/folder")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(altIntent)
                }.isSuccess
                if (openedResourceFolder) {
                    invoke.resolve()
                    return@runOnUiThread
                }

                val openedDownloads = runCatching {
                    val fallback = Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(fallback)
                }.isSuccess
                if (openedDownloads) {
                    invoke.resolve()
                    return@runOnUiThread
                }

                invoke.reject("Unable to open folder")
            } catch (e: Exception) {
                invoke.reject(e.message ?: "Unable to open folder")
            }
        }
    }

    @Command
    fun updateDownloadNotification(invoke: Invoke) {
        val args = invoke.parseArgs(DownloadNotificationArgs::class.java)
        if (args.activeCount > 0) {
            DownloadService.isDownloading = true
            val intent = Intent(activity, DownloadService::class.java).apply {
                action = DownloadService.ACTION_UPDATE
                putExtra(DownloadService.EXTRA_ACTIVE_COUNT, args.activeCount)
                putExtra(DownloadService.EXTRA_TITLE, args.title)
                putExtra(DownloadService.EXTRA_PROGRESS, args.progress)
                putExtra(DownloadService.EXTRA_SPEED, args.speed)
            }
            runCatching {
                ContextCompat.startForegroundService(activity, intent)
            }
        } else {
            DownloadService.isDownloading = false
            runCatching { activity.stopService(Intent(activity, DownloadService::class.java)) }
            DownloadService.postDoneNotification(activity, args.finishedTitle)
        }
        invoke.resolve()
    }

    private fun enterSystemPipInternal(aspectW: Int, aspectH: Int): Boolean {
        return runCatching {
            val builder = buildPipParams(aspectW, aspectH)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                builder.setAutoEnterEnabled(autoPipOnLeave)
                builder.setSeamlessResizeEnabled(true)
            }
            activity.enterPictureInPictureMode(builder.build())
        }.getOrDefault(false)
    }

    @Command
    fun enterPip(invoke: Invoke) {
        val args = invoke.parseArgs(EnterPipArgs::class.java)
        lastPipAspectW = args.aspectW.coerceAtLeast(1)
        lastPipAspectH = args.aspectH.coerceAtLeast(1)
        activity.runOnUiThread {
            val ok = enterSystemPipInternal(lastPipAspectW, lastPipAspectH)
            invoke.resolve(JSObject().put("entered", ok))
        }
    }

    @Command
    fun setAutoPip(invoke: Invoke) {
        val args = invoke.parseArgs(AutoPipArgs::class.java)
        autoPipOnLeave = args.enabled
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            activity.runOnUiThread {
                runCatching {
                    val builder = buildPipParams(lastPipAspectW, lastPipAspectH)
                        .setAutoEnterEnabled(args.enabled)
                        .setSeamlessResizeEnabled(true)
                    activity.setPictureInPictureParams(builder.build())
                }
            }
        }
        invoke.resolve()
    }

    @Command
    fun setStatusBarStyle(invoke: Invoke) {
        val args = invoke.parseArgs(StatusBarStyleArgs::class.java)
        activity.runOnUiThread {
            val window = activity.window
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.isAppearanceLightStatusBars = args.light
            controller.isAppearanceLightNavigationBars = args.light
            invoke.resolve()
        }
    }

    @Command
    fun exitApp(invoke: Invoke) {
        activity.runOnUiThread {
            invoke.resolve()
            activity.finish()
        }
    }

    @Command
    fun readClipboard(invoke: Invoke) {
        activity.runOnUiThread {
            val text = runCatching {
                val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                if (cm != null && cm.hasPrimaryClip()) {
                    val clip = cm.primaryClip
                    if (clip != null && clip.itemCount > 0) {
                        clip.getItemAt(0)?.coerceToText(activity)?.toString()
                    } else {
                        null
                    }
                } else {
                    null
                }
            }.getOrNull()
            invoke.resolve(JSObject().put("text", text ?: ""))
        }
    }

    @Command
    fun getNetworkStatus(invoke: Invoke) {
        val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val net = cm.activeNetwork
        val caps = net?.let { cm.getNetworkCapabilities(it) }
        val connected = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        val isWifi = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true ||
            caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true
        val isMetered = cm.isActiveNetworkMetered
        invoke.resolve(
            JSObject()
                .put("connected", connected)
                .put("isWifi", isWifi)
                .put("isMetered", isMetered)
        )
    }

    fun onHostRequestPermissionsResult(requestCode: Int) {
        if (requestCode == MediaStoreBridge.REQ_STORAGE_PERMISSION) {
            val pending = pendingPermissionInvoke ?: return
            pendingPermissionInvoke = null
            val granted = MediaStoreBridge.hasStoragePermission(activity)
            pending.resolve(
                JSObject()
                    .put("granted", granted)
                    .put("canRequest", !granted)
                    .put("sdkInt", Build.VERSION.SDK_INT)
            )
        }
    }

    fun onHostActivityResult(requestCode: Int, resultCode: Int, data: Intent? = null) {
        if (requestCode == MediaStoreBridge.REQ_DELETE_MEDIA) {
            val cb = MediaStoreBridge.pendingDeleteCallback
            MediaStoreBridge.pendingDeleteCallback = null
            cb?.invoke(resultCode == Activity.RESULT_OK)
        } else if (requestCode == REQ_PICK_FOLDER) {
            val pending = pendingFolderInvoke ?: return
            pendingFolderInvoke = null
            val treeUri = if (resultCode == Activity.RESULT_OK) data?.data else null
            if (treeUri != null) {
                try {
                    activity.contentResolver.takePersistableUriPermission(
                        treeUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    )
                } catch (_: Exception) {
                    // best effort
                }
                val resolved = resolveTreeUriToPath(treeUri)
                pending.resolve(JSObject().put("path", resolved))
            } else {
                pending.resolve(JSObject().put("path", null as String?))
            }
        }
    }
}
