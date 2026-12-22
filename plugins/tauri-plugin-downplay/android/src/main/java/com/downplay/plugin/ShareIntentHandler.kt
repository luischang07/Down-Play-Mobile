package com.downplay.plugin

import android.content.Intent
import java.util.concurrent.atomic.AtomicReference

/**
 * Captures `ACTION_SEND` shared links for both cold-start and warm-start (`onNewIntent`).
 */
object ShareIntentHandler {
    private val pendingUrl = AtomicReference<String?>(null)

    @Volatile
    private var listener: ((String) -> Unit)? = null

    fun setListener(cb: ((String) -> Unit)?) {
        listener = cb
    }

    fun handleIntent(intent: Intent?) {
        if (intent == null) return
        if (intent.action != Intent.ACTION_SEND) return
        if (intent.type?.startsWith("text/") != true) return
        val rawText = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return
        val boundedText = if (rawText.length > SharedUrlExtractor.MAX_INPUT_CHARS) {
            rawText.substring(0, SharedUrlExtractor.MAX_INPUT_CHARS)
        } else {
            rawText
        }
        val url = SharedUrlExtractor.extractFirstUrl(boundedText) ?: return
        val activeListener = listener
        if (activeListener != null) {
            activeListener.invoke(url)
        } else {
            pendingUrl.set(url)
        }
    }

    fun consumeInitialUrl(): String? {
        return pendingUrl.getAndSet(null)
    }
}
