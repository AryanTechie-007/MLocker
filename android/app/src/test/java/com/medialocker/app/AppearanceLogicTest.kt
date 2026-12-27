package com.medialocker.app

import com.medialocker.app.core.domain.AppearanceLogic
import com.medialocker.app.core.domain.BACKGROUND_TINT_SWATCHES
import com.medialocker.app.core.domain.MAX_BACKDROP_BYTES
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
    fun classifiesAndSanitizesBackdropMediaKindsAndExtensions() {
        assertEquals(150L * 1024L * 1024L, MAX_BACKDROP_BYTES)
        assertEquals("image", AppearanceLogic.inferBackdropMediaKind("image/png", "wall.png"))
        assertEquals("gif", AppearanceLogic.inferBackdropMediaKind("image/gif", "loop.gif"))
        assertEquals("video", AppearanceLogic.inferBackdropMediaKind("video/mp4", "bg.mp4"))
        assertEquals("video", AppearanceLogic.inferBackdropMediaKind("video/webm", "bg.webm"))
        assertEquals("video", AppearanceLogic.inferBackdropMediaKind("", "clip.MP4"))
        assertEquals("gif", AppearanceLogic.inferBackdropMediaKind("application/octet-stream", "anim.gif"))
        assertEquals("image", AppearanceLogic.inferBackdropMediaKind("", "photo.webp"))
        assertNull(AppearanceLogic.inferBackdropMediaKind("video/quicktime", "clip.mov"))
        assertNull(AppearanceLogic.inferBackdropMediaKind("application/pdf", "doc.pdf"))

        assertEquals("video", AppearanceLogic.sanitizeBackdropMediaKind("video"))
        assertEquals("gif", AppearanceLogic.sanitizeBackdropMediaKind("gif"))
        assertEquals("image", AppearanceLogic.sanitizeBackdropMediaKind("unknown"))

        assertEquals("webm", AppearanceLogic.backdropExtension("video/webm", "clip.bin"))
        assertEquals("mp4", AppearanceLogic.backdropExtension("", "clip.MP4"))
        assertEquals("gif", AppearanceLogic.backdropExtension("image/gif", "a.bin"))
        assertEquals("png", AppearanceLogic.backdropExtension("image/png", "a.bin"))
        assertEquals("webp", AppearanceLogic.backdropExtension("image/webp", "a.bin"))
        assertEquals("jpg", AppearanceLogic.backdropExtension("image/jpeg", "a.bin"))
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
