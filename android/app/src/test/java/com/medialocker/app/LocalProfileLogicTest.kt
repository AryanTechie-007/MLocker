package com.medialocker.app

import com.medialocker.app.core.domain.LocalProfileLogic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalProfileLogicTest {
    @Test
    fun sanitizesModeNamesAndUsernames() {
        assertEquals("standalone", LocalProfileLogic.sanitizeMode("standalone"))
        assertEquals("companion", LocalProfileLogic.sanitizeMode("unknown"))
        assertEquals("Aryan Kumar", LocalProfileLogic.sanitizeDisplayName("  Aryan   Kumar  "))
        assertEquals("aryan_007", LocalProfileLogic.sanitizeUsername("@Aryan_007! "))
    }

    @Test
    fun hashesAndVerifiesPinsWithRandomSalts() {
        assertFalse(LocalProfileLogic.isValidPin("123"))
        assertFalse(LocalProfileLogic.isValidPin("12ab"))
        assertTrue(LocalProfileLogic.isValidPin("2580"))
        assertTrue(LocalProfileLogic.isValidPin("12345678"))

        val salt1 = LocalProfileLogic.generateSaltBase64()
        val salt2 = LocalProfileLogic.generateSaltBase64()
        assertNotEquals(salt1, salt2)

        val hash1 = LocalProfileLogic.hashPinBase64("2580", salt1)
        val hash2 = LocalProfileLogic.hashPinBase64("2580", salt2)
        assertNotEquals(hash1, hash2)
        assertNotEquals("2580", hash1)

        assertTrue(LocalProfileLogic.verifyPin("2580", salt1, hash1))
        assertFalse(LocalProfileLogic.verifyPin("2581", salt1, hash1))
        assertFalse(LocalProfileLogic.verifyPin("2580", null, hash1))
    }
}
