@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.downplay.plugin

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import androidx.core.content.ContextCompat
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.MediaStyleNotificationHelper
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Background Media3 [MediaSessionService] synced with the WebView media player.
 * Provides lock-screen/notification controls, audio focus, and headphone-unplug pause.
 */
class PlaybackService : MediaSessionService() {
    companion object {
        const val ACTION_UPDATE_STATE = "com.downplay.plugin.ACTION_UPDATE_STATE"
        const val ACTION_STOP_SERVICE = "com.downplay.plugin.ACTION_STOP_SERVICE"
        const val ACTION_MEDIA_CMD = "com.downplay.plugin.ACTION_MEDIA_CMD"
        const val ACTION_NOTIFICATION_DISMISSED = "com.downplay.plugin.ACTION_NOTIFICATION_DISMISSED"
        const val EXTRA_CMD = "cmd"
        const val CHANNEL_ID = "downplay_playback"
        const val NOTIFICATION_ID = 7001
        private const val MAX_ARTWORK_BYTES = 5 * 1024 * 1024
        private const val MAX_ARTWORK_DIM = 512

        const val EXTRA_TITLE = "title"
        const val EXTRA_ARTIST = "artist"
        const val EXTRA_ARTWORK_URL = "artworkUrl"
        const val EXTRA_DURATION_MS = "durationMs"
        const val EXTRA_POSITION_MS = "positionMs"
        const val EXTRA_IS_PLAYING = "isPlaying"
        const val EXTRA_HAS_PREVIOUS = "hasPrevious"
        const val EXTRA_HAS_NEXT = "hasNext"

        internal const val EXTRA_INTERNAL_TOKEN = "com.downplay.EXTRA_INTERNAL_TOKEN"

        internal val INTERNAL_TOKEN: String = ByteArray(32)
            .also { SecureRandom().nextBytes(it) }
            .joinToString("") { "%02x".format(it) }

        internal fun isAuthorizedInternalIntent(intent: Intent?): Boolean {
            val provided = intent?.getStringExtra(EXTRA_INTERNAL_TOKEN) ?: return false
            return MessageDigest.isEqual(
                provided.toByteArray(Charsets.UTF_8),
                INTERNAL_TOKEN.toByteArray(Charsets.UTF_8)
            )
        }

        @Volatile
        var actionCallback: ((String, Long?) -> Unit)? = null

        @Volatile
        var isActivelyPlaying: Boolean = false

        @Volatile
        var isForegroundRunning: Boolean = false

        @Volatile
        var playbackActiveListener: ((Boolean) -> Unit)? = null
    }

    private var mediaSession: MediaSession? = null
    private lateinit var forwardingPlayer: RemoteWebViewPlayer
    private lateinit var audioManager: AudioManager
    private var focusRequest: AudioFocusRequest? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var artworkJob: Job? = null
    @Volatile
    private var cachedArtworkKey: String? = null
    @Volatile
    private var cachedArtworkBitmap: Bitmap? = null
    @Volatile
    private var cachedArtworkBytes: ByteArray? = null

    private var lastTitle: String = "Down-Play"
    private var lastArtist: String = ""
    private var lastIsPlaying: Boolean = false
    private var lastHasPrev: Boolean = false
    private var lastHasNext: Boolean = false

    private var notificationPosted: Boolean = false
    private var lastNotifTitle: String? = null
    private var lastNotifArtist: String? = null
    private var lastNotifIsPlaying: Boolean? = null
    private var lastNotifHasPrev: Boolean? = null
    private var lastNotifHasNext: Boolean? = null
    private var lastNotifArtworkKey: String? = null
    private val mainHandler by lazy { android.os.Handler(Looper.getMainLooper()) }
    private val repostNotificationRunnable = Runnable {
        if (lastIsPlaying || isActivelyPlaying) {
            runCatching { startForegroundWithNotification() }
        }
    }
    private val retryPlayRunnable = Runnable {
        if (isActivelyPlaying && !lastIsPlaying) {
            actionCallback?.invoke("play", null)
        }
    }

    private fun wakeAndDispatchCommand(cmd: String, posMs: Long? = null) {
        mainHandler.removeCallbacks(retryPlayRunnable)
        val wakesPlayback = cmd == "play" || cmd == "next" || cmd == "previous"
        if (wakesPlayback) {
            requestAudioFocus()
            acquireWakeLock()
            isActivelyPlaying = true
            playbackActiveListener?.invoke(true)
            mainHandler.post {
                actionCallback?.invoke(cmd, posMs)
            }
            if (cmd == "play") {
                mainHandler.postDelayed(retryPlayRunnable, 180L)
            }
            return
        }
        actionCallback?.invoke(cmd, posMs)
    }

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                actionCallback?.invoke("pause", null)
            }
        }
    }

    private val focusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        when (focusChange) {
            AudioManager.AUDIOFOCUS_LOSS,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                actionCallback?.invoke("pause", null)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        ensureNotificationChannel()
        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        forwardingPlayer = RemoteWebViewPlayer(Looper.getMainLooper()) { action, posMs ->
            wakeAndDispatchCommand(action, posMs)
        }

        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val pendingIntent = launchIntent?.let {
            PendingIntent.getActivity(
                this,
                0,
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        val builder = MediaSession.Builder(this, forwardingPlayer)
        if (pendingIntent != null) {
            builder.setSessionActivity(pendingIntent)
        }
        mediaSession = builder.build()

        ContextCompat.registerReceiver(
            this,
            noisyReceiver,
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_SERVICE,
            ACTION_NOTIFICATION_DISMISSED,
            ACTION_MEDIA_CMD,
            ACTION_UPDATE_STATE -> {
                if (!isAuthorizedInternalIntent(intent)) {
                    return START_NOT_STICKY
                }
            }
        }
        when (intent?.action) {
            ACTION_STOP_SERVICE -> {
                mainHandler.removeCallbacks(repostNotificationRunnable)
                mainHandler.removeCallbacks(retryPlayRunnable)
                artworkJob?.cancel()
                artworkJob = null
                cachedArtworkKey = null
                cachedArtworkBitmap = null
                cachedArtworkBytes = null
                notificationPosted = false
                isForegroundRunning = false
                isActivelyPlaying = false
                playbackActiveListener?.invoke(false)
                releaseWakeLock()
                abandonAudioFocus()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_NOTIFICATION_DISMISSED -> {
                if (lastIsPlaying || isActivelyPlaying) {
                    mainHandler.removeCallbacks(repostNotificationRunnable)
                    mainHandler.postDelayed(repostNotificationRunnable, 350L)
                }
                return START_STICKY
            }
            ACTION_MEDIA_CMD -> {
                val cmd = intent.getStringExtra(EXTRA_CMD)
                if (!cmd.isNullOrBlank()) {
                    wakeAndDispatchCommand(cmd, null)
                }
                return START_STICKY
            }
            ACTION_UPDATE_STATE -> {
                val title = intent.getStringExtra(EXTRA_TITLE) ?: "Down-Play"
                val artist = intent.getStringExtra(EXTRA_ARTIST) ?: ""
                val artworkUrl = intent.getStringExtra(EXTRA_ARTWORK_URL)
                val artworkKey = artworkUrl?.trim()?.takeIf { it.isNotEmpty() }
                val durationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L)
                val positionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L)
                val isPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false)
                val hasPrev = intent.getBooleanExtra(EXTRA_HAS_PREVIOUS, false)
                val hasNext = intent.getBooleanExtra(EXTRA_HAS_NEXT, false)

                val notifChanged = !notificationPosted ||
                    title != lastNotifTitle ||
                    artist != lastNotifArtist ||
                    isPlaying != lastNotifIsPlaying ||
                    hasPrev != lastNotifHasPrev ||
                    hasNext != lastNotifHasNext ||
                    artworkKey != lastNotifArtworkKey

                lastTitle = title
                lastArtist = artist
                val playingChanged = lastIsPlaying != isPlaying
                lastIsPlaying = isPlaying
                lastHasPrev = hasPrev
                lastHasNext = hasNext
                isActivelyPlaying = isPlaying
                if (playingChanged) {
                    playbackActiveListener?.invoke(isPlaying)
                }

                if (isPlaying) {
                    mainHandler.removeCallbacks(retryPlayRunnable)
                    requestAudioFocus()
                    acquireWakeLock()
                } else {
                    releaseWakeLock()
                }
                maybeLoadArtwork(artworkUrl)
                forwardingPlayer.applySnapshot(
                    title = title,
                    artist = artist,
                    artworkUri = artworkKey
                        ?.takeIf { !isLocalMediaUrl(it) && it.startsWith("https://", ignoreCase = true) }
                        ?.let { Uri.parse(it) },
                    artworkData = if (artworkKey != null && artworkKey == cachedArtworkKey) cachedArtworkBytes else null,
                    durationMs = durationMs,
                    positionMs = positionMs,
                    isPlaying = isPlaying,
                    hasPrevious = hasPrev,
                    hasNext = hasNext
                )
                if (notifChanged) {
                    startForegroundWithNotification()
                }
            }
        }
        return super.onStartCommand(intent, flags, startId)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(repostNotificationRunnable)
        mainHandler.removeCallbacks(retryPlayRunnable)
        artworkJob?.cancel()
        artworkJob = null
        cachedArtworkKey = null
        cachedArtworkBitmap = null
        cachedArtworkBytes = null
        notificationPosted = false
        isForegroundRunning = false
        isActivelyPlaying = false
        releaseWakeLock()
        serviceScope.cancel()
        runCatching { unregisterReceiver(noisyReceiver) }
        abandonAudioFocus()
        mediaSession?.run {
            player.release()
            release()
            mediaSession = null
        }
        super.onDestroy()
    }

    private fun isLocalMediaUrl(url: String): Boolean {
        return url.startsWith("http://local-media.localhost/file/", ignoreCase = true) ||
            url.startsWith("https://local-media.localhost/file/", ignoreCase = true) ||
            url.startsWith("local-media://file/", ignoreCase = true) ||
            url.startsWith("file://", ignoreCase = true) ||
            url.startsWith("/")
    }

    private fun resolveLocalArtworkPath(url: String): String? {
        val noQuery = url.substringBefore('?')
        return when {
            noQuery.startsWith("http://local-media.localhost/file/", ignoreCase = true) ->
                Uri.decode(noQuery.removePrefix("http://local-media.localhost/file/"))
            noQuery.startsWith("https://local-media.localhost/file/", ignoreCase = true) ->
                Uri.decode(noQuery.removePrefix("https://local-media.localhost/file/"))
            noQuery.startsWith("local-media://file/", ignoreCase = true) ->
                Uri.decode(noQuery.removePrefix("local-media://file/"))
            noQuery.startsWith("file://", ignoreCase = true) ->
                Uri.decode(noQuery.removePrefix("file://"))
            noQuery.startsWith("/") -> noQuery
            else -> null
        }
    }

    private fun computeInSampleSize(width: Int, height: Int, maxDim: Int): Int {
        var sample = 1
        while (width / sample > maxDim || height / sample > maxDim) {
            sample *= 2
        }
        return sample
    }

    private fun decodeScaledBitmap(file: File, maxDim: Int = MAX_ARTWORK_DIM): Bitmap? {
        if (!file.isFile) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val opts = BitmapFactory.Options().apply {
            inSampleSize = computeInSampleSize(bounds.outWidth, bounds.outHeight, maxDim)
        }
        return BitmapFactory.decodeFile(file.absolutePath, opts)
    }

    private fun decodeScaledBitmap(bytes: ByteArray, maxDim: Int = MAX_ARTWORK_DIM): Bitmap? {
        if (bytes.isEmpty()) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val opts = BitmapFactory.Options().apply {
            inSampleSize = computeInSampleSize(bounds.outWidth, bounds.outHeight, maxDim)
        }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
    }

    private fun downloadAndDecodeArtwork(urlStr: String, maxDim: Int = MAX_ARTWORK_DIM): Bitmap? {
        val conn = (URL(urlStr).openConnection() as? HttpURLConnection) ?: return null
        return try {
            conn.connectTimeout = 8_000
            conn.readTimeout = 10_000
            conn.instanceFollowRedirects = true
            val status = conn.responseCode
            if (status !in 200..299) return null
            if (!conn.url.protocol.equals("https", ignoreCase = true)) return null
            val contentLength = conn.contentLengthLong
            if (contentLength > MAX_ARTWORK_BYTES) return null

            val rawBytes = conn.inputStream.use { input ->
                val initialCapacity = if (contentLength in 1..MAX_ARTWORK_BYTES) {
                    contentLength.toInt()
                } else {
                    32 * 1024
                }
                val out = ByteArrayOutputStream(initialCapacity)
                val buf = ByteArray(16 * 1024)
                var total = 0
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > MAX_ARTWORK_BYTES) return null
                    out.write(buf, 0, n)
                }
                out.toByteArray()
            }
            decodeScaledBitmap(rawBytes, maxDim)
        } finally {
            conn.disconnect()
        }
    }

    private fun isAllowedLocalArtworkFile(file: File): Boolean {
        val canonical = runCatching { file.canonicalFile }.getOrNull() ?: return false
        if (!canonical.isFile) return false
        val ytdlpPluginsDir = runCatching { File(cacheDir, "ytdlp-plugins").canonicalFile }.getOrNull()
        if (ytdlpPluginsDir != null && MediaStoreBridge.isWithinDirectory(canonical, ytdlpPluginsDir)) {
            return false
        }
        val allowedRoots = listOfNotNull(
            File(filesDir, "thumbs"),
            File(filesDir, "$packageName/thumbs"),
            File(cacheDir, "thumbs"),
            cacheDir,
            getExternalFilesDir(null),
            MediaStoreBridge.privateMediaDir(this),
            MediaStoreBridge.publicMusicDir(),
            MediaStoreBridge.publicMoviesDir()
        )
        if (allowedRoots.any { root ->
                runCatching { MediaStoreBridge.isWithinDirectory(canonical, root) }.getOrDefault(false)
            }) {
            return true
        }
        // Fallback: allow any image file inside app-private filesDir except cookies/databases
        val inFilesDir = runCatching { MediaStoreBridge.isWithinDirectory(canonical, filesDir) }.getOrDefault(false)
        if (!inFilesDir) return false
        val rel = canonical.path.removePrefix(filesDir.canonicalPath)
        return !rel.startsWith("/cookies") && !rel.startsWith("/databases")
    }

    private fun maybeLoadArtwork(url: String?) {
        val clean = url?.trim()?.takeIf { it.isNotEmpty() }
        if (clean == cachedArtworkKey) return
        artworkJob?.cancel()
        artworkJob = null
        cachedArtworkKey = clean
        cachedArtworkBitmap = null
        cachedArtworkBytes = null
        if (clean == null) return

        artworkJob = serviceScope.launch {
            val bmp = try {
                val localPath = resolveLocalArtworkPath(clean)
                if (localPath != null) {
                    val localFile = File(localPath)
                    if (isAllowedLocalArtworkFile(localFile)) {
                        decodeScaledBitmap(localFile.canonicalFile)
                    } else {
                        null
                    }
                } else if (clean.startsWith("https://", ignoreCase = true)) {
                    downloadAndDecodeArtwork(clean)
                } else {
                    null
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                null
            }
            if (bmp != null && cachedArtworkKey == clean) {
                val bytes = runCatching {
                    ByteArrayOutputStream().use { out ->
                        bmp.compress(Bitmap.CompressFormat.JPEG, 88, out)
                        out.toByteArray()
                    }
                }.getOrNull()
                if (cachedArtworkKey == clean) {
                    cachedArtworkBitmap = bmp
                    cachedArtworkBytes = bytes
                    mainHandler.post {
                        if (cachedArtworkKey == clean) {
                            runCatching {
                                forwardingPlayer.updateArtwork(bytes)
                                startForegroundWithNotification()
                            }
                        }
                    }
                }
            }
        }
    }

    private fun mediaActionIntent(cmd: String, reqCode: Int): PendingIntent {
        val intent = Intent(this, PlaybackService::class.java).apply {
            action = ACTION_MEDIA_CMD
            putExtra(EXTRA_INTERNAL_TOKEN, INTERNAL_TOKEN)
            putExtra(EXTRA_CMD, cmd)
        }
        return PendingIntent.getService(
            this,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun startForegroundWithNotification() {
        ensureNotificationChannel()
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val contentIntent = launchIntent?.let {
            PendingIntent.getActivity(
                this,
                0,
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        val dismissIntent = PendingIntent.getService(
            this,
            104,
            Intent(this, PlaybackService::class.java).apply {
                action = ACTION_NOTIFICATION_DISMISSED
                putExtra(EXTRA_INTERNAL_TOKEN, INTERNAL_TOKEN)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(applicationInfo.icon)
            .setContentTitle(lastTitle)
            .setContentText(lastArtist.ifBlank { if (lastIsPlaying) "Playing" else "Paused" })
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(lastIsPlaying)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(contentIntent)
            .setDeleteIntent(dismissIntent)

        cachedArtworkBitmap?.let { builder.setLargeIcon(it) }

        val compactIndices = ArrayList<Int>()
        var actionIdx = 0
        if (lastHasPrev) {
            builder.addAction(
                android.R.drawable.ic_media_previous,
                "Previous",
                mediaActionIntent("previous", 101)
            )
            compactIndices.add(actionIdx++)
        }
        builder.addAction(
            if (lastIsPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
            if (lastIsPlaying) "Pause" else "Play",
            mediaActionIntent(if (lastIsPlaying) "pause" else "play", 102)
        )
        compactIndices.add(actionIdx++)
        if (lastHasNext) {
            builder.addAction(
                android.R.drawable.ic_media_next,
                "Next",
                mediaActionIntent("next", 103)
            )
            compactIndices.add(actionIdx)
        }

        mediaSession?.let { session ->
            val style = MediaStyleNotificationHelper.MediaStyle(session)
            when (compactIndices.size) {
                1 -> style.setShowActionsInCompactView(compactIndices[0])
                2 -> style.setShowActionsInCompactView(compactIndices[0], compactIndices[1])
                else -> style.setShowActionsInCompactView(compactIndices[0], compactIndices[1], compactIndices[2])
            }
            builder.setStyle(style)
        }

        val notif = builder.build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIFICATION_ID, notif)
        }
        lastNotifTitle = lastTitle
        lastNotifArtist = lastArtist
        lastNotifIsPlaying = lastIsPlaying
        lastNotifHasPrev = lastHasPrev
        lastNotifHasNext = lastHasNext
        lastNotifArtworkKey = cachedArtworkKey
        notificationPosted = true
        isForegroundRunning = true
    }

    private fun ensureNotificationChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Media Playback",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
                setShowBadge(false)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun acquireWakeLock() {
        if (wakeLock == null) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "downplay:playback").apply {
                setReferenceCounted(false)
            }
        }
        wakeLock?.let { if (!it.isHeld) runCatching { it.acquire(4 * 60 * 60 * 1000L) } }
    }

    private fun releaseWakeLock() {
        wakeLock?.let { if (it.isHeld) runCatching { it.release() } }
    }

    private fun requestAudioFocus() {
        if (focusRequest == null) {
            focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setOnAudioFocusChangeListener(focusListener)
                .build()
        }
        focusRequest?.let { audioManager.requestAudioFocus(it) }
    }

    private fun abandonAudioFocus() {
        focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
    }

    private class RemoteWebViewPlayer(
        looper: Looper,
        private val onCommand: (String, Long?) -> Unit
    ) : SimpleBasePlayer(looper) {

        private var title: String = "Down-Play"
        private var artist: String = ""
        private var artworkUri: Uri? = null
        private var artworkData: ByteArray? = null
        private var artworkRevision: Long = 0L
        private var durationMs: Long = 0L
        private var positionMs: Long = 0L
        private var snapshotElapsedMs: Long = SystemClock.elapsedRealtime()
        private var playing: Boolean = false
        private var hasPrev: Boolean = false
        private var hasNext: Boolean = false

        private fun computeCurrentPositionMs(): Long {
            val base = positionMs.coerceAtLeast(0L)
            if (!playing) return base
            val elapsed = (SystemClock.elapsedRealtime() - snapshotElapsedMs).coerceAtLeast(0L)
            val raw = base + elapsed
            return if (durationMs > 0L) raw.coerceAtMost(durationMs) else raw
        }

        fun updateArtwork(bytes: ByteArray?) {
            this.artworkData = bytes
            this.artworkRevision += 1L
            invalidateState()
        }

        fun applySnapshot(
            title: String,
            artist: String,
            artworkUri: Uri?,
            artworkData: ByteArray?,
            durationMs: Long,
            positionMs: Long,
            isPlaying: Boolean,
            hasPrevious: Boolean,
            hasNext: Boolean
        ) {
            this.title = title
            this.artist = artist
            this.artworkUri = artworkUri
            if (artworkData != null) {
                this.artworkData = artworkData
            } else if (artworkUri == null) {
                this.artworkData = null
            }
            this.durationMs = durationMs.coerceAtLeast(0L)
            this.positionMs = positionMs.coerceAtLeast(0L)
            this.snapshotElapsedMs = SystemClock.elapsedRealtime()
            this.playing = isPlaying
            this.hasPrev = hasPrevious
            this.hasNext = hasNext
            invalidateState()
        }

        override fun getState(): State {
            val commands = Player.Commands.Builder()
                .addAll(
                    Player.COMMAND_PLAY_PAUSE,
                    Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
                    Player.COMMAND_GET_CURRENT_MEDIA_ITEM,
                    Player.COMMAND_GET_METADATA
                )
                .apply {
                    if (hasPrev) add(Player.COMMAND_SEEK_TO_PREVIOUS)
                    if (hasNext) add(Player.COMMAND_SEEK_TO_NEXT)
                }
                .build()

            val metadata = MediaMetadata.Builder()
                .setTitle(title)
                .setArtist(artist)
                .setArtworkUri(artworkUri)
                .apply {
                    artworkData?.let { setArtworkData(it, MediaMetadata.PICTURE_TYPE_FRONT_COVER) }
                }
                .build()

            val itemUid = "downplay-$title-$artist-$artworkRevision"
            val mediaItemData = MediaItemData.Builder(itemUid)
                .setMediaItem(MediaItem.Builder().setMediaId(itemUid).setMediaMetadata(metadata).build())
                .setMediaMetadata(metadata)
                .setDurationUs(if (durationMs > 0) durationMs * 1000L else androidx.media3.common.C.TIME_UNSET)
                .build()

            val livePosMs = computeCurrentPositionMs()
            val posSupplier = if (playing) {
                PositionSupplier.getExtrapolating(livePosMs, 1f)
            } else {
                PositionSupplier.getConstant(livePosMs)
            }

            return State.Builder()
                .setAvailableCommands(commands)
                .setPlayWhenReady(playing, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
                .setPlaybackState(Player.STATE_READY)
                .setPlaylist(listOf(mediaItemData))
                .setPlaylistMetadata(metadata)
                .setCurrentMediaItemIndex(0)
                .setContentPositionMs(posSupplier)
                .build()
        }

        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
            positionMs = computeCurrentPositionMs()
            snapshotElapsedMs = SystemClock.elapsedRealtime()
            playing = playWhenReady
            if (playWhenReady) {
                isActivelyPlaying = true
                playbackActiveListener?.invoke(true)
            }
            onCommand(if (playWhenReady) "play" else "pause", null)
            invalidateState()
            return Futures.immediateVoidFuture()
        }

        override fun handleSeek(
            mediaItemIndex: Int,
            positionMs: Long,
            seekCommand: Int
        ): ListenableFuture<*> {
            when (seekCommand) {
                Player.COMMAND_SEEK_TO_PREVIOUS,
                Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> onCommand("previous", null)
                Player.COMMAND_SEEK_TO_NEXT,
                Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> onCommand("next", null)
                else -> {
                    this.positionMs = positionMs.coerceAtLeast(0L)
                    this.snapshotElapsedMs = SystemClock.elapsedRealtime()
                    onCommand("seekTo", this.positionMs)
                    invalidateState()
                }
            }
            return Futures.immediateVoidFuture()
        }
    }
}
