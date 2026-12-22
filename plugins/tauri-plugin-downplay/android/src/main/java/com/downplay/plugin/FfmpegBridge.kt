package com.downplay.plugin

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.util.concurrent.TimeUnit

/**
 * Runs the bundled ffmpeg binary shipped by `youtubedl-android:ffmpeg`.
 */
object FfmpegBridge {
    private const val MAX_OUTPUT_BYTES = 512 * 1024
    private const val EXEC_TIMEOUT_MINUTES = 10L

    fun findFfmpegBinary(context: Context): File? {
        val appCtx = context.applicationContext
        val candidates = listOf(
            File(appCtx.noBackupFilesDir, "youtubedl-android/packages/ffmpeg/usr/bin/ffmpeg"),
            File(appCtx.applicationInfo.nativeLibraryDir, "libffmpeg.so")
        )
        return candidates.firstOrNull { it.exists() && it.canExecute() }
            ?: candidates.firstOrNull { it.exists() }
    }

    fun isReady(context: Context): Boolean = findFfmpegBinary(context) != null

    private fun drainStreamCapped(stream: InputStream, maxBytes: Int = MAX_OUTPUT_BYTES): String {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        var totalKept = 0
        var truncated = false
        stream.use { input ->
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                if (totalKept < maxBytes) {
                    val toWrite = minOf(n, maxBytes - totalKept)
                    out.write(buf, 0, toWrite)
                    totalKept += toWrite
                    if (toWrite < n) truncated = true
                } else {
                    truncated = true
                }
            }
        }
        val text = out.toString(Charsets.UTF_8.name())
        return if (truncated) "$text\n[output truncated at ${maxBytes / 1024} KB]" else text
    }

    suspend fun exec(context: Context, args: List<String>): YtDlpBridge.ExecOutcome {
        YtDlpBridge.ensureInitialized(context)
        val appCtx = context.applicationContext
        val bin = findFfmpegBinary(appCtx)
            ?: return YtDlpBridge.ExecOutcome(-1, "", "ffmpeg binary not found")

        val cmd = ArrayList<String>(args.size + 1)
        cmd.add(bin.absolutePath)
        cmd.addAll(args)

        val pb = ProcessBuilder(cmd)
        val env = pb.environment()
        val nativeDir = appCtx.applicationInfo.nativeLibraryDir
        val pkgLibDir = File(appCtx.noBackupFilesDir, "youtubedl-android/packages/ffmpeg/usr/lib").absolutePath
        val pythonLibDir = File(appCtx.noBackupFilesDir, "youtubedl-android/packages/python/usr/lib").absolutePath
        val existingLd = env["LD_LIBRARY_PATH"]
        val ldParts = listOfNotNull(nativeDir, pkgLibDir, pythonLibDir, existingLd?.takeIf { it.isNotBlank() })
        env["LD_LIBRARY_PATH"] = ldParts.joinToString(":")

        return withContext(Dispatchers.IO) {
            val proc = pb.start()
            coroutineScope {
                val stdoutDeferred = async {
                    runCatching { drainStreamCapped(proc.inputStream) }.getOrDefault("")
                }
                val stderrDeferred = async {
                    runCatching { drainStreamCapped(proc.errorStream) }.getOrDefault("")
                }

                val finished = proc.waitFor(EXEC_TIMEOUT_MINUTES, TimeUnit.MINUTES)
                if (!finished) {
                    proc.destroyForcibly()
                    proc.waitFor(5, TimeUnit.SECONDS)
                    val stdout = stdoutDeferred.await()
                    val stderr = stderrDeferred.await()
                    val timeoutMsg = "ffmpeg timed out after $EXEC_TIMEOUT_MINUTES minutes"
                    val fullStderr = if (stderr.isBlank()) timeoutMsg else "$stderr\n$timeoutMsg"
                    return@coroutineScope YtDlpBridge.ExecOutcome(-1, stdout, fullStderr)
                }

                val code = proc.exitValue()
                val stdout = stdoutDeferred.await()
                val stderr = stderrDeferred.await()
                YtDlpBridge.ExecOutcome(code, stdout, stderr)
            }
        }
    }
}
