package com.downplay.plugin

import org.junit.Assert.assertEquals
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
}
