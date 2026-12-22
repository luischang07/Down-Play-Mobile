package com.downplay.plugin

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.security.MessageDigest

object ApkInstaller {
    fun install(context: Context, apkPath: String) {
        val file = File(apkPath).canonicalFile
        val updatesDir = File(context.cacheDir, "updates").canonicalFile
        val updatesPrefix = if (updatesDir.path.endsWith(File.separator)) {
            updatesDir.path
        } else {
            "${updatesDir.path}${File.separator}"
        }
        if (!file.path.startsWith(updatesPrefix)) {
            throw SecurityException("APK must reside inside the updates cache directory")
        }
        if (!file.name.endsWith(".apk", ignoreCase = true)) {
            throw SecurityException("File is not an APK archive")
        }
        if (!file.isFile) {
            throw IllegalArgumentException("APK file not found: $apkPath")
        }

        verifyApkSignatureAndPackage(context, file)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.packageManager.canRequestPackageInstalls()
        ) {
            val permIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(permIntent)
            return
        }

        val authority = "${context.packageName}.fileprovider"
        val uri = FileProvider.getUriForFile(context, authority, file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    private fun verifyApkSignatureAndPackage(context: Context, apkFile: File) {
        val pm = context.packageManager
        val archiveInfo = getArchivePackageInfo(pm, apkFile.absolutePath)
            ?: throw SecurityException("Unable to inspect APK archive metadata")
        if (archiveInfo.packageName != context.packageName) {
            throw SecurityException("APK package name mismatch: ${archiveInfo.packageName}")
        }

        val installedInfo = getInstalledPackageInfo(pm, context.packageName)
            ?: throw SecurityException("Unable to inspect installed application certificates")

        val archiveCerts = extractCertificateDigests(archiveInfo)
        val installedCerts = extractCertificateDigests(installedInfo)
        if (archiveCerts.isEmpty() || installedCerts.isEmpty() || archiveCerts != installedCerts) {
            throw SecurityException("APK signing certificate does not match installed application")
        }
    }

    @Suppress("DEPRECATION")
    private fun getArchivePackageInfo(pm: PackageManager, path: String): PackageInfo? {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> {
                pm.getPackageArchiveInfo(
                    path,
                    PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
                )
            }
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.P -> {
                pm.getPackageArchiveInfo(path, PackageManager.GET_SIGNING_CERTIFICATES)
            }
            else -> {
                pm.getPackageArchiveInfo(path, PackageManager.GET_SIGNATURES)
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun getInstalledPackageInfo(pm: PackageManager, packageName: String): PackageInfo? {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> {
                pm.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
                )
            }
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.P -> {
                pm.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            }
            else -> {
                pm.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun extractCertificateDigests(pkgInfo: PackageInfo): Set<String> {
        val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signingInfo = pkgInfo.signingInfo ?: return emptySet()
            signingInfo.apkContentsSigners?.takeIf { it.isNotEmpty() }
                ?: signingInfo.signingCertificateHistory
                ?: emptyArray()
        } else {
            pkgInfo.signatures ?: emptyArray()
        }
        val md = MessageDigest.getInstance("SHA-256")
        return signatures.map { sig ->
            md.reset()
            md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        }.toSet()
    }
}
