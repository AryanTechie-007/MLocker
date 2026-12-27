package com.medialocker.app.core.domain

import com.medialocker.app.core.crypto.Base64Compat
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * Pure JVM-safe helpers for Standalone Android Mode local profiles and
 * salted PBKDF2-HMAC-SHA256 App Lock PIN hashing. Zero plaintext PINs stored.
 */
object LocalProfileLogic {
    const val MODE_STANDALONE = "standalone"
    const val MODE_COMPANION = "companion"
    private const val PBKDF2_ALGO = "PBKDF2WithHmacSHA256"
    private const val ITERATIONS = 120_000
    private const val KEY_BITS = 256
    private const val SALT_BYTES = 16
    private val PIN_REGEX = Regex("^\\d{4,8}$")
    private val USERNAME_CLEAN_REGEX = Regex("[^a-z0-9._-]")
    private val secureRandom = SecureRandom()

    fun sanitizeMode(mode: String?): String =
        if (mode == MODE_STANDALONE) MODE_STANDALONE else MODE_COMPANION

    fun sanitizeDisplayName(raw: String): String =
        raw.trim().replace(Regex("\\s+"), " ").take(48)

    fun sanitizeUsername(raw: String): String =
        raw.trim().lowercase().removePrefix("@").replace(USERNAME_CLEAN_REGEX, "").take(32)

    fun isValidPin(pin: String): Boolean = PIN_REGEX.matches(pin.trim())

    fun generateSaltBase64(): String {
        val salt = ByteArray(SALT_BYTES)
        secureRandom.nextBytes(salt)
        return Base64Compat.encode(salt)
    }

    fun hashPinBase64(pin: String, saltBase64: String): String {
        val salt = Base64Compat.decode(saltBase64)
        val spec = PBEKeySpec(pin.trim().toCharArray(), salt, ITERATIONS, KEY_BITS)
        val factory = SecretKeyFactory.getInstance(PBKDF2_ALGO)
        return try {
            Base64Compat.encode(factory.generateSecret(spec).encoded)
        } finally {
            spec.clearPassword()
        }
    }

    fun verifyPin(pin: String, saltBase64: String?, expectedHashBase64: String?): Boolean {
        if (saltBase64.isNullOrBlank() || expectedHashBase64.isNullOrBlank()) return false
        if (!isValidPin(pin)) return false
        return runCatching {
            val actual = Base64Compat.decode(hashPinBase64(pin, saltBase64))
            val expected = Base64Compat.decode(expectedHashBase64)
            MessageDigest.isEqual(actual, expected)
        }.getOrDefault(false)
    }
}
