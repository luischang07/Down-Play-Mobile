package com.downplay.plugin

import java.net.URI

/**
 * Enforces provider-specific HTTPS navigation allowlists matching desktop `webview/mod.rs`.
 */
object ProviderNavigationPolicy {
    enum class Decision {
        BRIDGE,
        ALLOW,
        DENY
    }

    private val AMAZON_TLDS = setOf(
        "com", "co.uk", "de", "fr", "it", "es", "co.jp", "ca", "com.mx",
        "com.br", "com.au", "in", "nl", "se", "pl", "sg", "ae", "sa", "com.tr"
    )

    private val APPLE_AUTH_HOSTS = setOf(
        "idmsa.apple.com",
        "appleid.apple.com",
        "auth.apple.com",
        "iforgot.apple.com",
        "gsa.apple.com",
        "account.apple.com"
    )

    private val GOOGLE_AUTH_HOSTS = setOf(
        "accounts.google.com",
        "accounts.youtube.com",
        "myaccount.google.com",
        "consent.google.com",
        "consent.youtube.com",
        "www.google.com",
        "ogs.google.com",
        "gds.google.com"
    )

    private val REGIONAL_GOOGLE_TLD_RE = Regex("^[a-z]{2,3}(\\.[a-z]{2})?$")

    private fun isGoogleAuthHost(host: String): Boolean {
        if (host in GOOGLE_AUTH_HOSTS) return true
        // Regional Google account/SetSID cookie sync endpoints (e.g. accounts.google.com.mx, accounts.google.es)
        val suffix = when {
            host.startsWith("accounts.google.") -> host.removePrefix("accounts.google.")
            host.startsWith("consent.google.") -> host.removePrefix("consent.google.")
            else -> return false
        }
        return REGIONAL_GOOGLE_TLD_RE.matches(suffix)
    }

    private val FACEBOOK_AUTH_HOSTS = setOf(
        "m.facebook.com",
        "www.facebook.com",
        "login.facebook.com"
    )

    private val GENERIC_SSO_HOSTS = setOf(
        "login.microsoftonline.com",
        "login.live.com",
        "api.twitter.com",
        "twitter.com",
        "www.twitter.com",
        "mobile.twitter.com"
    )

    private val YOUTUBE_HOSTS = setOf(
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "music.youtube.com"
    )

    private fun isLocalOrIpHost(host: String): Boolean {
        if (host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true
        // IPv4 or bracketed/hex IPv6 check
        if (host.matches(Regex("^\\d+\\.\\d+\\.\\d+\\.\\d+$")) || host.contains(':')) return true
        return false
    }

    fun classifySiteLogin(rawUrl: String, targetRootDomain: String): Decision {
        if (rawUrl == "about:blank") return Decision.ALLOW
        val uri = try {
            URI(rawUrl)
        } catch (_: Exception) {
            return Decision.DENY
        }
        if (!uri.scheme.equals("https", ignoreCase = true)) return Decision.DENY
        val host = uri.host?.lowercase() ?: return Decision.DENY
        if (isLocalOrIpHost(host)) return Decision.DENY

        val cleanTarget = SiteCookieJar.normalizeRootDomain(targetRootDomain)
        val hostRoot = SiteCookieJar.normalizeRootDomain(host)
        val allowed = (cleanTarget.isNotEmpty() && (hostRoot == cleanTarget || host.endsWith(".$cleanTarget"))) ||
            isGoogleAuthHost(host) ||
            host in APPLE_AUTH_HOSTS ||
            host in FACEBOOK_AUTH_HOSTS ||
            host in GENERIC_SSO_HOSTS ||
            (cleanTarget == "tiktok.com" && (host == "tiktokv.com" || host.endsWith(".tiktokv.com") || host == "byteoversea.com" || host.endsWith(".byteoversea.com"))) ||
            (cleanTarget == "x.com" && (host == "twitter.com" || host.endsWith(".twitter.com") || host == "twimg.com" || host.endsWith(".twimg.com")))
        return if (allowed) Decision.ALLOW else Decision.DENY
    }

    fun classify(provider: String, rawUrl: String): Decision {
        if (rawUrl == "about:blank") return Decision.ALLOW
        val uri = try {
            URI(rawUrl)
        } catch (_: Exception) {
            return Decision.DENY
        }
        if (!uri.scheme.equals("https", ignoreCase = true)) return Decision.DENY
        val host = uri.host?.lowercase() ?: return Decision.DENY

        if (host == BridgeChunkAssembler.BRIDGE_HOST) {
            return Decision.BRIDGE
        }

        val allowed = when (provider.lowercase()) {
            "youtube" -> isYouTubeOrGoogleAuthHost(host)
            "spotify" -> isSpotifyOrOAuthHost(host)
            "amazon" -> isAmazonOrAuthHost(host)
            "apple" -> isAppleMusicOrAuthHost(host)
            else -> false
        }
        return if (allowed) Decision.ALLOW else Decision.DENY
    }

    /**
     * Returns true ONLY for the provider's actual music content hosts where scraper JS
     * is permitted to run (never OAuth / Google / Facebook / Apple ID / Amazon account hosts).
     */
    fun isScraperContentHost(provider: String, url: String): Boolean {
        val uri = try {
            URI(url)
        } catch (_: Exception) {
            return false
        }
        if (!uri.scheme.equals("https", ignoreCase = true)) return false
        val host = uri.host?.lowercase() ?: return false
        return when (provider.lowercase()) {
            "spotify" -> host == "open.spotify.com"
            "amazon" -> host.startsWith("music.amazon.") && host.removePrefix("music.amazon.") in AMAZON_TLDS
            "apple" -> host == "music.apple.com"
            else -> false
        }
    }

    /**
     * Returns true when a navigation target represents a sign-in / auth wall for the provider.
     */
    fun isAuthRedirectUrl(provider: String, url: String): Boolean {
        val uri = try {
            URI(url)
        } catch (_: Exception) {
            return false
        }
        val host = uri.host?.lowercase() ?: return false
        val pathLower = uri.path?.lowercase() ?: ""
        return when (provider.lowercase()) {
            "spotify" -> host == "accounts.spotify.com"
            "apple" -> host in APPLE_AUTH_HOSTS
            "amazon" -> isAmazonOrAuthHost(host) && (
                pathLower.contains("/ap/signin") ||
                    pathLower.contains("/signin") ||
                    pathLower.contains("/ax/claim") ||
                    host == "na.account.amazon.com" ||
                    host == "eu.account.amazon.com"
                )
            else -> false
        }
    }

    fun scraperAllowedOrigins(provider: String): Set<String> {
        return when (provider.lowercase()) {
            "spotify" -> setOf("https://open.spotify.com")
            "apple" -> setOf("https://music.apple.com")
            "amazon" -> AMAZON_TLDS.map { "https://music.amazon.$it" }.toSet()
            else -> emptySet()
        }
    }

    private fun isYouTubeOrGoogleAuthHost(host: String): Boolean {
        return host in YOUTUBE_HOSTS ||
            isGoogleAuthHost(host) ||
            host.endsWith(".youtube.com")
    }

    private fun isSpotifyOrOAuthHost(host: String): Boolean {
        return host == "open.spotify.com" ||
            host == "accounts.spotify.com" ||
            host.endsWith(".spotify.com") ||
            isGoogleAuthHost(host) ||
            host == "appleid.apple.com" ||
            host in FACEBOOK_AUTH_HOSTS
    }

    private fun isAmazonOrAuthHost(host: String): Boolean {
        if (host.startsWith("music.amazon.")) {
            val suffix = host.removePrefix("music.amazon.")
            if (suffix in AMAZON_TLDS) return true
        }
        if (host.startsWith("www.amazon.")) {
            val suffix = host.removePrefix("www.amazon.")
            if (suffix in AMAZON_TLDS) return true
        }
        if (host.startsWith("amazon.")) {
            val suffix = host.removePrefix("amazon.")
            if (suffix in AMAZON_TLDS) return true
        }
        return host == "na.account.amazon.com" || host == "eu.account.amazon.com"
    }

    private fun isAppleMusicOrAuthHost(host: String): Boolean {
        return host == "music.apple.com" ||
            host == "embed.music.apple.com" ||
            host == "authorize.music.apple.com" ||
            host in APPLE_AUTH_HOSTS
    }
}
