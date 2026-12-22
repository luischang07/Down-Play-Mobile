package com.downplay.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.fail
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

    @Test
    fun rejectsForbiddenFlags() {
        val forbiddenSamples = listOf(
            listOf("--exec", "sh -c id", "--", "https://youtu.be/abc"),
            listOf("--exec=id", "--", "https://youtu.be/abc"),
            listOf("--exec-before-download", "echo hi", "--", "https://youtu.be/abc"),
            listOf("--exec-before-download=id", "--", "https://youtu.be/abc"),
            listOf("--config-locations", "/tmp/evil.conf", "--", "https://youtu.be/abc"),
            listOf("--config-locations=/tmp/evil.conf"),
            listOf("--plugin-dirs", "/tmp/evil-plugins", "--", "https://youtu.be/abc"),
            listOf("--plugin-dirs=/tmp/evil-plugins")
        )
        for (sample in forbiddenSamples) {
            try {
                YtDlpBridge.validateArgs(sample)
                fail("Expected IllegalArgumentException for args: $sample")
            } catch (_: IllegalArgumentException) {
                // expected
            }
        }
    }

    @Test
    fun rejectsUrlsStartingWithDash() {
        val badUrlSamples = listOf(
            listOf("--no-warnings", "--", "-o"),
            listOf("--no-warnings", "--", "--exec=id"),
            listOf("--no-warnings", "--", " -x")
        )
        for (sample in badUrlSamples) {
            try {
                YtDlpBridge.validateArgs(sample)
                fail("Expected IllegalArgumentException for bad URL args: $sample")
            } catch (_: IllegalArgumentException) {
                // expected
            }
        }
    }

    @Test
    fun acceptsValidArgs() {
        val args = listOf(
            "--dump-single-json",
            "--no-warnings",
            "--",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        )
        val split = YtDlpBridge.validateArgs(args)
        assertEquals(listOf("--dump-single-json", "--no-warnings"), split.options)
        assertEquals(listOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), split.urls)
    }
}
