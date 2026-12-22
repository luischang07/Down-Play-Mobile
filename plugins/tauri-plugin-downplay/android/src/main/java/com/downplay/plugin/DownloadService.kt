package com.downplay.plugin

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat

/**
 * Foreground service keeping network sockets, WebView timers, and yt-dlp downloads alive
 * when the user switches away from the app or turns off the screen.
 */
class DownloadService : Service() {
    companion object {
        const val ACTION_UPDATE = "com.downplay.plugin.ACTION_DOWNLOAD_UPDATE"
        const val ACTION_STOP = "com.downplay.plugin.ACTION_DOWNLOAD_STOP"

        const val EXTRA_ACTIVE_COUNT = "activeCount"
        const val EXTRA_TITLE = "title"
        const val EXTRA_PROGRESS = "progress"
        const val EXTRA_SPEED = "speed"
        const val EXTRA_FINISHED_TITLE = "finishedTitle"

        const val CHANNEL_ID = "downplay_downloads"
        const val PROGRESS_NOTIF_ID = 7002
        const val DONE_NOTIF_ID = 7003

        @Volatile
        var isDownloading: Boolean = false
    }

    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_UPDATE -> {
                val activeCount = intent.getIntExtra(EXTRA_ACTIVE_COUNT, 1).coerceAtLeast(1)
                val title = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "Downloading..." }
                val progress = intent.getIntExtra(EXTRA_PROGRESS, 0).coerceIn(0, 100)
                val speed = intent.getStringExtra(EXTRA_SPEED).orEmpty()

                isDownloading = true
                acquireWakeLock()
                ensureChannel()

                val contentIntent = buildLaunchPendingIntent()
                val subText = buildString {
                    if (activeCount > 1) append("($activeCount) ")
                    append("$progress%")
                    if (speed.isNotBlank()) append(" • $speed")
                }

                val notif = NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.stat_sys_download)
                    .setContentTitle(title)
                    .setContentText(subText)
                    .setProgress(100, progress, progress == 0)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setSilent(true)
                    .setContentIntent(contentIntent)
                    .build()

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        PROGRESS_NOTIF_ID,
                        notif,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                    )
                } else {
                    startForeground(PROGRESS_NOTIF_ID, notif)
                }
                return START_STICKY
            }

            ACTION_STOP -> {
                isDownloading = false
                releaseWakeLock()
                val finishedTitle = intent.getStringExtra(EXTRA_FINISHED_TITLE)?.trim()
                stopForeground(STOP_FOREGROUND_REMOVE)
                if (!finishedTitle.isNullOrEmpty()) {
                    ensureChannel()
                    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    val doneNotif = NotificationCompat.Builder(this, CHANNEL_ID)
                        .setSmallIcon(android.R.drawable.stat_sys_download_done)
                        .setContentTitle(finishedTitle)
                        .setContentText("Download complete")
                        .setAutoCancel(true)
                        .setSilent(true)
                        .setContentIntent(buildLaunchPendingIntent())
                        .build()
                    runCatching { nm.notify(DONE_NOTIF_ID, doneNotif) }
                }
                stopSelf()
                return START_NOT_STICKY
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        isDownloading = false
        releaseWakeLock()
        super.onDestroy()
    }

    private fun buildLaunchPendingIntent(): PendingIntent? {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: return null
        return PendingIntent.getActivity(
            this,
            201,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "Downloads",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    private fun acquireWakeLock() {
        if (wakeLock == null) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "downplay:download").apply {
                setReferenceCounted(false)
            }
        }
        wakeLock?.let { if (!it.isHeld) runCatching { it.acquire(4 * 60 * 60 * 1000L) } }
    }

    private fun releaseWakeLock() {
        wakeLock?.let { if (it.isHeld) runCatching { it.release() } }
    }
}
