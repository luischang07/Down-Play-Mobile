package com.downplay.plugin

import android.content.Context
import android.util.Log
import androidx.javascriptengine.IsolateStartupParameters
import androidx.javascriptengine.JavaScriptIsolate
import androidx.javascriptengine.JavaScriptSandbox
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/**
 * Localhost-only HTTP bridge backed by Android's Chromium V8 JIT (`androidx.javascriptengine`)
 * for solving yt-dlp's YouTube EJS (`n` / `sig`) challenges ~20-50x faster than QuickJS,
 * with in-RAM and on-disk `preprocessed_player` caching.
 */
object V8ChallengeServer {
    private const val TAG = "DownPlayV8"
    private const val MAX_CACHED_PLAYERS = 4
    // YouTube base.js AST preprocessing (meriyah + astring) spikes >200MB; idle isolate still closes after 5m
    private const val MAX_ISOLATE_HEAP_BYTES = 512L * 1024L * 1024L
    private const val IDLE_ISOLATE_TIMEOUT_MS = 5L * 60L * 1000L
    private const val DISK_SLICE_CHARS = 256 * 1024
    private const val MAX_CONCURRENT_CLIENTS = 4
    private const val HEADER_READ_TIMEOUT_MS = 5_000
    private const val BODY_READ_TIMEOUT_MS = 35_000

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val initMutex = Mutex()
    private val evalMutex = Mutex()
    private val clientSemaphore = Semaphore(MAX_CONCURRENT_CLIENTS)
    private val namedDataSeq = AtomicLong(0L)

    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var serverSocket: ServerSocket? = null

    @Volatile
    private var port: Int = 0

    @Volatile
    private var token: String = ""

    @Volatile
    private var pluginRootDir: File? = null

    @Volatile
    private var sandbox: JavaScriptSandbox? = null

    @Volatile
    private var isolate: JavaScriptIsolate? = null

    @Volatile
    private var isolateHasLibCore: Boolean = false

    @Volatile
    private var idleCloseJob: Job? = null

    @Volatile
    private var lastActivityNs: Long = 0L

    private val isolatePlayers = LinkedHashSet<String>()

    /**
     * Starts the V8 sandbox + localhost bridge and writes the yt-dlp Python plugin into cacheDir.
     * Returns the `--plugin-dirs` path if V8 sandbox is supported and ready, or null to fall back to QuickJS.
     */
    suspend fun ensureReady(context: Context): String? {
        val ctx = context.applicationContext
        appContext = ctx
        if (port > 0 && pluginRootDir != null) {
            return pluginRootDir?.absolutePath
        }
        return initMutex.withLock {
            if (port > 0 && pluginRootDir != null) {
                return@withLock pluginRootDir?.absolutePath
            }
            if (!JavaScriptSandbox.isSupported()) {
                Log.i(TAG, "JavaScriptSandbox not supported; using QuickJS fallback")
                return@withLock null
            }
            try {
                val sb = JavaScriptSandbox.createConnectedInstanceAsync(ctx)
                    .get(10, TimeUnit.SECONDS)
                if (!sb.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_PROVIDE_CONSUME_ARRAY_BUFFER) ||
                    !sb.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_PROMISE_RETURN)
                ) {
                    Log.i(TAG, "JavaScriptSandbox missing required features; using QuickJS fallback")
                    runCatching { sb.close() }
                    return@withLock null
                }
                sandbox = sb
                ensureIsolateLocked(sb)
                scheduleIdleIsolateClose()

                val secret = generateToken()
                val ss = ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))
                try {
                    val boundPort = ss.localPort
                    val dir = writePluginFiles(ctx, boundPort, secret)
                    serverSocket = ss
                    token = secret
                    port = boundPort
                    startAcceptLoop(ss)
                    pluginRootDir = dir
                    Log.i(TAG, "V8 challenge server ready on 127.0.0.1:$boundPort")
                    dir.absolutePath
                } catch (t: Throwable) {
                    port = 0
                    serverSocket = null
                    runCatching { ss.close() }
                    throw t
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Failed to start V8 challenge server; using QuickJS fallback", e)
                null
            }
        }
    }

    private fun generateToken(): String {
        return secureRandomHex(18)
    }

    private fun ensureIsolateLocked(sb: JavaScriptSandbox): JavaScriptIsolate {
        isolate?.let { return it }
        val params = IsolateStartupParameters()
        if (sb.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_ISOLATE_MAX_HEAP_SIZE)) {
            params.maxHeapSizeBytes = MAX_ISOLATE_HEAP_BYTES
        }
        val iso = sb.createIsolate(params)
        val bootstrap = """
            globalThis.__dpPlayers = Object.create(null);
            globalThis.__dpHasSolver = false;
            globalThis.__dpSolve = null;
            globalThis.__dpDecodeU16 = function(buf) {
                const u16 = new Uint16Array(buf);
                const parts = [];
                for (let i = 0; i < u16.length; i += 16384) {
                    parts.push(String.fromCharCode.apply(null, u16.subarray(i, i + 16384)));
                }
                return parts.join('');
            };
            'ok';
        """.trimIndent()
        iso.evaluateJavaScriptAsync(bootstrap).get(10, TimeUnit.SECONDS)
        isolate = iso
        isolateHasLibCore = false
        isolatePlayers.clear()
        lastActivityNs = System.nanoTime()
        return iso
    }

    private fun scheduleIdleIsolateClose() {
        idleCloseJob?.cancel()
        idleCloseJob = scope.launch {
            delay(IDLE_ISOLATE_TIMEOUT_MS)
            evalMutex.withLock {
                val idleNs = System.nanoTime() - lastActivityNs
                if (isolate != null && idleNs >= TimeUnit.MILLISECONDS.toNanos(IDLE_ISOLATE_TIMEOUT_MS)) {
                    Log.i(TAG, "Closing idle V8 isolate to reclaim memory")
                    resetIsolateLocked(resetSandbox = false)
                }
            }
        }
    }

    private fun touchPlayerLocked(iso: JavaScriptIsolate, playerUrl: String) {
        isolatePlayers.remove(playerUrl)
        isolatePlayers.add(playerUrl)
        while (isolatePlayers.size > MAX_CACHED_PLAYERS) {
            val oldest = isolatePlayers.iterator().next()
            isolatePlayers.remove(oldest)
            val oldestLit = JSONObject.quote(oldest)
            runCatching {
                iso.evaluateJavaScriptAsync("delete globalThis.__dpPlayers[$oldestLit]; 'ok';")
                    .get(5, TimeUnit.SECONDS)
            }
        }
    }

    private fun resetIsolateLocked(resetSandbox: Boolean) {
        runCatching { isolate?.close() }
        isolate = null
        isolateHasLibCore = false
        isolatePlayers.clear()
        if (resetSandbox) {
            runCatching { sandbox?.close() }
            sandbox = null
        }
    }

    /** Resets the V8 isolate and cached preprocessed players (e.g. after updating yt-dlp). */
    suspend fun invalidate(context: Context) {
        idleCloseJob?.cancel()
        idleCloseJob = null
        evalMutex.withLock {
            resetIsolateLocked(resetSandbox = false)
            runCatching {
                File(context.applicationContext.cacheDir, "v8-players").deleteRecursively()
            }
        }
    }

    private fun getOrReconnectIsolateLocked(): JavaScriptIsolate {
        val ctx = appContext ?: throw IllegalStateException("No context")
        val sb = sandbox ?: JavaScriptSandbox.createConnectedInstanceAsync(ctx)
            .get(10, TimeUnit.SECONDS)
            .also { sandbox = it }
        return ensureIsolateLocked(sb)
    }

    private fun playerCacheFile(playerUrl: String): File? {
        val ctx = appContext ?: return null
        val dir = File(ctx.cacheDir, "v8-players").apply { mkdirs() }
        val hash = MessageDigest.getInstance("SHA-256")
            .digest(playerUrl.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        return File(dir, "$hash.js")
    }

    private fun prunePlayerCache() {
        val ctx = appContext ?: return
        val dir = File(ctx.cacheDir, "v8-players")
        val files = dir.listFiles()?.filter { it.isFile && it.name.endsWith(".js") } ?: return
        if (files.size <= MAX_CACHED_PLAYERS) return
        files.sortedByDescending { it.lastModified() }
            .drop(MAX_CACHED_PLAYERS)
            .forEach { runCatching { it.delete() } }
    }

    private fun nextDataKey(prefix: String): String = "${prefix}_${namedDataSeq.incrementAndGet()}"

    private fun provideUtf16(iso: JavaScriptIsolate, prefix: String, text: String): String {
        val key = nextDataKey(prefix)
        iso.provideNamedData(key, text.toByteArray(Charsets.UTF_16LE))
        return key
    }

    private suspend fun handleSolve(bodyBytes: ByteArray): Pair<Int, String> {
        val reqJson = JSONObject(String(bodyBytes, Charsets.UTF_8))
        val playerUrl = reqJson.optString("playerUrl", "")
        val requests = reqJson.optJSONArray("requests") ?: JSONArray()
        val libCode = reqJson.optString("libCode", "")
        val coreCode = reqJson.optString("coreCode", "")
        val playerCode = reqJson.optString("playerCode", "")

        if (playerUrl.isEmpty() || requests.length() == 0) {
            return 400 to """{"status":"error","error":"missing playerUrl or requests"}"""
        }

        return evalMutex.withLock {
            val startedNs = System.nanoTime()
            lastActivityNs = startedNs
            try {
                val iso = getOrReconnectIsolateLocked()

                // 1. Ensure lib + core solver scripts are loaded in V8 isolate
                if (!isolateHasLibCore) {
                    if (libCode.isEmpty() || coreCode.isEmpty()) {
                        val hasPlayerOnDisk = isolatePlayers.contains(playerUrl) ||
                            (playerCacheFile(playerUrl)?.let { it.isFile && it.length() > 128 } == true)
                        return@withLock 200 to JSONObject()
                            .put("status", "need_init")
                            .put("needPlayer", !hasPlayerOnDisk)
                            .toString()
                    }
                    val libKey = provideUtf16(iso, "lib", libCode)
                    val coreKey = provideUtf16(iso, "core", coreCode)
                    val initScript = """
                        (async () => {
                            const libSrc = __dpDecodeU16(await android.consumeNamedDataAsArrayBuffer('$libKey'));
                            const coreSrc = __dpDecodeU16(await android.consumeNamedDataAsArrayBuffer('$coreKey'));
                            (0, eval)(libSrc);
                            const libRoot = (typeof lib !== 'undefined' && lib) ? (lib.lib || lib) : null;
                            if (libRoot && typeof libRoot === 'object') {
                                Object.assign(globalThis, libRoot);
                            }
                            globalThis.require = function(name) {
                                const result = libRoot ? libRoot[name] : undefined;
                                if (!result) throw new Error('Missing library: ' + name);
                                return result;
                            };
                            if (typeof globalThis.structuredClone !== 'function') {
                                globalThis.structuredClone = function(x) { return JSON.parse(JSON.stringify(x)); };
                            }
                            (0, eval)(coreSrc);
                            const solverFn = (typeof jsc === 'function')
                                ? jsc
                                : (typeof jsc !== 'undefined' && jsc && typeof jsc.default === 'function' ? jsc.default : null);
                            globalThis.__dpSolve = solverFn;
                            globalThis.__dpHasSolver = (typeof solverFn === 'function');
                            return globalThis.__dpHasSolver ? 'ok' : ('missing_jsc:' + typeof jsc);
                        })()
                    """.trimIndent()
                    val initRes = iso.evaluateJavaScriptAsync(initScript).get(15, TimeUnit.SECONDS)
                    if (initRes != "ok") {
                        throw IllegalStateException("Solver init failed: $initRes")
                    }
                    isolateHasLibCore = true
                }

                // 2. Check if preprocessed player is already in V8 RAM or on disk
                var isPreprocessed = isolatePlayers.contains(playerUrl)
                if (isPreprocessed) {
                    touchPlayerLocked(iso, playerUrl)
                } else {
                    val diskFile = playerCacheFile(playerUrl)
                    if (diskFile != null && diskFile.isFile && diskFile.length() > 128) {
                        val cachedPreprocessed = diskFile.readText(Charsets.UTF_8)
                        val pKey = provideUtf16(iso, "pre", cachedPreprocessed)
                        val urlLit = JSONObject.quote(playerUrl)
                        val loadScript = """
                            (async () => {
                                globalThis.__dpPlayers[$urlLit] = __dpDecodeU16(
                                    await android.consumeNamedDataAsArrayBuffer('$pKey')
                                );
                                return 'ok';
                            })()
                        """.trimIndent()
                        iso.evaluateJavaScriptAsync(loadScript).get(10, TimeUnit.SECONDS)
                        touchPlayerLocked(iso, playerUrl)
                        isPreprocessed = true
                    }
                }

                if (!isPreprocessed && playerCode.isEmpty()) {
                    return@withLock 200 to JSONObject()
                        .put("status", "need_player")
                        .toString()
                }

                val urlLit = JSONObject.quote(playerUrl)
                val reqsLit = requests.toString()

                val evalResult = if (isPreprocessed) {
                    val solveScript = """
                        (() => {
                            const out = globalThis.__dpSolve({
                                type: 'preprocessed',
                                preprocessed_player: globalThis.__dpPlayers[$urlLit],
                                requests: $reqsLit
                            });
                            return JSON.stringify(out);
                        })()
                    """.trimIndent()
                    iso.evaluateJavaScriptAsync(solveScript).get(15, TimeUnit.SECONDS)
                } else {
                    val rawKey = provideUtf16(iso, "raw", playerCode)
                    val solveScript = """
                        (async () => {
                            const rawPlayer = __dpDecodeU16(await android.consumeNamedDataAsArrayBuffer('$rawKey'));
                            const out = globalThis.__dpSolve({
                                type: 'player',
                                player: rawPlayer,
                                requests: $reqsLit,
                                output_preprocessed: true
                            });
                            if (out && out.preprocessed_player) {
                                globalThis.__dpPlayers[$urlLit] = out.preprocessed_player;
                                delete out.preprocessed_player;
                            }
                            return JSON.stringify(out);
                        })()
                    """.trimIndent()
                    val resStr = iso.evaluateJavaScriptAsync(solveScript).get(30, TimeUnit.SECONDS)
                    touchPlayerLocked(iso, playerUrl)
                    schedulePersistPreprocessedPlayer(playerUrl)
                    resStr
                }

                val parsed = JSONObject(evalResult)
                val responses = parsed.optJSONArray("responses")
                val allErrored = responses != null && responses.length() > 0 &&
                    (0 until responses.length()).all { responses.optJSONObject(it)?.optString("type") == "error" }
                if (parsed.optString("type") == "error" || (isPreprocessed && allErrored)) {
                    // Evict potentially corrupt/stale cached preprocessed player and ask yt-dlp for raw player
                    if (isPreprocessed) {
                        isolatePlayers.remove(playerUrl)
                        runCatching {
                            iso.evaluateJavaScriptAsync("delete globalThis.__dpPlayers[$urlLit]; 'ok';")
                                .get(5, TimeUnit.SECONDS)
                        }
                        playerCacheFile(playerUrl)?.delete()
                        if (playerCode.isEmpty()) {
                            return@withLock 200 to JSONObject()
                                .put("status", "need_player")
                                .toString()
                        }
                    }
                    return@withLock 200 to JSONObject()
                        .put("status", "error")
                        .put("error", parsed.optString("error", "jsc error"))
                        .toString()
                }
                val elapsedMs = (System.nanoTime() - startedNs) / 1_000_000L
                Log.i(TAG, "V8 solved ${requests.length()} challenge(s) in ${elapsedMs}ms (cached=$isPreprocessed)")
                200 to JSONObject()
                    .put("status", "ok")
                    .put("result", parsed)
                    .toString()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "V8 solve failed, resetting isolate", e)
                resetIsolateLocked(resetSandbox = e.javaClass.simpleName.contains("SandboxDead"))
                500 to JSONObject()
                    .put("status", "error")
                    .put("error", e.message ?: e.javaClass.simpleName)
                    .toString()
            } finally {
                lastActivityNs = System.nanoTime()
                if (isolate != null) {
                    scheduleIdleIsolateClose()
                }
            }
        }
    }

    /**
     * Reads `globalThis.__dpPlayers[url]` out of the V8 isolate in 256 KB slices (staying well
     * below Android's 1 MB Binder limit) and streams it directly to cacheDir after returning to yt-dlp.
     */
    private fun schedulePersistPreprocessedPlayer(playerUrl: String) {
        scope.launch {
            evalMutex.withLock {
                val iso = isolate ?: return@withLock
                val cacheFile = playerCacheFile(playerUrl) ?: return@withLock
                if (cacheFile.isFile && cacheFile.length() > 128) return@withLock
                val tmp = File(cacheFile.parentFile, "${cacheFile.name}.tmp")
                try {
                    val urlLit = JSONObject.quote(playerUrl)
                    val lenStr = iso.evaluateJavaScriptAsync(
                        "String((globalThis.__dpPlayers[$urlLit] || '').length)"
                    ).get(5, TimeUnit.SECONDS)
                    val totalLen = lenStr.toIntOrNull() ?: 0
                    if (totalLen <= 0 || totalLen > 12 * 1024 * 1024) return@withLock

                    tmp.bufferedWriter(Charsets.UTF_8).use { writer ->
                        var offset = 0
                        while (offset < totalLen) {
                            val end = (offset + DISK_SLICE_CHARS).coerceAtMost(totalLen)
                            val chunk = iso.evaluateJavaScriptAsync(
                                "globalThis.__dpPlayers[$urlLit].slice($offset, $end)"
                            ).get(5, TimeUnit.SECONDS)
                            writer.write(chunk)
                            offset = end
                        }
                    }
                    if (!tmp.renameTo(cacheFile)) {
                        val copied = runCatching {
                            tmp.copyTo(cacheFile, overwrite = true)
                            true
                        }.getOrDefault(false)
                        runCatching { tmp.delete() }
                        if (!copied) runCatching { cacheFile.delete() }
                    }
                    prunePlayerCache()
                } catch (e: CancellationException) {
                    runCatching { tmp.delete() }
                    throw e
                } catch (e: Throwable) {
                    runCatching { tmp.delete() }
                    Log.w(TAG, "Failed to persist preprocessed player to disk", e)
                } finally {
                    lastActivityNs = System.nanoTime()
                    if (isolate != null) {
                        scheduleIdleIsolateClose()
                    }
                }
            }
        }
    }

    private fun startAcceptLoop(ss: ServerSocket) {
        scope.launch {
            while (!ss.isClosed) {
                try {
                    val client = ss.accept()
                    if (!clientSemaphore.tryAcquire(250, TimeUnit.MILLISECONDS)) {
                        scope.launch {
                            runCatching {
                                client.use { sock ->
                                    sock.soTimeout = 1_000
                                    writeHttpResponse(
                                        sock,
                                        503,
                                        """{"status":"error","error":"too many concurrent requests"}"""
                                    )
                                }
                            }
                        }
                        continue
                    }
                    scope.launch {
                        try {
                            handleClient(client)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (_: Throwable) {
                            // connection closed / timed out
                        } finally {
                            clientSemaphore.release()
                        }
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    if (ss.isClosed) break
                }
            }
        }
    }

    private suspend fun handleClient(socket: Socket) {
        socket.use { sock ->
            sock.soTimeout = HEADER_READ_TIMEOUT_MS
            val headerDeadlineNs = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(HEADER_READ_TIMEOUT_MS.toLong())
            val input = BufferedInputStream(sock.getInputStream())
            val headerBuf = ByteArrayOutputStream()
            var state = 0
            while (true) {
                if (System.nanoTime() > headerDeadlineNs) {
                    writeHttpResponse(sock, 408, """{"status":"error","error":"header timeout"}""")
                    return
                }
                val b = input.read()
                if (b < 0) return
                headerBuf.write(b)
                state = when {
                    state == 0 && b == '\r'.code -> 1
                    state == 1 && b == '\n'.code -> 2
                    state == 2 && b == '\r'.code -> 3
                    state == 3 && b == '\n'.code -> break
                    b == '\r'.code -> 1
                    else -> 0
                }
                if (headerBuf.size() > 32 * 1024) return
            }

            sock.soTimeout = BODY_READ_TIMEOUT_MS

            val headerLines = headerBuf.toString(Charsets.UTF_8.name()).split("\r\n")
            val requestLine = headerLines.firstOrNull() ?: return
            val parts = requestLine.split(" ")
            val method = parts.getOrNull(0) ?: ""
            val path = parts.getOrNull(1) ?: ""

            var contentLength = 0
            var reqToken = ""
            var reqHost = ""
            for (line in headerLines.drop(1)) {
                val colon = line.indexOf(':')
                if (colon <= 0) continue
                val name = line.substring(0, colon).trim().lowercase()
                val value = line.substring(colon + 1).trim()
                when (name) {
                    "content-length" -> contentLength = value.toIntOrNull() ?: 0
                    "x-downplay-token" -> reqToken = value
                    "host" -> reqHost = value
                }
            }

            val validHost = reqHost.equals("127.0.0.1:$port", ignoreCase = true) ||
                reqHost.equals("localhost:$port", ignoreCase = true)
            if (!validHost) {
                writeHttpResponse(sock, 403, """{"status":"error","error":"forbidden host"}""")
                return
            }
            val tokenMatches = reqToken.isNotEmpty() && MessageDigest.isEqual(
                reqToken.toByteArray(Charsets.UTF_8),
                token.toByteArray(Charsets.UTF_8)
            )
            if (!tokenMatches) {
                writeHttpResponse(sock, 403, """{"status":"error","error":"forbidden"}""")
                return
            }
            if (method != "POST" || path != "/solve") {
                writeHttpResponse(sock, 404, """{"status":"error","error":"not found"}""")
                return
            }
            if (contentLength <= 0 || contentLength > 20 * 1024 * 1024) {
                writeHttpResponse(sock, 400, """{"status":"error","error":"invalid content-length"}""")
                return
            }

            val body = ByteArray(contentLength)
            var read = 0
            while (read < contentLength) {
                val n = input.read(body, read, contentLength - read)
                if (n < 0) break
                read += n
            }
            if (read < contentLength) {
                writeHttpResponse(sock, 400, """{"status":"error","error":"truncated request body"}""")
                return
            }

            val (status, respBody) = handleSolve(body)
            writeHttpResponse(sock, status, respBody)
        }
    }

    private fun writeHttpResponse(sock: Socket, status: Int, body: String) {
        val bodyBytes = body.toByteArray(Charsets.UTF_8)
        val statusText = when (status) {
            200 -> "OK"
            400 -> "Bad Request"
            403 -> "Forbidden"
            404 -> "Not Found"
            408 -> "Request Timeout"
            503 -> "Service Unavailable"
            else -> "Internal Server Error"
        }
        val headers = "HTTP/1.1 $status $statusText\r\n" +
            "Content-Type: application/json; charset=utf-8\r\n" +
            "Content-Length: ${bodyBytes.size}\r\n" +
            "Connection: close\r\n\r\n"
        val out = sock.getOutputStream()
        out.write(headers.toByteArray(Charsets.US_ASCII))
        out.write(bodyBytes)
        out.flush()
    }

    private fun writePluginFiles(context: Context, port: Int, secret: String): File {
        val root = File(context.cacheDir, "ytdlp-plugins").apply { mkdirs() }
        val pkgDir = File(root, "downplay_v8")
        val extDir = File(pkgDir, "yt_dlp_plugins/extractor").apply { mkdirs() }

        val config = JSONObject()
            .put("port", port)
            .put("token", secret)
            .toString()
        val configFile = File(pkgDir, "v8_bridge.json")
        configFile.writeText(config, Charsets.UTF_8)
        configFile.setReadable(false, false)
        configFile.setReadable(true, true)
        configFile.setWritable(false, false)
        configFile.setWritable(true, true)
        File(extDir, "downplay_v8_jcp.py").writeText(PYTHON_PLUGIN_SOURCE, Charsets.UTF_8)
        return root
    }

    private val PYTHON_PLUGIN_SOURCE = """
from __future__ import annotations

import collections
import json
import urllib.request
from pathlib import Path

from yt_dlp.extractor.youtube.jsc._builtin.ejs import EJSBaseJCP
from yt_dlp.extractor.youtube.jsc.provider import (
    JsChallengeProvider,
    JsChallengeProviderRejectedRequest,
    JsChallengeProviderResponse,
    JsChallengeRequest,
    JsChallengeResponse,
    JsChallengeType,
    NChallengeOutput,
    SigChallengeOutput,
    register_preference,
    register_provider,
)
from yt_dlp.extractor.youtube.pot._provider import BuiltinIEContentProvider

_BRIDGE_CONFIG_PATH = Path(__file__).resolve().parent.parent.parent / 'v8_bridge.json'


def _load_bridge_config():
    try:
        data = json.loads(_BRIDGE_CONFIG_PATH.read_text(encoding='utf-8'))
        port = int(data.get('port') or 0)
        token = str(data.get('token') or '')
        if port > 0 and token:
            return port, token
    except Exception:
        pass
    return 0, ''


@register_provider
class DownPlayV8JCP(EJSBaseJCP, BuiltinIEContentProvider):
    PROVIDER_NAME = 'downplay_v8'
    JS_RUNTIME_NAME = 'downplay_v8'

    def is_available(self, /) -> bool:
        port, token = _load_bridge_config()
        return port > 0 and bool(token) and self._available

    def _post_solve(self, port: int, token: str, payload: dict) -> dict:
        body = json.dumps(payload).encode('utf-8')
        req = urllib.request.Request(
            f'http://127.0.0.1:{port}/solve',
            data=body,
            headers={
                'Content-Type': 'application/json',
                'X-DownPlay-Token': token,
            },
            method='POST',
        )
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=35) as resp:
            return json.loads(resp.read().decode('utf-8'))

    def _real_bulk_solve(self, /, requests: list[JsChallengeRequest]):
        port, token = _load_bridge_config()
        if port <= 0 or not token:
            raise JsChallengeProviderRejectedRequest('V8 bridge unavailable')

        grouped: dict[str, list[JsChallengeRequest]] = collections.defaultdict(list)
        for request in requests:
            grouped[request.input.player_url].append(request)

        for player_url, grouped_requests in grouped.items():
            json_requests = [
                {'type': r.type.value, 'challenges': r.input.challenges}
                for r in grouped_requests
            ]
            try:
                res = self._post_solve(port, token, {
                    'playerUrl': player_url,
                    'requests': json_requests,
                })
                for _ in range(2):
                    status = res.get('status')
                    if status not in ('need_init', 'need_player'):
                        break
                    payload = {
                        'playerUrl': player_url,
                        'requests': json_requests,
                    }
                    if status == 'need_init':
                        payload['libCode'] = self._lib_script.code
                        payload['coreCode'] = self._core_script.code
                    if status == 'need_player' or res.get('needPlayer', False):
                        video_id = next((r.video_id for r in grouped_requests), None)
                        payload['playerCode'] = self._get_player(video_id, player_url)
                    res = self._post_solve(port, token, payload)

                if res.get('status') != 'ok':
                    raise JsChallengeProviderRejectedRequest(
                        f"V8 bridge returned {res.get('status')}: {res.get('error', '')}"
                    )
                output = res['result']
            except JsChallengeProviderRejectedRequest:
                raise
            except Exception as e:
                raise JsChallengeProviderRejectedRequest(f'V8 bridge error: {e}')

            for request, response_data in zip(grouped_requests, output['responses'], strict=True):
                if response_data.get('type') == 'error':
                    yield JsChallengeProviderResponse(request, None, response_data.get('error'))
                else:
                    yield JsChallengeProviderResponse(
                        request,
                        JsChallengeResponse(
                            request.type,
                            NChallengeOutput(response_data['data'])
                            if request.type is JsChallengeType.N
                            else SigChallengeOutput(response_data['data']),
                        ),
                    )


@register_preference(DownPlayV8JCP)
def _downplay_v8_preference(provider: JsChallengeProvider, requests: list[JsChallengeRequest]) -> int:
    return 1000
""".trimIndent()
}
