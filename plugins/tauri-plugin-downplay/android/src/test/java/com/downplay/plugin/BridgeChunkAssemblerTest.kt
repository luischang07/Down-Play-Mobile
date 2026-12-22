package com.downplay.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.URLEncoder

class BridgeChunkAssemblerTest {
    @Test
    fun reassemblesMultiChunkPayloadWithValidNonce() {
        val nonce = "nonce123"
        val assembler = BridgeChunkAssembler(nonce)

        val p0 = URLEncoder.encode("""{"title":"Mix",""", "UTF-8")
        val p1 = URLEncoder.encode(""""tracks":[1,2]}""", "UTF-8")

        val r0 = assembler.acceptUrl("https://downplay-bridge.invalid/chunk?t=$nonce&i=0&n=2&d=$p0")
        assertTrue(r0 is BridgeChunkAssembler.ChunkResult.Accepted)

        val r1 = assembler.acceptUrl("https://downplay-bridge.invalid/chunk?t=$nonce&i=1&n=2&d=$p1")
        assertTrue(r1 is BridgeChunkAssembler.ChunkResult.Complete)
        assertEquals("""{"title":"Mix","tracks":[1,2]}""", (r1 as BridgeChunkAssembler.ChunkResult.Complete).json)
    }

    @Test
    fun rejectsWrongNonce() {
        val assembler = BridgeChunkAssembler("expected")
        val res = assembler.acceptUrl("https://downplay-bridge.invalid/chunk?t=wrong&i=0&n=1&d=%7B%7D")
        assertTrue(res is BridgeChunkAssembler.ChunkResult.Rejected)
    }

    @Test
    fun ignoresNonBridgeUrls() {
        val assembler = BridgeChunkAssembler("expected")
        val res = assembler.acceptUrl("https://open.spotify.com/playlist/123")
        assertTrue(res is BridgeChunkAssembler.ChunkResult.Ignored)
    }
}
