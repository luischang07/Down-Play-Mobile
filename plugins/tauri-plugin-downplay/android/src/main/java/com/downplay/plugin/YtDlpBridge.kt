package com.downplay.plugin

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLException
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File
import java.net.Inet4Address
import java.util.zip.ZipFile

object YtDlpBridge {
    internal const val YTDLP_CACHE_MAX_BYTES = 25L * 1024L * 1024L
    internal const val YTDLP_CACHE_MAX_AGE_MS = 14L * 24L * 60L * 60L * 1000L

    private val initMutex = Mutex()
    private val maintenanceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile
    private var initialized = false

    private val FORBIDDEN_FLAGS = setOf(
        "--exec",
        "--exec-before-download",
        "--config-locations",
        "--config-location",
        "--plugin-dirs"
    )

    suspend fun ensureInitialized(context: Context) {
        if (initialized) return
        var didInit = false
        val appCtx = context.applicationContext
        initMutex.withLock {
            if (!initialized) {
                YoutubeDL.getInstance().init(appCtx)
                FFmpeg.getInstance().init(appCtx)
                initialized = true
                didInit = true
            }
        }
        if (didInit) {
            scheduleCacheMaintenance(appCtx)
        }
    }

    private fun scheduleCacheMaintenance(context: Context) {
        val appCtx = context.applicationContext
        maintenanceScope.launch {
            runCatching { pruneYtDlpCache(appCtx) }
            runCatching { MediaStoreBridge.pruneStagingCache(appCtx) }
        }
    }

    fun pruneYtDlpCache(
        context: Context,
        maxBytes: Long = YTDLP_CACHE_MAX_BYTES,
        maxAgeMs: Long = YTDLP_CACHE_MAX_AGE_MS
    ): Int {
        val cacheDir = File(context.applicationContext.cacheDir, "ytdlp-cache")
        return pruneCacheDirectory(cacheDir, maxBytes, maxAgeMs)
    }

    internal fun pruneCacheDirectory(
        rootDir: File,
        maxBytes: Long = YTDLP_CACHE_MAX_BYTES,
        maxAgeMs: Long = YTDLP_CACHE_MAX_AGE_MS,
        nowMs: Long = System.currentTimeMillis()
    ): Int {
        if (!rootDir.isDirectory) return 0
        val cutoffMs = nowMs - maxAgeMs
        var deleted = 0
        val remaining = ArrayList<File>()
        rootDir.walkBottomUp().forEach { entry ->
            if (entry == rootDir) return@forEach
            if (entry.isFile) {
                if (entry.lastModified() < cutoffMs) {
                    if (runCatching { entry.delete() }.getOrDefault(false)) {
                        deleted++
                    }
                } else {
                    remaining.add(entry)
                }
            }
        }

        var totalBytes = remaining.sumOf { it.length() }
        if (totalBytes > maxBytes) {
            for (file in remaining.sortedBy { it.lastModified() }) {
                if (totalBytes <= maxBytes) break
                val size = file.length()
                if (runCatching { file.delete() }.getOrDefault(false)) {
                    totalBytes -= size
                    deleted++
                }
            }
        }

        rootDir.walkBottomUp().forEach { entry ->
            if (entry != rootDir && entry.isDirectory) {
                val children = entry.listFiles()
                if (children != null && children.isEmpty()) {
                    runCatching { entry.delete() }
                }
            }
        }
        return deleted
    }

    data class ExecOutcome(
        val code: Int,
        val stdout: String,
        val stderr: String
    )

    data class SplitArgs(
        val options: List<String>,
        val urls: List<String>
    )

    /**
     * Splits CLI args at `--` so URLs are passed to `YoutubeDLRequest(urls)` and options are
     * added before `youtubedl-android`'s own `--no-cache-dir` / `--ffmpeg-location` flags.
     */
    fun splitOptionsAndUrls(args: List<String>): SplitArgs {
        val sepIdx = args.indexOf("--")
        return if (sepIdx >= 0) {
            SplitArgs(
                options = args.subList(0, sepIdx),
                urls = args.subList(sepIdx + 1, args.size)
            )
        } else {
            SplitArgs(options = args, urls = emptyList())
        }
    }

    /**
     * Validates caller-supplied yt-dlp arguments, rejecting dangerous flags and
     * flag-like URLs (starting with `-`).
     */
    fun validateArgs(args: List<String>): SplitArgs {
        val split = splitOptionsAndUrls(args)
        for (opt in split.options) {
            val flagName = opt.trim().substringBefore('=').lowercase()
            if (flagName in FORBIDDEN_FLAGS) {
                throw IllegalArgumentException("Forbidden yt-dlp option: $flagName")
            }
        }
        for (url in split.urls) {
            if (url.trimStart().startsWith("-")) {
                throw IllegalArgumentException("Invalid yt-dlp URL starting with '-': $url")
            }
        }
        return split
    }

    private fun activeNetworkHasIpv4(context: Context): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return true
            val active = cm.activeNetwork ?: return true
            val lp = cm.getLinkProperties(active) ?: return true
            lp.linkAddresses.any { addr ->
                val a = addr.address
                a is Inet4Address && !a.isLoopbackAddress && !a.isLinkLocalAddress
            }
        } catch (_: Throwable) {
            true
        }
    }

    suspend fun exec(
        context: Context,
        taskId: String,
        args: List<String>,
        onLine: ((String) -> Unit)? = null
    ): ExecOutcome {
        val split = validateArgs(args)
        ensureInitialized(context)
        val req = YoutubeDLRequest(split.urls)
        // Enable persistent yt-dlp cache so youtubedl-android does not force --no-cache-dir
        val cacheDir = File(context.applicationContext.cacheDir, "ytdlp-cache").apply { mkdirs() }
        req.addOption("--cache-dir", cacheDir.absolutePath)
        // Python's stdlib urllib on Android lacks Happy Eyeballs and stalls 15-50s per request
        // on networks with broken/firewalled IPv6. Prefer IPv4 whenever the active network has IPv4.
        val hasExplicitIpFlag = split.options.any {
            it == "-4" || it == "-6" || it == "--force-ipv4" || it == "--force-ipv6"
        }
        if (!hasExplicitIpFlag && activeNetworkHasIpv4(context.applicationContext)) {
            req.addOption("--force-ipv4")
        }
        // Enable native V8 JIT challenge solver plugin (falls back to QuickJS automatically if unavailable)
        val v8PluginDir = runCatching { V8ChallengeServer.ensureReady(context) }.getOrNull()
        if (!v8PluginDir.isNullOrEmpty()) {
            req.addOption("--plugin-dirs", v8PluginDir)
        }
        if (split.options.isNotEmpty()) {
            req.addCommands(split.options)
        }
        return try {
            val res = YoutubeDL.getInstance().execute(req, taskId) { _, _, line ->
                if (line.isNotBlank()) {
                    onLine?.invoke(line)
                }
            }
            if (res.exitCode != 0) {
                Log.w("DownPlayYtDlp", "yt-dlp exited with code=${res.exitCode}: ${(res.err ?: "").takeLast(400)}")
            }
            ExecOutcome(
                code = res.exitCode,
                stdout = res.out ?: "",
                stderr = res.err ?: ""
            )
        } catch (_: YoutubeDL.CanceledException) {
            ExecOutcome(code = -2, stdout = "", stderr = "Cancelled")
        } catch (e: YoutubeDLException) {
            Log.w("DownPlayYtDlp", "YoutubeDLException: ${(e.message ?: "").takeLast(400)}")
            ExecOutcome(code = 1, stdout = "", stderr = e.message ?: "yt-dlp failed")
        }
    }

    fun cancel(taskId: String): Boolean {
        return try {
            YoutubeDL.getInstance().destroyProcessById(taskId)
        } catch (_: Exception) {
            false
        }
    }

    private fun hasInternetConnection(context: Context): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return true
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Throwable) {
            true
        }
    }

    private fun readZipappVersion(context: Context): String? {
        return try {
            val zipPath = File(context.applicationContext.noBackupFilesDir, "youtubedl-android/yt-dlp/yt-dlp")
            if (!zipPath.isFile) return null
            ZipFile(zipPath).use { zf ->
                val entry = zf.getEntry("yt_dlp/version.py") ?: return null
                val text = zf.getInputStream(entry).bufferedReader(Charsets.UTF_8).readText()
                Regex("""__version__\s*=\s*['"]([^'"]+)['"]""").find(text)?.groupValues?.getOrNull(1)
            }
        } catch (_: Throwable) {
            null
        }
    }

    suspend fun update(context: Context): Pair<String, String?> {
        ensureInitialized(context)
        val appCtx = context.applicationContext
        if (!hasInternetConnection(appCtx)) {
            throw IllegalStateException("ERR_NO_INTERNET")
        }
        val status = YoutubeDL.getInstance().updateYoutubeDL(
            appCtx,
            YoutubeDL.UpdateChannel.STABLE
        )
        runCatching { V8ChallengeServer.invalidate(appCtx) }
        scheduleCacheMaintenance(appCtx)
        val ver = version(appCtx)
        return (status?.name ?: "DONE") to ver
    }

    suspend fun version(context: Context): String? {
        ensureInitialized(context)
        val appCtx = context.applicationContext
        val fromLib = try {
            YoutubeDL.getInstance().version(appCtx)?.trim()?.takeIf { it.isNotEmpty() }
        } catch (_: Exception) {
            null
        }
        return fromLib ?: readZipappVersion(appCtx)
    }
}
