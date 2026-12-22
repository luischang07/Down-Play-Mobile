package com.downplay.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NetscapeCookieWriterTest {
    @Test
    fun parsesAndFormatsHttpOnlyAndSecureCookies() {
        val header = "SAPISID=abc123/xyz; PREF=tz=UTC; __Secure-3PSID=secret_val"
        val entries = NetscapeCookieWriter.parseHeaderString("youtube.com", header, 1900000000L)
        assertEquals(3, entries.size)

        val formatted = NetscapeCookieWriter.format(entries)
        assertTrue(formatted.contains("# Netscape HTTP Cookie File"))
        assertTrue(formatted.contains("#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t1900000000\tSAPISID\tabc123/xyz"))
        assertTrue(formatted.contains("#HttpOnly_.youtube.com\tTRUE\t/\tFALSE\t1900000000\tPREF\ttz=UTC"))
        assertTrue(formatted.contains("#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t1900000000\t__Secure-3PSID\tsecret_val"))
    }

    @Test
    fun deduplicatesEntriesByDomainAndName() {
        val e1 = NetscapeCookieWriter.CookieEntry(".youtube.com", true, "/", true, 100L, "SID", "old", true)
        val e2 = NetscapeCookieWriter.CookieEntry(".youtube.com", true, "/", true, 200L, "SID", "new", true)
        val formatted = NetscapeCookieWriter.format(listOf(e1, e2))
        val lines = formatted.lines().filter { it.contains("SID") }
        assertEquals(1, lines.size)
        assertTrue(lines[0].endsWith("\tnew"))
    }
}
