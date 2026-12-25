package com.downplay.mobile

import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.enableEdgeToEdge
import com.downplay.plugin.DownloadService
import com.downplay.plugin.DownPlayPlugin
import com.downplay.plugin.PlaybackService
import com.downplay.plugin.ShareIntentHandler
import java.lang.ref.WeakReference

class MainActivity : TauriActivity() {
  private var hostWebViewRef: WeakReference<WebView>? = null
  private var backgroundMediaWrapper: BackgroundMediaFrameLayout? = null

  @Volatile
  private var isActivityPaused: Boolean = false

  private fun shouldKeepWebViewActive(): Boolean {
    if (isFinishing || isDestroyed) return false
    return PlaybackService.isActivelyPlaying || DownloadService.isDownloading || isInPictureInPictureMode
  }

  private class BackgroundMediaFrameLayout(
    context: Context,
    private val shouldKeepActive: () -> Boolean
  ) : FrameLayout(context) {
    private var suppressedVisibility: Int? = null
    private var flushedNonVisible: Boolean = false

    override fun dispatchWindowVisibilityChanged(visibility: Int) {
      if (visibility != View.VISIBLE && shouldKeepActive()) {
        suppressedVisibility = visibility
        return
      }
      suppressedVisibility = null
      flushedNonVisible = visibility != View.VISIBLE
      super.dispatchWindowVisibilityChanged(visibility)
    }

    fun flushSuppressedVisibilityIfNeeded() {
      val pending = suppressedVisibility ?: return
      if (!shouldKeepActive()) {
        suppressedVisibility = null
        flushedNonVisible = pending != View.VISIBLE
        super.dispatchWindowVisibilityChanged(pending)
      }
    }

    fun restoreVisibilityForBackgroundPlayback() {
      if (flushedNonVisible && shouldKeepActive()) {
        flushedNonVisible = false
        suppressedVisibility = View.GONE
        super.dispatchWindowVisibilityChanged(View.VISIBLE)
      }
    }
  }

  private fun wrapWebViewForBackgroundMedia(webView: WebView) {
    if (webView.parent is BackgroundMediaFrameLayout) {
      backgroundMediaWrapper = webView.parent as BackgroundMediaFrameLayout
      return
    }
    val parent = webView.parent as? ViewGroup ?: return
    val index = parent.indexOfChild(webView)
    val lp = webView.layoutParams ?: ViewGroup.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT,
      ViewGroup.LayoutParams.MATCH_PARENT
    )
    parent.removeViewAt(index)
    val wrapper = BackgroundMediaFrameLayout(this) { shouldKeepWebViewActive() }
    wrapper.addView(
      webView,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    )
    parent.addView(wrapper, index, lp)
    backgroundMediaWrapper = wrapper
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    hostWebViewRef = WeakReference(webView)
    if (webView.parent != null) {
      wrapWebViewForBackgroundMedia(webView)
    } else {
      webView.post { wrapWebViewForBackgroundMedia(webView) }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    window.attributes = window.attributes.apply {
      rotationAnimation = WindowManager.LayoutParams.ROTATION_ANIMATION_ROTATE
    }
    PlaybackService.playbackActiveListener = { active ->
      val applyState = {
        if (active) {
          backgroundMediaWrapper?.restoreVisibilityForBackgroundPlayback()
          DownPlayPlugin.keepWebViewAliveInBackground()
        } else if (isActivityPaused && !shouldKeepWebViewActive()) {
          backgroundMediaWrapper?.flushSuppressedVisibilityIfNeeded()
          hostWebViewRef?.get()?.let { wv ->
            runCatching { wv.onPause() }
          }
        }
      }
      if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
        applyState()
      } else {
        runOnUiThread(applyState)
      }
    }
    ShareIntentHandler.handleIntent(intent)
  }

  override fun onDestroy() {
    PlaybackService.playbackActiveListener = null
    backgroundMediaWrapper = null
    hostWebViewRef = null
    super.onDestroy()
  }

  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    if (
      Build.VERSION.SDK_INT < Build.VERSION_CODES.S &&
      DownPlayPlugin.autoPipOnLeave &&
      PlaybackService.isActivelyPlaying
    ) {
      DownPlayPlugin.enterSystemPipFromHost()
    }
  }

  override fun onPictureInPictureModeChanged(
    isInPictureInPictureMode: Boolean,
    newConfig: Configuration
  ) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    if (isInPictureInPictureMode && PlaybackService.isActivelyPlaying) {
      DownPlayPlugin.keepWebViewAliveInBackground()
    }
    DownPlayPlugin.notifyPipModeChanged(isInPictureInPictureMode)
  }

  override fun onResume() {
    isActivityPaused = false
    super.onResume()
  }

  override fun onPause() {
    isActivityPaused = true
    if (shouldKeepWebViewActive()) {
      // Prevent WryActivity.onPause() from calling mWebView.onPause(), which triggers
      // Chromium's AwContents.onPause() -> WebMediaPlayerImpl::OnFrameHidden() and causes
      // a brief audio cut on <video> elements when leaving the app.
      val skippedWebViewPause = runCatching {
        val field = WryActivity::class.java.getDeclaredField("mWebView")
        field.isAccessible = true
        val saved = field.get(this)
        field.set(this, null)
        try {
          super.onPause()
        } finally {
          field.set(this, saved)
        }
        true
      }.getOrDefault(false)

      if (!skippedWebViewPause) {
        super.onPause()
        DownPlayPlugin.keepWebViewAliveInBackground()
      }
      return
    }
    super.onPause()
  }

  override fun onStop() {
    super.onStop()
    if (shouldKeepWebViewActive()) {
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
