package com.downplay.plugin

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/**
 * Reassembles chunked bridge payloads sent from injected scraper scripts via
 * `https://downplay-bridge.invalid/chunk?t=<nonce>&i=<i>&n=<n>&d=<encoded>`.
 */
class BridgeChunkAssembler(private val expectedNonce: String) {
    companion object {
        const val BRIDGE_HOST = "downplay-bridge.invalid"
        const val MAX_CHUNKS = 512
        const val MAX_CHUNK_BYTES = 32_768
        const val MAX_TOTAL_BYTES = 2 * 1024 * 1024
    }

    private var expectedTotal: Int? = null
    private val chunks = HashMap<Int, String>()
    private var totalBytes = 0

    sealed class ChunkResult {
        data object Ignored : ChunkResult()
        data class Accepted(val received: Int, val total: Int) : ChunkResult()
        data class Complete(val json: String) : ChunkResult()
        data class Rejected(val reason: String) : ChunkResult()
    }

    fun acceptUrl(rawUrl: String): ChunkResult {
        val uri = try {
            URI(rawUrl)
        } catch (_: Exception) {
            return ChunkResult.Ignored
        }
        if (!uri.scheme.equals("https", ignoreCase = true)) return ChunkResult.Ignored
        if (!uri.host.equals(BRIDGE_HOST, ignoreCase = true)) return ChunkResult.Ignored

        val params = parseQuery(uri.rawQuery ?: "")
        val token = params["t"] ?: return ChunkResult.Rejected("Missing nonce")
        if (token != expectedNonce) {
            return ChunkResult.Rejected("Invalid nonce")
        }

        val index = params["i"]?.toIntOrNull() ?: return ChunkResult.Rejected("Invalid chunk index")
        val total = params["n"]?.toIntOrNull() ?: return ChunkResult.Rejected("Invalid chunk total")
        val data = params["d"] ?: ""

        if (total <= 0 || total > MAX_CHUNKS) {
            return ChunkResult.Rejected("Chunk count out of bounds: $total")
        }
        if (index < 0 || index >= total) {
            return ChunkResult.Rejected("Chunk index out of bounds: $index/$total")
        }
        if (data.toByteArray(StandardCharsets.UTF_8).size > MAX_CHUNK_BYTES) {
            return ChunkResult.Rejected("Chunk exceeds max bytes")
        }

        val prevTotal = expectedTotal
        if (prevTotal == null) {
            expectedTotal = total
        } else if (prevTotal != total) {
            return ChunkResult.Rejected("Mismatched total chunks")
        }

        if (!chunks.containsKey(index)) {
            val bytes = data.toByteArray(StandardCharsets.UTF_8).size
            if (totalBytes + bytes > MAX_TOTAL_BYTES) {
                return ChunkResult.Rejected("Total payload exceeds 2 MB limit")
            }
            totalBytes += bytes
            chunks[index] = data
        }

        if (chunks.size == total) {
            val sb = StringBuilder()
            for (i in 0 until total) {
                val part = chunks[i] ?: return ChunkResult.Rejected("Missing chunk $i")
                sb.append(part)
            }
            return ChunkResult.Complete(sb.toString())
        }

        return ChunkResult.Accepted(chunks.size, total)
    }

    private fun parseQuery(rawQuery: String): Map<String, String> {
        if (rawQuery.isEmpty()) return emptyMap()
        val map = HashMap<String, String>()
        for (pair in rawQuery.split('&')) {
            val eq = pair.indexOf('=')
            if (eq <= 0) continue
            val k = URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8.name())
            val v = URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8.name())
            map[k] = v
        }
        return map
    }
}
