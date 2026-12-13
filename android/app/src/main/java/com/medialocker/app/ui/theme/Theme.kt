package com.medialocker.app.ui.theme

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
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

object MLockerColors {
    val BgMain = Color(0xFF17191B)
    val BgNav = Color(0xFF141617)
    val BgElevated = Color(0xFF222522)
    val BgSubtle = Color(0xFF1D201F)
    val BgInput = Color(0xFF131516)

    val TextMain = Color(0xFFEAE7DF)
    val TextSecondary = Color(0xFFA7A79E)
    val TextMuted = Color(0xFF8A8E85)

    val Accent = Color(0xFFC7A96B)
    val AccentHover = Color(0xFFD6BC87)
    val AccentSoft = Color(0x24C7A96B)
    val AccentBorder = Color(0x5CC7A96B)
    val AccentContrast = Color(0xFF141617)

    val Divider = Color(0xFF343832)
    val BorderSubtle = Color(0xFF2A2D28)
    val BorderStrong = Color(0xFF464B43)

    val StatusPlan = Color(0xFF9EA39A)
    val StatusProgress = Color(0xFFC7A96B)
    val StatusCompleted = Color(0xFF6FA682)
    val StatusOnHold = Color(0xFFC99A5B)
    val StatusDropped = Color(0xFFC86D6A)
}

private val DarkColorScheme = darkColorScheme(
    primary = MLockerColors.Accent,
    onPrimary = MLockerColors.AccentContrast,
    secondary = MLockerColors.StatusCompleted,
    onSecondary = MLockerColors.AccentContrast,
    background = MLockerColors.BgMain,
    onBackground = MLockerColors.TextMain,
    surface = MLockerColors.BgSubtle,
    onSurface = MLockerColors.TextMain,
    surfaceVariant = MLockerColors.BgElevated,
    onSurfaceVariant = MLockerColors.TextSecondary,
    outline = MLockerColors.Divider,
    error = MLockerColors.StatusDropped,
    onError = MLockerColors.TextMain,
)

@Composable
fun MLockerTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = DarkColorScheme,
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
