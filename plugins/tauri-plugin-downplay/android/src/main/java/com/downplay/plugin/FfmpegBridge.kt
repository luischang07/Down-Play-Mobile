package com.downplay.plugin

import android.content.Context
import java.io.File

/**
 * Runs the bundled ffmpeg binary shipped by `youtubedl-android:ffmpeg`.
 */
object FfmpegBridge {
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

        val proc = pb.start()
        val stdout = proc.inputStream.bufferedReader().readText()
        val stderr = proc.errorStream.bufferedReader().readText()
        val code = proc.waitFor()
        return YtDlpBridge.ExecOutcome(code, stdout, stderr)
    }
}
