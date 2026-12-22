package com.downplay.plugin

import android.content.Intent

/**
 * Captures `ACTION_SEND` shared links for both cold-start and warm-start (`onNewIntent`).
 */
object ShareIntentHandler {
    @Volatile
    private var pendingUrl: String? = null

    @Volatile
    private var listener: ((String) -> Unit)? = null

    fun setListener(cb: ((String) -> Unit)?) {
        listener = cb
    }

    fun handleIntent(intent: Intent?) {
        if (intent == null) return
        if (intent.action != Intent.ACTION_SEND) return
        if (intent.type?.startsWith("text/") != true) return
        val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return
        val url = SharedUrlExtractor.extractFirstUrl(text) ?: return
        val activeListener = listener
        if (activeListener != null) {
            activeListener.invoke(url)
        } else {
            pendingUrl = url
        }
    }

    fun consumeInitialUrl(): String? {
        val url = pendingUrl
        pendingUrl = null
        return url
    }
}
