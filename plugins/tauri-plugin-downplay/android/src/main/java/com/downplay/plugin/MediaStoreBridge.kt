package com.downplay.plugin

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import java.io.File
import java.io.FileInputStream

object MediaStoreBridge {
    const val REQ_STORAGE_PERMISSION = 4101
    const val REQ_DELETE_MEDIA = 4102
    internal const val STAGING_MAX_AGE_MS = 24L * 60L * 60L * 1000L

    fun publicMusicDir(): File =
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), "Down-Play")

    fun publicMoviesDir(): File =
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "Down-Play")

    fun privateMediaDir(context: Context): File =
        File(context.getExternalFilesDir(null) ?: context.filesDir, "Down-Play")

    fun cacheStagingDir(context: Context): File =
        File(context.cacheDir, "staging")

    fun pruneStagingCache(context: Context, maxAgeMs: Long = STAGING_MAX_AGE_MS): Int {
        return pruneStaleFiles(cacheStagingDir(context), maxAgeMs)
    }

    internal fun pruneStaleFiles(
        rootDir: File,
        maxAgeMs: Long = STAGING_MAX_AGE_MS,
        nowMs: Long = System.currentTimeMillis()
    ): Int {
        if (!rootDir.isDirectory) return 0
        val cutoffMs = nowMs - maxAgeMs
        var deleted = 0
        rootDir.walkBottomUp().forEach { entry ->
            if (entry == rootDir) return@forEach
            if (entry.isFile) {
                if (entry.lastModified() < cutoffMs) {
                    if (runCatching { entry.delete() }.getOrDefault(false)) {
                        deleted++
                    }
                }
            } else if (entry.isDirectory) {
                val children = entry.listFiles()
                if (children != null && children.isEmpty() && entry.lastModified() < cutoffMs) {
                    runCatching { entry.delete() }
                }
            }
        }
        return deleted
    }

    internal fun isWithinDirectory(file: File, dir: File): Boolean {
        val canonicalFile = file.canonicalFile
        val canonicalDir = dir.canonicalFile
        val dirPrefix = if (canonicalDir.path.endsWith(File.separator)) {
            canonicalDir.path
        } else {
            "${canonicalDir.path}${File.separator}"
        }
        return canonicalFile.path.startsWith(dirPrefix)
    }

    internal fun isAllowedMediaPath(context: Context, file: File): Boolean {
        val allowedDirs = listOf(
            privateMediaDir(context),
            publicMusicDir(),
            publicMoviesDir(),
            cacheStagingDir(context)
        )
        return allowedDirs.any { isWithinDirectory(file, it) }
    }

    fun requiredPermissions(): Array<String> {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> arrayOf(
                Manifest.permission.READ_MEDIA_AUDIO,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.POST_NOTIFICATIONS
            )
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> arrayOf(
                Manifest.permission.READ_EXTERNAL_STORAGE
            )
            else -> arrayOf(
                Manifest.permission.READ_EXTERNAL_STORAGE,
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            )
        }
    }

    fun hasStoragePermission(context: Context): Boolean {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> {
                ContextCompat.checkSelfPermission(context, Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED &&
                    ContextCompat.checkSelfPermission(context, Manifest.permission.READ_MEDIA_VIDEO) == PackageManager.PERMISSION_GRANTED &&
                    ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            }
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> {
                ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
            }
            else -> {
                ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED &&
                    ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
            }
        }
    }

    fun requestStoragePermission(activity: Activity) {
        ActivityCompat.requestPermissions(activity, requiredPermissions(), REQ_STORAGE_PERMISSION)
    }

    fun publishMedia(
        context: Context,
        tempPath: String,
        kind: String,
        subdir: String?,
        publicStorage: Boolean
    ): String {
        val srcFile = File(tempPath).canonicalFile
        if (!isWithinDirectory(srcFile, cacheStagingDir(context))) {
            throw SecurityException("Source file must reside inside cache staging directory")
        }
        if (!srcFile.isFile) {
            throw IllegalArgumentException("Source file does not exist: $tempPath")
        }

        val cleanSubdir = subdir
            ?.split('/', '\\')
            ?.map { it.trim().replace(Regex("""[<>:"|?*]"""), "_") }
            ?.filter { it.isNotEmpty() && it != "." && it != ".." }
            ?.joinToString("/")
            ?.takeIf { it.isNotEmpty() }

        if (!publicStorage) {
            val base = privateMediaDir(context)
            val targetDir = if (cleanSubdir != null) File(base, cleanSubdir) else base
            targetDir.mkdirs()
            val dest = uniqueDestFile(targetDir, srcFile.name)
            srcFile.copyTo(dest, overwrite = true)
            copySidecars(srcFile, dest)
            srcFile.delete()
            return dest.absolutePath
        }

        val isAudio = kind.equals("audio", ignoreCase = true)
        val rootFolderName = if (isAudio) Environment.DIRECTORY_MUSIC else Environment.DIRECTORY_MOVIES
        val relativePath = buildString {
            append(rootFolderName)
            append("/Down-Play")
            if (cleanSubdir != null) {
                append('/')
                append(cleanSubdir)
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val collection = if (isAudio) {
                MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            } else {
                MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            }
            val mime = guessMimeType(srcFile, isAudio)
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, srcFile.name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val itemUri = resolver.insert(collection, values)
                ?: throw IllegalStateException("MediaStore insert failed for ${srcFile.name}")
            try {
                resolver.openOutputStream(itemUri)?.use { out ->
                    FileInputStream(srcFile).use { input ->
                        input.copyTo(out, bufferSize = 64 * 1024)
                    }
                } ?: throw IllegalStateException("Unable to open MediaStore output stream")

                val doneValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                resolver.update(itemUri, doneValues, null, null)
            } catch (t: Throwable) {
                resolver.delete(itemUri, null, null)
                throw t
            }

            val resolvedPath = queryDataPath(context, itemUri)
                ?: File(
                    if (isAudio) publicMusicDir() else publicMoviesDir(),
                    if (cleanSubdir != null) "$cleanSubdir/${srcFile.name}" else srcFile.name
                ).absolutePath

            copySidecars(srcFile, File(resolvedPath))
            srcFile.delete()
            return resolvedPath
        } else {
            val base = if (isAudio) publicMusicDir() else publicMoviesDir()
            val targetDir = if (cleanSubdir != null) File(base, cleanSubdir) else base
            targetDir.mkdirs()
            val dest = uniqueDestFile(targetDir, srcFile.name)
            srcFile.copyTo(dest, overwrite = true)
            copySidecars(srcFile, dest)
            srcFile.delete()
            return dest.absolutePath
        }
    }

    private fun copySidecars(srcMedia: File, destMedia: File) {
        val parent = srcMedia.parentFile ?: return
        val destParent = destMedia.parentFile ?: return
        if (!destParent.exists()) destParent.mkdirs()
        val srcStem = srcMedia.nameWithoutExtension
        val destStem = destMedia.nameWithoutExtension
        val sidecarExts = setOf("jpg", "jpeg", "png", "webp", "lrc", "vtt", "srt")
        val prefix = "$srcStem."
        parent.listFiles()?.forEach { candidate ->
            if (!candidate.isFile || candidate.absolutePath == srcMedia.absolutePath) return@forEach
            val name = candidate.name
            if (!name.startsWith(prefix)) return@forEach
            val ext = candidate.extension.lowercase()
            if (ext !in sidecarExts) return@forEach
            val suffix = name.removePrefix(srcStem)
            runCatching {
                candidate.copyTo(File(destParent, "$destStem$suffix"), overwrite = true)
                candidate.delete()
            }
        }
    }

    private fun uniqueDestFile(dir: File, name: String): File {
        var candidate = File(dir, name)
        if (!candidate.exists()) return candidate
        val dot = name.lastIndexOf('.')
        val stem = if (dot > 0) name.substring(0, dot) else name
        val ext = if (dot > 0) name.substring(dot) else ""
        var n = 2
        while (candidate.exists()) {
            candidate = File(dir, "$stem ($n)$ext")
            n++
        }
        return candidate
    }

    @Suppress("DEPRECATION")
    private fun queryDataPath(context: Context, uri: Uri): String? {
        return runCatching {
            context.contentResolver.query(
                uri,
                arrayOf(MediaStore.MediaColumns.DATA),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(MediaStore.MediaColumns.DATA)
                    if (idx >= 0) cursor.getString(idx) else null
                } else null
            }
        }.getOrNull()
    }

    private fun guessMimeType(file: File, isAudio: Boolean): String {
        val ext = file.extension.lowercase()
        val fromMap = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
        if (!fromMap.isNullOrBlank()) return fromMap
        return if (isAudio) "audio/mpeg" else "video/mp4"
    }

    @Suppress("DEPRECATION")
    fun resolveMediaUris(context: Context, paths: List<String>): List<Uri> {
        val uris = ArrayList<Uri>()
        val resolver = context.contentResolver
        val collections = listOf(
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        )
        for (path in paths) {
            for (col in collections) {
                resolver.query(
                    col,
                    arrayOf(MediaStore.MediaColumns._ID),
                    "${MediaStore.MediaColumns.DATA} = ?",
                    arrayOf(path),
                    null
                )?.use { c ->
                    if (c.moveToFirst()) {
                        val id = c.getLong(0)
                        uris.add(ContentUris.withAppendedId(col, id))
                    }
                }
            }
        }
        return uris
    }

    fun overwriteMediaFile(
        context: Context,
        targetPath: String,
        tempPath: String
    ): Boolean {
        val src = File(tempPath).canonicalFile
        if (!isAllowedMediaPath(context, src)) {
            throw SecurityException("Source file is outside allowed media directories")
        }
        if (!src.isFile || src.length() == 0L) return false

        val target = File(targetPath).canonicalFile
        if (!isAllowedMediaPath(context, target)) {
            throw SecurityException("Target file is outside allowed media directories")
        }

        val uri = resolveMediaUris(context, listOf(target.path)).firstOrNull()
            ?: resolveMediaUris(context, listOf(targetPath)).firstOrNull()
        if (uri != null) {
            val wrote = runCatching {
                context.contentResolver.openOutputStream(uri, "wt")?.use { out ->
                    FileInputStream(src).use { input ->
                        input.copyTo(out, bufferSize = 64 * 1024)
                    }
                    true
                } ?: false
            }.getOrDefault(false)
            if (wrote) return true
        }

        return runCatching {
            src.copyTo(target, overwrite = true)
            true
        }.getOrDefault(false)
    }

    fun deleteMediaFiles(
        activity: Activity,
        paths: List<String>,
        onResult: (Boolean, Int) -> Unit
    ) {
        val safeFiles = paths.mapNotNull { raw ->
            runCatching { File(raw).canonicalFile }.getOrNull()?.takeIf { isAllowedMediaPath(activity, it) }
        }
        if (safeFiles.isEmpty()) {
            onResult(false, 0)
            return
        }
        val safePaths = safeFiles.map { it.path }
        val uris = resolveMediaUris(activity, safePaths)
        var directDeleted = 0

        if (uris.isEmpty()) {
            for (f in safeFiles) {
                if (f.delete()) directDeleted++
            }
            onResult(directDeleted > 0, directDeleted)
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val pi: PendingIntent = MediaStore.createDeleteRequest(activity.contentResolver, uris)
            pendingDeleteCallback = { ok ->
                if (ok) {
                    // Clean up any private files or sidecars not covered by MediaStore
                    for (f in safeFiles) {
                        if (f.exists()) f.delete()
                    }
                    onResult(true, safeFiles.size)
                } else {
                    onResult(false, 0)
                }
            }
            activity.startIntentSenderForResult(
                pi.intentSender,
                REQ_DELETE_MEDIA,
                Intent(),
                0,
                0,
                0
            )
        } else {
            for (uri in uris) {
                if (activity.contentResolver.delete(uri, null, null) > 0) {
                    directDeleted++
                }
            }
            for (f in safeFiles) {
                if (f.exists() && f.delete()) directDeleted++
            }
            onResult(directDeleted > 0, directDeleted)
        }
    }

    @Volatile
    var pendingDeleteCallback: ((Boolean) -> Unit)? = null
}
