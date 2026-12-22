package com.downplay.plugin

/**
 * Extracts the first HTTP/HTTPS URL from Android `ACTION_SEND` shared text.
 */
object SharedUrlExtractor {
    private val URL_REGEX = Regex("""https?://[^\s<>"'\])\}]+""", RegexOption.IGNORE_CASE)

    fun extractFirstUrl(text: String?): String? {
        if (text.isNullOrBlank()) return null
        val match = URL_REGEX.find(text) ?: return null
        var candidate = match.value.trimEnd('.', ',', ';', '!', '?')
        while (candidate.endsWith(")") && candidate.count { it == '(' } < candidate.count { it == ')' }) {
            candidate = candidate.dropLast(1)
        }
        return candidate.takeIf { it.startsWith("http://", true) || it.startsWith("https://", true) }
    }
}
