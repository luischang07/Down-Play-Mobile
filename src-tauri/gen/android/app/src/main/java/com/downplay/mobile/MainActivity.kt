package com.downplay.mobile

import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.enableEdgeToEdge
import com.downplay.plugin.DownloadService
import com.downplay.plugin.DownPlayPlugin
import com.downplay.plugin.PlaybackService
import com.downplay.plugin.ShareIntentHandler

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      window.attributes = window.attributes.apply {
        rotationAnimation = WindowManager.LayoutParams.ROTATION_ANIMATION_ROTATE
      }
    }
    ShareIntentHandler.handleIntent(intent)
  }

  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    if (DownPlayPlugin.autoPipOnLeave && PlaybackService.isActivelyPlaying) {
      DownPlayPlugin.enterSystemPipFromHost()
    }
  }

  override fun onPictureInPictureModeChanged(
    isInPictureInPictureMode: Boolean,
    newConfig: Configuration
  ) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    DownPlayPlugin.notifyPipModeChanged(isInPictureInPictureMode)
  }

  override fun onPause() {
    super.onPause()
    val inPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode
    if (PlaybackService.isActivelyPlaying || DownloadService.isDownloading || inPip) {
      DownPlayPlugin.keepWebViewAliveInBackground()
    }
  }

  override fun onStop() {
    super.onStop()
    val inPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode
    if (PlaybackService.isActivelyPlaying || DownloadService.isDownloading || inPip) {
      DownPlayPlugin.keepWebViewAliveInBackground()
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    ShareIntentHandler.handleIntent(intent)
  }

  @Deprecated("Deprecated in Java")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    DownPlayPlugin.handleActivityResult(requestCode, resultCode, data)
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    DownPlayPlugin.handleRequestPermissionsResult(requestCode)
  }
}
