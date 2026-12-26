package com.medialocker.app

import com.medialocker.app.core.domain.AppearanceLogic
import com.medialocker.app.core.domain.BACKGROUND_TINT_SWATCHES
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppearanceLogicTest {
    @Test
    fun hasAllSixteenTintSwatchesAndResolvesCustom() {
        assertEquals(16, BACKGROUND_TINT_SWATCHES.size)
        assertNull(AppearanceLogic.resolveTintHex("default", "#123456"))
        assertEquals("#6F217B", AppearanceLogic.resolveTintHex("purple", "#123456"))
        assertEquals("#ABCDEF", AppearanceLogic.resolveTintHex("custom", "#abcdef"))
        assertEquals("#6F217B", AppearanceLogic.resolveTintHex("custom", "bad-hex"))
    }

    @Test
    fun validatesAndNormalizesHexColors() {
        assertTrue(AppearanceLogic.isValidHexColor("#1a2b3c"))
        assertFalse(AppearanceLogic.isValidHexColor("#12345"))
        assertFalse(AppearanceLogic.isValidHexColor("123456"))
        assertEquals("#F8FAFC", AppearanceLogic.normalizeHex("invalid", "#f8fafc"))
    }

    @Test
    fun selectsMatchingGlassPolarityForReadableText() {
        assertEquals("dark", AppearanceLogic.resolveGlassPolarity("theme", "#000000"))
        assertEquals("dark", AppearanceLogic.resolveGlassPolarity("light", "#000000"))
        assertEquals("light", AppearanceLogic.resolveGlassPolarity("dark", "#FFFFFF"))
        assertEquals("dark", AppearanceLogic.resolveGlassPolarity("custom", "#FEF08A"))
        assertEquals("light", AppearanceLogic.resolveGlassPolarity("custom", "#1E1B4B"))
        assertNull(AppearanceLogic.resolvePrimaryTextHex("theme", "#FFFFFF"))
        assertEquals("#FFFFFF", AppearanceLogic.resolvePrimaryTextHex("light", "#000000"))
        assertEquals("#0F172A", AppearanceLogic.resolvePrimaryTextHex("dark", "#FFFFFF"))
        assertEquals("#FEF08A", AppearanceLogic.resolvePrimaryTextHex("custom", "#fef08a"))
    }
}
