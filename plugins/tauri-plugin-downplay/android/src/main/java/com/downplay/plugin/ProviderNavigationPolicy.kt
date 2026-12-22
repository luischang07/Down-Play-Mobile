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

    private val YOUTUBE_HOSTS = setOf(
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "music.youtube.com",
        "accounts.google.com",
        "accounts.youtube.com",
        "myaccount.google.com",
        "consent.google.com",
        "consent.youtube.com"
    )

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

    private fun isYouTubeOrGoogleAuthHost(host: String): Boolean {
        return host in YOUTUBE_HOSTS ||
            host.endsWith(".youtube.com") ||
            host.endsWith(".google.com") ||
            host.endsWith(".gstatic.com")
    }

    private fun isSpotifyOrOAuthHost(host: String): Boolean {
        return host == "open.spotify.com" ||
            host == "accounts.spotify.com" ||
            host.endsWith(".spotify.com") ||
            host == "accounts.google.com" ||
            host.endsWith(".google.com") ||
            host == "appleid.apple.com" ||
            host == "www.facebook.com" ||
            host == "m.facebook.com" ||
            host.endsWith(".facebook.com")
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
