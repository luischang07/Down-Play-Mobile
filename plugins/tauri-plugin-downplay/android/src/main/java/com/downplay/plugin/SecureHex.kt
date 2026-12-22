package com.downplay.plugin

import java.security.SecureRandom

private val secureRandom = SecureRandom()

internal fun secureRandomHex(byteCount: Int): String {
    val bytes = ByteArray(byteCount)
    secureRandom.nextBytes(bytes)
    return bytes.joinToString("") { "%02x".format(it) }
}
