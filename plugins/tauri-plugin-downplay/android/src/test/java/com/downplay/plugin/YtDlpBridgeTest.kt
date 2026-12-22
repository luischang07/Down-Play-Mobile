package com.downplay.plugin

import org.junit.Assert.assertEquals
import org.junit.Test

class YtDlpBridgeTest {
    @Test
    fun splitsOptionsAndUrlsAtDoubleDash() {
        val args = listOf(
            "--dump-single-json",
            "--no-warnings",
            "--cookies",
            "/data/cookies.txt",
            "--",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        )
        val split = YtDlpBridge.splitOptionsAndUrls(args)
        assertEquals(
            listOf("--dump-single-json", "--no-warnings", "--cookies", "/data/cookies.txt"),
            split.options
        )
        assertEquals(
            listOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
            split.urls
        )
    }

    @Test
    fun handlesArgsWithoutDoubleDash() {
        val args = listOf("--version")
        val split = YtDlpBridge.splitOptionsAndUrls(args)
        assertEquals(listOf("--version"), split.options)
        assertEquals(emptyList<String>(), split.urls)
    }
}
