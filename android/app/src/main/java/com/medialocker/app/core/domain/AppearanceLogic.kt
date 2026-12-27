package com.medialocker.app.core.domain

import kotlin.math.pow

/**
 * Pure Kotlin appearance logic shared across Android theme, UI, and unit tests.
 * Zero Android/Compose imports — mirrors src/lib/appearance.ts and src/lib/domain/themes.ts.
 */
data class TintSwatch(
    val id: String,
    val label: String,
    val hex: String?,
)

val BACKGROUND_TINT_SWATCHES: List<TintSwatch> = listOf(
    TintSwatch("default", "Default", null),
    TintSwatch("goldenrod", "Goldenrod", "#8A6D1F"),
    TintSwatch("orange", "Orange", "#9E4F26"),
    TintSwatch("brick-red", "Brick red", "#8C3B3B"),
    TintSwatch("red", "Red", "#A13E44"),
    TintSwatch("rose", "Rose", "#B82B6B"),
    TintSwatch("purple", "Purple", "#6F217B"),
    TintSwatch("iris", "Iris", "#685BA0"),
    TintSwatch("blue", "Blue", "#1B5694"),
    TintSwatch("sea", "Sea", "#1D5E63"),
    TintSwatch("mint", "Mint", "#2A7A68"),
    TintSwatch("green", "Green", "#397035"),
    TintSwatch("camouflage", "Camouflage", "#5C6862"),
    TintSwatch("storm", "Storm", "#45423F"),
    TintSwatch("blue-gray", "Blue gray", "#495466"),
    TintSwatch("gray", "Gray", "#57595E"),
)

val VALID_TEXT_COLOR_MODES: Set<String> = setOf("theme", "light", "dark", "custom")
val VALID_BACKDROP_MEDIA_KINDS: Set<String> = setOf("image", "gif", "video")

const val MAX_BACKDROP_BYTES: Long = 150L * 1024L * 1024L

private val SUPPORTED_VIDEO_MIMES: Set<String> = setOf("video/mp4", "video/webm")
private val IMAGE_EXTENSIONS: Set<String> = setOf("png", "jpg", "jpeg", "webp", "avif", "bmp", "apng")

val HEX_COLOR_REGEX = Regex("^#[0-9a-fA-F]{6}$")

object AppearanceLogic {
    private fun fileExtension(fileName: String?): String {
        val clean = fileName?.trim()?.lowercase().orEmpty()
        val dot = clean.lastIndexOf('.')
        return if (dot >= 0 && dot < clean.length - 1) clean.substring(dot + 1) else ""
    }

    fun inferBackdropMediaKind(mimeType: String?, fileName: String?): String? {
        val mime = mimeType?.trim()?.lowercase().orEmpty()
        val ext = fileExtension(fileName)

        if (mime in SUPPORTED_VIDEO_MIMES) return "video"
        if (mime == "image/gif") return "gif"
        if (mime.startsWith("image/")) return "image"

        if (mime.isEmpty() || mime == "application/octet-stream") {
            return when (ext) {
                "mp4", "webm" -> "video"
                "gif" -> "gif"
                in IMAGE_EXTENSIONS -> "image"
                else -> null
            }
        }
        return null
    }

    fun sanitizeBackdropMediaKind(raw: String?): String =
        if (raw != null && raw in VALID_BACKDROP_MEDIA_KINDS) raw else "image"

    fun backdropExtension(mimeType: String?, fileName: String?): String {
        val mime = mimeType?.trim()?.lowercase().orEmpty()
        val ext = fileExtension(fileName)
        return when {
            mime == "video/webm" || ext == "webm" -> "webm"
            mime == "video/mp4" || ext == "mp4" -> "mp4"
            mime == "image/gif" || ext == "gif" -> "gif"
            mime.contains("png") || ext == "png" -> "png"
            mime.contains("webp") || ext == "webp" -> "webp"
            else -> "jpg"
        }
    }

    fun isValidHexColor(value: String?): Boolean {
        if (value == null) return false
        return HEX_COLOR_REGEX.matches(value.trim())
    }

    fun normalizeHex(value: String?, fallback: String): String {
        val trimmed = value?.trim().orEmpty()
        return if (HEX_COLOR_REGEX.matches(trimmed)) trimmed.uppercase() else fallback.uppercase()
    }

    fun clamp100(value: Int): Int = value.coerceIn(0, 100)

    fun resolveTintHex(tintId: String, customTintHex: String): String? {
        if (tintId == "custom") return normalizeHex(customTintHex, "#6F217B")
        return BACKGROUND_TINT_SWATCHES.firstOrNull { it.id == tintId }?.hex
    }

    fun relativeLuminanceHex(hex: String): Double {
        val clean = normalizeHex(hex, "#171614").removePrefix("#")
        fun chan(start: Int): Double {
            val v = clean.substring(start, start + 2).toInt(16) / 255.0
            return if (v <= 0.03928) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
        }
        return 0.2126 * chan(0) + 0.7152 * chan(2) + 0.0722 * chan(4)
    }

    fun sanitizeTextColorMode(raw: String?): String =
        if (raw != null && raw in VALID_TEXT_COLOR_MODES) raw else "theme"

    /**
     * Returns "dark" (smoked dark glass behind light text) or
     * "light" (pearl white glass behind dark text).
     */
    fun resolveGlassPolarity(textColorMode: String, customTextHex: String): String {
        return when (sanitizeTextColorMode(textColorMode)) {
            "dark" -> "light"
            "custom" -> {
                val hex = normalizeHex(customTextHex, "#F8FAFC")
                if (relativeLuminanceHex(hex) > 0.35) "dark" else "light"
            }
            else -> "dark"
        }
    }

    /**
     * Returns override primary hex (null means keep active theme text colors).
     */
    fun resolvePrimaryTextHex(textColorMode: String, customTextHex: String): String? {
        return when (sanitizeTextColorMode(textColorMode)) {
            "light" -> "#FFFFFF"
            "dark" -> "#0F172A"
            "custom" -> normalizeHex(customTextHex, "#F8FAFC")
            else -> null
        }
    }
}
