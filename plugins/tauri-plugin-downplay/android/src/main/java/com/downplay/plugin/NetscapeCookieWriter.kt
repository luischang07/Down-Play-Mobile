package com.downplay.plugin

import android.content.Context
import java.io.File
import java.util.Locale

/**
 * Formats and parses browser cookies in Netscape HTTP Cookie File format (`cookies.txt`)
 * suitable for `yt-dlp --cookies`.
 */
object NetscapeCookieWriter {
    data class CookieEntry(
        val domain: String,
        val includeSubdomains: Boolean,
        val path: String,
        val secure: Boolean,
        val expiresEpochSec: Long,
        val name: String,
        val value: String,
        val httpOnly: Boolean = false
    )

    private val HTTP_ONLY_NAMES = setOf(
        "SID", "HSID", "SSID", "APISID", "SAPISID",
        "__Secure-1PSID", "__Secure-3PSID",
        "__Secure-1PSIDTS", "__Secure-3PSIDTS",
        "__Secure-1PAPISID", "__Secure-3PAPISID",
        "__Secure-1PSIDCC", "__Secure-3PSIDCC",
        "LOGIN_INFO", "VISITOR_INFO1_LIVE", "VISITOR_PRIVACY_METADATA",
        "PREF", "NID", "AEC", "SOCS"
    )

    /**
     * Parses a `CookieManager.getCookie(url)` header string (`name=value; name2=value2`)
     * into [CookieEntry] items for [domain].
     */
    fun parseHeaderString(
        domain: String,
        cookieHeader: String?,
        defaultExpirySec: Long = (System.currentTimeMillis() / 1000L) + 86400L * 365L
    ): List<CookieEntry> {
        if (cookieHeader.isNullOrBlank()) return emptyList()
        val cleanDomain = domain.trim().trimStart('.')
        val isSubdomainHost =
            cleanDomain.startsWith("www.", ignoreCase = true) ||
                cleanDomain.startsWith("m.", ignoreCase = true)
        val normalizedDomain = if (isSubdomainHost) cleanDomain else ".$cleanDomain"
        val includeSubdomains = !isSubdomainHost
        val out = mutableListOf<CookieEntry>()
        for (rawPair in cookieHeader.split(';')) {
            val trimmed = rawPair.trim()
            val eqIdx = trimmed.indexOf('=')
            if (eqIdx <= 0) continue
            val name = trimmed.substring(0, eqIdx).trim()
            val value = trimmed.substring(eqIdx + 1).trim()
            if (name.isEmpty()) continue
            val isSecure = name.startsWith("__Secure-") || name.startsWith("__Host-") ||
                name == "SSID" || name == "SAPISID" || name == "LOGIN_INFO"
            val isHttpOnly = name in HTTP_ONLY_NAMES
            out.add(
                CookieEntry(
                    domain = normalizedDomain,
                    includeSubdomains = includeSubdomains,
                    path = "/",
                    secure = isSecure,
                    expiresEpochSec = defaultExpirySec,
                    name = name,
                    value = value,
                    httpOnly = isHttpOnly
                )
            )
        }
        return out
    }

    /**
     * Parses an existing Netscape `cookies.txt` file into [CookieEntry] items.
     */
    fun parseNetscapeFile(content: String): List<CookieEntry> {
        if (content.isBlank()) return emptyList()
        val out = mutableListOf<CookieEntry>()
        for (rawLine in content.lineSequence()) {
            val cleanHost = rawLine.trim()
            if (cleanHost.isEmpty()) continue
            val httpOnly = cleanHost.startsWith("#HttpOnly_")
            val body = if (httpOnly) cleanHost.removePrefix("#HttpOnly_") else cleanHost
            if (body.startsWith("#")) continue
            val parts = body.split('\t')
            if (parts.size < 7) continue
            val rawDom = parts[0].trim()
            val name = parts[5].trim()
            if (rawDom.isEmpty() || name.isEmpty()) continue
            val brokenSub = rawDom.startsWith(".www.") || rawDom.startsWith(".m.")
            val rawIncludeSub = parts[1].trim().equals("TRUE", ignoreCase = true)
            val cleanDom = rawDom.trimStart('.').lowercase(Locale.US)
            val brokenApex = !rawDom.startsWith(".") &&
                !rawIncludeSub &&
                cleanDom.isNotEmpty() &&
                cleanDom == SiteCookieJar.normalizeRootDomain(cleanDom)
            val domain = when {
                brokenSub -> rawDom.substring(1)
                brokenApex -> ".$cleanDom"
                else -> rawDom
            }
            val includeSub = when {
                brokenSub -> false
                brokenApex -> true
                else -> rawIncludeSub
            }
            out.add(
                CookieEntry(
                    domain = domain,
                    includeSubdomains = includeSub,
                    path = parts[2].trim().ifEmpty { "/" },
                    secure = parts[3].trim().equals("TRUE", ignoreCase = true),
                    expiresEpochSec = parts[4].trim().toLongOrNull() ?: 0L,
                    name = name,
                    value = parts[6],
                    httpOnly = httpOnly
                )
            )
        }
        return out
    }

    /**
     * Renders deduplicated [CookieEntry] items as a Netscape `cookies.txt` string.
     */
    fun format(entries: List<CookieEntry>): String {
        val sb = StringBuilder()
        sb.append("# Netscape HTTP Cookie File\n")
        sb.append("# Generated by Down-Play Mobile\n\n")
        val seen = LinkedHashMap<Pair<String, String>, CookieEntry>()
        for (entry in entries) {
            if (entry.name.isBlank()) continue
            seen[entry.domain to entry.name] = entry
        }
        for (entry in seen.values) {
            val prefix = if (entry.httpOnly) "#HttpOnly_" else ""
            val flag = if (entry.includeSubdomains) "TRUE" else "FALSE"
            val secure = if (entry.secure) "TRUE" else "FALSE"
            val safeValue = entry.value.replace("\r", "").replace("\n", "")
            val safeName = entry.name.replace("\t", "").replace("\r", "").replace("\n", "")
            sb.append(prefix)
                .append(entry.domain)
                .append('\t')
                .append(flag)
                .append('\t')
                .append(entry.path.ifBlank { "/" })
                .append('\t')
                .append(secure)
                .append('\t')
                .append(entry.expiresEpochSec.coerceAtLeast(0L))
                .append('\t')
                .append(safeName)
                .append('\t')
                .append(safeValue)
                .append('\n')
        }
        return sb.toString()
    }
}

/**
 * Manages the unified Netscape `site_cookies.txt` jar for all authenticated platforms.
 */
object SiteCookieJar {
    data class ConnectedSiteInfo(
        val domain: String,
        val label: String,
        val cookieCount: Int,
        val updatedAtMs: Long
    )

    private val MULTI_PART_TLDS = setOf(
        "co.uk", "com.mx", "com.br", "com.au", "co.jp", "co.kr", "com.tw", "com.tr", "com.ar", "co.in"
    )

    private val GOOGLE_COMPANION_DOMAINS = setOf(
        "google.com", "accounts.google.com", "googleapis.com", "gstatic.com"
    )

    fun normalizeRootDomain(rawHost: String): String {
        val clean = rawHost.trim().trimStart('.').lowercase(Locale.US)
        if (clean.isEmpty()) return ""
        return when {
            clean == "youtu.be" || clean == "youtube.com" || clean.endsWith(".youtube.com") -> "youtube.com"
            clean == "tiktok.com" || clean.endsWith(".tiktok.com") || clean == "tiktokv.com" || clean.endsWith(".tiktokv.com") -> "tiktok.com"
            clean == "twitter.com" || clean.endsWith(".twitter.com") || clean == "x.com" || clean.endsWith(".x.com") -> "x.com"
            clean == "fb.watch" || clean == "facebook.com" || clean.endsWith(".facebook.com") -> "facebook.com"
            clean == "instagram.com" || clean.endsWith(".instagram.com") -> "instagram.com"
            clean == "reddit.com" || clean.endsWith(".reddit.com") -> "reddit.com"
            clean == "twitch.tv" || clean.endsWith(".twitch.tv") -> "twitch.tv"
            clean == "vimeo.com" || clean.endsWith(".vimeo.com") -> "vimeo.com"
            clean == "soundcloud.com" || clean.endsWith(".soundcloud.com") -> "soundcloud.com"
            clean == "bilibili.com" || clean.endsWith(".bilibili.com") -> "bilibili.com"
            else -> {
                val parts = clean.split('.').filter { it.isNotEmpty() }
                if (parts.size <= 2) return clean
                val lastTwo = "${parts[parts.size - 2]}.${parts[parts.size - 1]}"
                if (lastTwo in MULTI_PART_TLDS && parts.size >= 3) {
                    "${parts[parts.size - 3]}.$lastTwo"
                } else {
                    lastTwo
                }
            }
        }
    }

    fun siteLabel(rootDomain: String): String {
        return when (normalizeRootDomain(rootDomain)) {
            "youtube.com" -> "YouTube"
            "tiktok.com" -> "TikTok"
            "instagram.com" -> "Instagram"
            "x.com" -> "X"
            "facebook.com" -> "Facebook"
            "reddit.com" -> "Reddit"
            "twitch.tv" -> "Twitch"
            "vimeo.com" -> "Vimeo"
            "soundcloud.com" -> "SoundCloud"
            "bilibili.com" -> "Bilibili"
            else -> {
                val base = rootDomain.substringBefore('.')
                base.replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale.US) else it.toString() }
            }
        }
    }

    fun siteCookiesFile(context: Context): File {
        val dir = File(context.filesDir, "cookies")
        if (!dir.exists()) dir.mkdirs()
        val unified = File(dir, "site_cookies.txt")
        if (!unified.exists()) {
            val legacy = File(dir, "youtube_cookies.txt")
            if (legacy.isFile && legacy.length() > 0) {
                runCatching {
                    unified.writeText(legacy.readText(Charsets.UTF_8), Charsets.UTF_8)
                    applyPrivatePermissions(unified)
                }
            }
        }
        return unified
    }

    private fun applyPrivatePermissions(file: File) {
        file.setReadable(false, false)
        file.setReadable(true, true)
        file.setWritable(false, false)
        file.setWritable(true, true)
    }

    private fun matchesSiteGroup(entryDomain: String, targetRoot: String): Boolean {
        val entryRoot = normalizeRootDomain(entryDomain)
        if (entryRoot == targetRoot) return true
        if (targetRoot == "youtube.com" && entryRoot in GOOGLE_COMPANION_DOMAINS) return true
        return false
    }

    fun mergeAndSave(
        context: Context,
        rootDomain: String,
        incoming: List<NetscapeCookieWriter.CookieEntry>
    ): File {
        val targetRoot = normalizeRootDomain(rootDomain)
        val file = siteCookiesFile(context)
        val existing = if (file.isFile) {
            runCatching { NetscapeCookieWriter.parseNetscapeFile(file.readText(Charsets.UTF_8)) }
                .getOrDefault(emptyList())
        } else {
            emptyList()
        }
        val kept = existing.filterNot { matchesSiteGroup(it.domain, targetRoot) }
        val merged = kept + incoming
        file.writeText(NetscapeCookieWriter.format(merged), Charsets.UTF_8)
        applyPrivatePermissions(file)
        return file
    }

    fun removeSite(context: Context, rootDomain: String): List<ConnectedSiteInfo> {
        val targetRoot = normalizeRootDomain(rootDomain)
        val file = siteCookiesFile(context)
        if (!file.isFile) return emptyList()
        val existing = runCatching { NetscapeCookieWriter.parseNetscapeFile(file.readText(Charsets.UTF_8)) }
            .getOrDefault(emptyList())
        val remaining = existing.filterNot { matchesSiteGroup(it.domain, targetRoot) }
        if (remaining.isEmpty()) {
            file.delete()
            val legacy = File(file.parentFile, "youtube_cookies.txt")
            if (legacy.exists()) legacy.delete()
            return emptyList()
        }
        file.writeText(NetscapeCookieWriter.format(remaining), Charsets.UTF_8)
        applyPrivatePermissions(file)
        return listConnectedSites(context)
    }

    fun listConnectedSites(context: Context): List<ConnectedSiteInfo> {
        val file = siteCookiesFile(context)
        if (!file.isFile || file.length() <= 0L) return emptyList()
        val entries = runCatching { NetscapeCookieWriter.parseNetscapeFile(file.readText(Charsets.UTF_8)) }
            .getOrDefault(emptyList())
        if (entries.isEmpty()) return emptyList()

        val hasYoutube = entries.any { normalizeRootDomain(it.domain) == "youtube.com" }
        val counts = LinkedHashMap<String, Int>()
        for (entry in entries) {
            val cleanHost = entry.domain.trimStart('.').lowercase(Locale.US)
            val root = normalizeRootDomain(cleanHost)
            if (root.isEmpty()) continue
            if (root in GOOGLE_COMPANION_DOMAINS || cleanHost == "accounts.google.com") {
                if (hasYoutube) {
                    counts["youtube.com"] = (counts["youtube.com"] ?: 0) + 1
                }
                continue
            }
            counts[root] = (counts[root] ?: 0) + 1
        }

        val updatedAtMs = file.lastModified()
        return counts.entries.map { (domain, count) ->
            ConnectedSiteInfo(
                domain = domain,
                label = siteLabel(domain),
                cookieCount = count,
                updatedAtMs = updatedAtMs
            )
        }
    }
}
