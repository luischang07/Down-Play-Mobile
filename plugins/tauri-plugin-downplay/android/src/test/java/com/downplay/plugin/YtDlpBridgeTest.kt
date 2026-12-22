package com.downplay.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.nio.file.Files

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

    @Test
    fun prunesYtDlpCacheByAgeAndMaxBytes() {
        val dir = Files.createTempDirectory("ytdlp-cache-test").toFile()
        try {
            val now = 1_700_000_000_000L
            val oldFile = File(dir, "old.json").apply {
                writeBytes(ByteArray(100))
                setLastModified(now - YtDlpBridge.YTDLP_CACHE_MAX_AGE_MS - 1_000L)
            }
            val midFile = File(dir, "mid.json").apply {
                writeBytes(ByteArray(600))
                setLastModified(now - 60_000L)
            }
            val newFile = File(dir, "new.json").apply {
                writeBytes(ByteArray(600))
                setLastModified(now - 1_000L)
            }

            val deleted = YtDlpBridge.pruneCacheDirectory(
                rootDir = dir,
                maxBytes = 700L,
                maxAgeMs = YtDlpBridge.YTDLP_CACHE_MAX_AGE_MS,
                nowMs = now
            )

            assertEquals(2, deleted)
            assertFalse(oldFile.exists())
            assertFalse(midFile.exists())
            assertTrue(newFile.exists())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun prunesStaleStagingFilesOlderThan24Hours() {
        val dir = Files.createTempDirectory("staging-cache-test").toFile()
        try {
            val now = 1_700_000_000_000L
            val stale = File(dir, "orphan.part").apply {
                writeBytes(ByteArray(128))
                setLastModified(now - MediaStoreBridge.STAGING_MAX_AGE_MS - 1_000L)
            }
            val fresh = File(dir, "active.part").apply {
                writeBytes(ByteArray(128))
                setLastModified(now - 60_000L)
            }

            val deleted = MediaStoreBridge.pruneStaleFiles(
                rootDir = dir,
                maxAgeMs = MediaStoreBridge.STAGING_MAX_AGE_MS,
                nowMs = now
            )

            assertEquals(1, deleted)
            assertFalse(stale.exists())
            assertTrue(fresh.exists())
        } finally {
            dir.deleteRecursively()
        }
    }
}
