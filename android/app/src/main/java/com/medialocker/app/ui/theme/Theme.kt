package com.medialocker.app.ui.theme

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.data.db.UserMediaEntity

data class MLockerPalette(
    val id: String,
    val name: String,
    val tagline: String,
    val bgMain: Color,
    val bgNav: Color,
    val bgSubtle: Color,
    val bgElevated: Color,
    val bgHover: Color,
    val bgInput: Color,
    val borderSubtle: Color,
    val borderStrong: Color,
    val accent: Color,
    val accentHover: Color,
    val accentMuted: Color,
    val textMain: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val success: Color,
    val warning: Color,
    val error: Color,
)

/**
 * Original architectural octagonal archival mark for MLocker.
 * Adapts its accent and frame colors dynamically to the active palette.
 */
@Composable
fun MLockerBookmarkLogo(
    modifier: Modifier = Modifier,
    accentColor: Color = MLockerColors.Accent,
    bgColor: Color = MLockerColors.BgNav,
) {
    val textColor = MLockerColors.TextMain
    Canvas(modifier = modifier) {
        val sx = size.width / 256f
        val sy = size.height / 256f
        val octagon = Path().apply {
            moveTo(70f * sx, 16f * sy)
            lineTo(186f * sx, 16f * sy)
            lineTo(240f * sx, 70f * sy)
            lineTo(240f * sx, 186f * sy)
            lineTo(186f * sx, 240f * sy)
            lineTo(70f * sx, 240f * sy)
            lineTo(16f * sx, 186f * sy)
            lineTo(16f * sx, 70f * sy)
            close()
        }
        drawPath(octagon, color = bgColor)
        drawPath(
            octagon,
            color = accentColor,
            style = androidx.compose.ui.graphics.drawscope.Stroke(width = 14f * minOf(sx, sy)),
        )
        val leftStroke = Path().apply {
            moveTo(68f * sx, 182f * sy)
            lineTo(68f * sx, 74f * sy)
            lineTo(97f * sx, 74f * sy)
            lineTo(125f * sx, 115f * sy)
            lineTo(108f * sx, 140f * sy)
            lineTo(95f * sx, 121f * sy)
            lineTo(95f * sx, 182f * sy)
            close()
        }
        drawPath(leftStroke, color = textColor)
        val rightLeg = Path().apply {
            moveTo(188f * sx, 110f * sy)
            lineTo(188f * sx, 182f * sy)
            lineTo(161f * sx, 182f * sy)
            lineTo(161f * sx, 149f * sy)
            close()
        }
        drawPath(rightLeg, color = textColor)
        val diagStroke = Path().apply {
            moveTo(159f * sx, 74f * sy)
            lineTo(188f * sx, 74f * sy)
            lineTo(188f * sx, 98f * sy)
            lineTo(128f * sx, 182f * sy)
            lineTo(108f * sx, 152f * sy)
            close()
        }
        drawPath(diagStroke, color = accentColor)
    }
}

val MLOCKER_PALETTES: List<MLockerPalette> = listOf(
    MLockerPalette(
        id = "midnight-amber",
        name = "Midnight Amber",
        tagline = "Warm charcoal with muted brass",
        bgMain = Color(0xFF171614),
        bgNav = Color(0xFF1D1B18),
        bgSubtle = Color(0xFF24221F),
        bgElevated = Color(0xFF302D28),
        bgHover = Color(0xFF36322C),
        bgInput = Color(0xFF141311),
        borderSubtle = Color(0xFF38352F),
        borderStrong = Color(0xFF514B40),
        accent = Color(0xFFC9A66B),
        accentHover = Color(0xFFDDBB80),
        accentMuted = Color(0xFF3D3323),
        textMain = Color(0xFFEAE5DB),
        textSecondary = Color(0xFFA49D91),
        textMuted = Color(0xFF777166),
        success = Color(0xFF91A888),
        warning = Color(0xFFD1AB67),
        error = Color(0xFFC47B75),
    ),
    MLockerPalette(
        id = "obsidian-blue",
        name = "Obsidian Blue",
        tagline = "Cool slate with steel-blue accents",
        bgMain = Color(0xFF12151B),
        bgNav = Color(0xFF161A22),
        bgSubtle = Color(0xFF1C212B),
        bgElevated = Color(0xFF252C38),
        bgHover = Color(0xFF2D3544),
        bgInput = Color(0xFF0F1217),
        borderSubtle = Color(0xFF313948),
        borderStrong = Color(0xFF465165),
        accent = Color(0xFF7AA2C8),
        accentHover = Color(0xFF94B7D9),
        accentMuted = Color(0xFF223142),
        textMain = Color(0xFFE4E8EE),
        textSecondary = Color(0xFF9AA4B4),
        textMuted = Color(0xFF6F7887),
        success = Color(0xFF7EAB92),
        warning = Color(0xFFCFA968),
        error = Color(0xFFC4777A),
    ),
    MLockerPalette(
        id = "forest-noir",
        name = "Forest Noir",
        tagline = "Deep pine with sage brass",
        bgMain = Color(0xFF131715),
        bgNav = Color(0xFF171C19),
        bgSubtle = Color(0xFF1E2420),
        bgElevated = Color(0xFF272F2A),
        bgHover = Color(0xFF2F3933),
        bgInput = Color(0xFF101412),
        borderSubtle = Color(0xFF333D37),
        borderStrong = Color(0xFF48564D),
        accent = Color(0xFF8FAE88),
        accentHover = Color(0xFFA7C2A0),
        accentMuted = Color(0xFF28342A),
        textMain = Color(0xFFE6EAE4),
        textSecondary = Color(0xFF9FA89C),
        textMuted = Color(0xFF727B70),
        success = Color(0xFF8DB189),
        warning = Color(0xFFC8A86B),
        error = Color(0xFFC27B76),
    ),
    MLockerPalette(
        id = "burgundy-cinema",
        name = "Burgundy Cinema",
        tagline = "Velvet noir with dusty rose",
        bgMain = Color(0xFF181314),
        bgNav = Color(0xFF1E1719),
        bgSubtle = Color(0xFF261E20),
        bgElevated = Color(0xFF32272A),
        bgHover = Color(0xFF3B2E32),
        bgInput = Color(0xFF140F10),
        borderSubtle = Color(0xFF3E3034),
        borderStrong = Color(0xFF564449),
        accent = Color(0xFFC4848B),
        accentHover = Color(0xFFD69CA2),
        accentMuted = Color(0xFF3B2528),
        textMain = Color(0xFFEDE5E3),
        textSecondary = Color(0xFFAC9D9A),
        textMuted = Color(0xFF7D706D),
        success = Color(0xFF8FA88B),
        warning = Color(0xFFD0A96A),
        error = Color(0xFFCE7372),
    ),
    MLockerPalette(
        id = "graphite-minimal",
        name = "Graphite Minimal",
        tagline = "Matte graphite with stone silver",
        bgMain = Color(0xFF151617),
        bgNav = Color(0xFF1A1B1D),
        bgSubtle = Color(0xFF212325),
        bgElevated = Color(0xFF2B2D30),
        bgHover = Color(0xFF33363A),
        bgInput = Color(0xFF121314),
        borderSubtle = Color(0xFF36393D),
        borderStrong = Color(0xFF4C5056),
        accent = Color(0xFFB8B4AA),
        accentHover = Color(0xFFCEC9BF),
        accentMuted = Color(0xFF323230),
        textMain = Color(0xFFEAEAE8),
        textSecondary = Color(0xFFA0A09C),
        textMuted = Color(0xFF747470),
        success = Color(0xFF8DA889),
        warning = Color(0xFFC9A86A),
        error = Color(0xFFC27A76),
    ),
)

fun paletteById(id: String?): MLockerPalette =
    MLOCKER_PALETTES.firstOrNull { it.id == id } ?: MLOCKER_PALETTES.first()

fun categoryColor(mediaTypeWire: String): Color = when (mediaTypeWire.lowercase()) {
    "movie" -> Color(0xFFC58B74)
    "tv" -> Color(0xFF8B9FBD)
    "anime" -> Color(0xFFB99AC7)
    "manga" -> Color(0xFFC6A675)
    "novel", "book" -> Color(0xFF91A888)
    "game" -> Color(0xFF79ABA6)
    else -> MLockerColors.Accent
}

object MLockerColors {
    var activePalette: MLockerPalette by mutableStateOf(MLOCKER_PALETTES.first())

    val BgMain: Color get() = activePalette.bgMain
    val BgNav: Color get() = activePalette.bgNav
    val BgElevated: Color get() = activePalette.bgElevated
    val BgSubtle: Color get() = activePalette.bgSubtle
    val BgInput: Color get() = activePalette.bgInput

    val TextMain: Color get() = activePalette.textMain
    val TextSecondary: Color get() = activePalette.textSecondary
    val TextMuted: Color get() = activePalette.textMuted

    val Accent: Color get() = activePalette.accent
    val AccentHover: Color get() = activePalette.accentHover
    val AccentSoft: Color get() = activePalette.accent.copy(alpha = 0.14f)
    val AccentBorder: Color get() = activePalette.accent.copy(alpha = 0.36f)
    val AccentContrast: Color get() = activePalette.bgMain

    val Divider: Color get() = activePalette.borderSubtle
    val BorderSubtle: Color get() = activePalette.borderSubtle
    val BorderStrong: Color get() = activePalette.borderStrong

    val StatusPlan: Color get() = Color(0xFF9E988E)
    val StatusProgress: Color get() = activePalette.accent
    val StatusCompleted: Color get() = activePalette.success
    val StatusOnHold: Color get() = activePalette.warning
    val StatusDropped: Color get() = activePalette.error
}

private fun parseHexColor(hex: String, fallback: Color): Color {
    val clean = hex.trim().removePrefix("#")
    if (clean.length != 6) return fallback
    return runCatching { Color(("FF$clean").toLong(16).toInt()) }.getOrDefault(fallback)
}

fun buildCustomPalette(
    bgMainHex: String,
    bgSubtleHex: String,
    accentHex: String,
    textMainHex: String,
): MLockerPalette {
    val base = MLOCKER_PALETTES.first()
    val bgMain = parseHexColor(bgMainHex, base.bgMain)
    val bgSubtle = parseHexColor(bgSubtleHex, base.bgSubtle)
    val accent = parseHexColor(accentHex, base.accent)
    val textMain = parseHexColor(textMainHex, base.textMain)
    return base.copy(
        id = "custom",
        name = "Custom Theme",
        tagline = "Your custom color palette",
        bgMain = bgMain,
        bgNav = bgMain,
        bgSubtle = bgSubtle,
        bgElevated = bgSubtle,
        bgHover = bgSubtle,
        bgInput = bgMain,
        accent = accent,
        accentHover = accent,
        accentMuted = accent.copy(alpha = 0.22f),
        textMain = textMain,
        textSecondary = textMain.copy(alpha = 0.72f),
        textMuted = textMain.copy(alpha = 0.50f),
        borderSubtle = textMain.copy(alpha = 0.14f),
        borderStrong = textMain.copy(alpha = 0.28f),
    )
}

@Composable
fun MLockerTheme(
    themeId: String = "midnight-amber",
    customPalette: MLockerPalette? = null,
    content: @Composable () -> Unit,
) {
    val palette = if (themeId == "custom" && customPalette != null) customPalette else paletteById(themeId)
    if (MLockerColors.activePalette != palette) {
        MLockerColors.activePalette = palette
    }
    val scheme = darkColorScheme(
        primary = palette.accent,
        onPrimary = palette.bgMain,
        secondary = palette.success,
        onSecondary = palette.bgMain,
        background = palette.bgMain,
        onBackground = palette.textMain,
        surface = palette.bgSubtle,
        onSurface = palette.textMain,
        surfaceVariant = palette.bgElevated,
        onSurfaceVariant = palette.textSecondary,
        outline = palette.borderSubtle,
        error = palette.error,
        onError = palette.textMain,
    )
    MaterialTheme(
        colorScheme = scheme,
        content = content,
    )
}

@Composable
fun StatusPill(statusWire: String, modifier: Modifier = Modifier) {
    val status = MediaStatus.fromWire(statusWire)
    val color = when (status) {
        MediaStatus.PLAN_TO_CONSUME -> MLockerColors.StatusPlan
        MediaStatus.IN_PROGRESS -> MLockerColors.StatusProgress
        MediaStatus.COMPLETED -> MLockerColors.StatusCompleted
        MediaStatus.ON_HOLD -> MLockerColors.StatusOnHold
        MediaStatus.DROPPED -> MLockerColors.StatusDropped
    }
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(color.copy(alpha = 0.14f))
            .border(1.dp, color.copy(alpha = 0.34f), RoundedCornerShape(6.dp))
            .padding(horizontal = 7.dp, vertical = 3.dp),
    ) {
        Text(
            text = status.label,
            color = color,
            fontSize = 11.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun MediaPoster(
    posterUrl: String?,
    title: String,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(MLockerColors.BgElevated)
            .border(1.dp, MLockerColors.BorderSubtle, RoundedCornerShape(6.dp)),
        contentAlignment = Alignment.Center,
    ) {
        if (!posterUrl.isNullOrBlank()) {
            AsyncImage(
                model = posterUrl,
                contentDescription = title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
                modifier = Modifier.padding(10.dp),
            ) {
                Icon(
                    imageVector = Icons.Default.Movie,
                    contentDescription = null,
                    tint = MLockerColors.TextMuted,
                    modifier = Modifier.size(28.dp),
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    text = title,
                    color = MLockerColors.TextMuted,
                    fontSize = 11.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
fun SurfaceCard(
    modifier: Modifier = Modifier,
    elevated: Boolean = false,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val container = if (elevated) MLockerColors.BgElevated else MLockerColors.BgSubtle
    val border = if (elevated) MLockerColors.Divider else MLockerColors.BorderSubtle
    if (onClick != null) {
        Surface(
            onClick = onClick,
            modifier = modifier,
            shape = RoundedCornerShape(8.dp),
            color = container,
            border = BorderStroke(1.dp, border),
        ) {
            Column(content = content)
        }
    } else {
        Surface(
            modifier = modifier,
            shape = RoundedCornerShape(8.dp),
            color = container,
            border = BorderStroke(1.dp, border),
        ) {
            Column(content = content)
        }
    }
}

fun formatProgressText(item: UserMediaEntity): String {
    return when (MediaType.fromWire(item.mediaType)) {
        MediaType.TV, MediaType.ANIME -> {
            val w = item.watchedEpisodes ?: 0
            val tot = item.totalEpisodes?.let { "/$it" } ?: ""
            "Ep $w$tot"
        }
        MediaType.MANGA, MediaType.NOVEL -> {
            val r = item.readChapters ?: 0
            val tot = item.totalChapters?.let { "/$it" } ?: ""
            "Ch $r$tot"
        }
        MediaType.GAME -> {
            val h = item.hoursPlayed ?: 0.0
            "${String.format(java.util.Locale.US, "%.1f", h)}h played"
        }
        MediaType.MOVIE -> item.year?.toString() ?: "Movie"
    }
}

fun formatDuration(seconds: Int): String {
    val hrs = seconds / 3600
    val mins = (seconds % 3600) / 60
    val secs = seconds % 60
    return when {
        hrs > 0 && mins > 0 -> "${hrs}h ${mins}m"
        hrs > 0 -> "${hrs}h"
        mins > 0 -> "${mins}m"
        else -> "${secs}s"
    }
}

val MonoFamily = FontFamily.Monospace
