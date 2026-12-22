package com.downplay.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SharedUrlExtractorTest {
    @Test
    fun extractsFirstUrlFromShareText() {
        assertEquals(
            "https://youtu.be/dQw4w9WgXcQ?si=abc",
            SharedUrlExtractor.extractFirstUrl("Check this out: https://youtu.be/dQw4w9WgXcQ?si=abc!")
        )
        assertEquals(
            "https://music.youtube.com/watch?v=12345",
            SharedUrlExtractor.extractFirstUrl("Listening to (https://music.youtube.com/watch?v=12345).")
        )
        assertNull(SharedUrlExtractor.extractFirstUrl("No link here at all"))
    }

    @Test
    fun enforcesInputAndUrlLengthCaps() {
        val prefixPadding = "a ".repeat(4200) // 8400 chars > 8192
        assertNull(
            SharedUrlExtractor.extractFirstUrl("${prefixPadding}https://youtu.be/afterLimit")
        )

        val base = "https://example.com/"
        val exactMaxUrl = base + "x".repeat(SharedUrlExtractor.MAX_URL_CHARS - base.length)
        assertEquals(exactMaxUrl, SharedUrlExtractor.extractFirstUrl(exactMaxUrl))

        val overMaxUrl = base + "x".repeat(SharedUrlExtractor.MAX_URL_CHARS - base.length + 1)
        assertNull(SharedUrlExtractor.extractFirstUrl(overMaxUrl))
    }
}
