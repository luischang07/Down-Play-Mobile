package com.downplay.plugin

/**
 * Extracts the first HTTP/HTTPS URL from Android `ACTION_SEND` shared text.
 */
object SharedUrlExtractor {
    const val MAX_INPUT_CHARS = 8192
    const val MAX_URL_CHARS = 2048

    private val URL_REGEX = Regex("""https?://[^\s<>"'\])\}]+""", RegexOption.IGNORE_CASE)

    fun extractFirstUrl(text: String?): String? {
        if (text.isNullOrBlank()) return null
        val bounded = if (text.length > MAX_INPUT_CHARS) {
            text.substring(0, MAX_INPUT_CHARS)
        } else {
            text
        }
        val match = URL_REGEX.find(bounded) ?: return null
        var candidate = match.value.trimEnd('.', ',', ';', '!', '?')
        while (candidate.endsWith(")") && candidate.count { it == '(' } < candidate.count { it == ')' }) {
            candidate = candidate.dropLast(1)
        }
        if (candidate.length > MAX_URL_CHARS) return null
        return candidate.takeIf { it.startsWith("http://", true) || it.startsWith("https://", true) }
    }
}
