package com.downplay.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProviderNavigationPolicyTest {
    @Test
    fun enforcesProviderAllowlistsAndBridgeHost() {
        assertEquals(
            ProviderNavigationPolicy.Decision.BRIDGE,
            ProviderNavigationPolicy.classify("spotify", "https://downplay-bridge.invalid/chunk?t=1")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("youtube", "https://accounts.google.com/v3/signin")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.DENY,
            ProviderNavigationPolicy.classify("youtube", "https://evil.example.com/phish")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("amazon", "https://music.amazon.es/playlists/123")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("apple", "https://idmsa.apple.com/auth")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.DENY,
            ProviderNavigationPolicy.classify("apple", "http://music.apple.com/insecure")
        )
    }

    @Test
    fun narrowsGoogleAndFacebookWildcardsToExactAuthHosts() {
        // Allowed exact auth hosts
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("youtube", "https://accounts.google.com/signin")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("youtube", "https://accounts.youtube.com/accounts/CheckConnection")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("youtube", "https://myaccount.google.com/security")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("spotify", "https://m.facebook.com/login.php")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("spotify", "https://www.facebook.com/v18.0/dialog/oauth")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.ALLOW,
            ProviderNavigationPolicy.classify("spotify", "https://login.facebook.com/login")
        )

        // Rejected broad google.com / facebook.com subdomains
        assertEquals(
            ProviderNavigationPolicy.Decision.DENY,
            ProviderNavigationPolicy.classify("youtube", "https://mail.google.com/mail/u/0/")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.DENY,
            ProviderNavigationPolicy.classify("youtube", "https://drive.google.com/file/d/123")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.DENY,
            ProviderNavigationPolicy.classify("spotify", "https://script.google.com/macros/s/123")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.DENY,
            ProviderNavigationPolicy.classify("spotify", "https://developers.facebook.com/docs")
        )
        assertEquals(
            ProviderNavigationPolicy.Decision.DENY,
            ProviderNavigationPolicy.classify("spotify", "https://graph.facebook.com/me")
        )
    }

    @Test
    fun scraperContentHostMatchesOnlyProviderContentHosts() {
        assertTrue(
            ProviderNavigationPolicy.isScraperContentHost(
                "spotify",
                "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
            )
        )
        assertTrue(
            ProviderNavigationPolicy.isScraperContentHost(
                "amazon",
                "https://music.amazon.com/user-playlists/abc"
            )
        )
        assertTrue(
            ProviderNavigationPolicy.isScraperContentHost(
                "amazon",
                "https://music.amazon.es/playlists/123"
            )
        )
        assertTrue(
            ProviderNavigationPolicy.isScraperContentHost(
                "apple",
                "https://music.apple.com/us/playlist/test/pl.123"
            )
        )

        // Must NEVER match OAuth / login / non-content / cleartext hosts
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "spotify",
                "https://accounts.spotify.com/en/login"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "spotify",
                "https://accounts.google.com/v3/signin"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "spotify",
                "https://www.facebook.com/login"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "apple",
                "https://idmsa.apple.com/auth"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "apple",
                "https://appleid.apple.com/auth"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "amazon",
                "https://www.amazon.com/ap/signin"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "amazon",
                "https://na.account.amazon.com/ap/signin"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "youtube",
                "https://www.youtube.com/watch?v=123"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "spotify",
                "http://open.spotify.com/playlist/123"
            )
        )
        assertFalse(
            ProviderNavigationPolicy.isScraperContentHost(
                "spotify",
                "about:blank"
            )
        )
    }
}
