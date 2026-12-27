package com.medialocker.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.medialocker.app.core.domain.DomainValidators
import com.medialocker.app.core.domain.EcosystemEngine
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.NlSearchParser
import com.medialocker.app.core.domain.NlSearchableItem
import com.medialocker.app.data.db.ActivitySessionEntity
import com.medialocker.app.data.db.MediaSourceEntity
import com.medialocker.app.data.db.UserMediaEntity
import com.medialocker.app.data.sync.SyncBadgeState
import com.medialocker.app.data.sync.SyncUiState
import com.medialocker.app.ui.theme.*

@Composable
fun SyncStatusBanner(
    syncState: SyncUiState,
    pendingCount: Int,
    onSyncClick: () -> Unit,
    onOpenSettings: () -> Unit,
    appMode: String = "companion",
    localDisplayName: String = "",
) {
    val isStandaloneUnpaired = appMode == "standalone" && !syncState.paired
    val (label, color, icon) = when {
        isStandaloneUnpaired -> Triple(
            "Standalone · ${localDisplayName.ifBlank { "Local Profile" }} (on-device)",
            MLockerColors.Accent,
            Icons.Default.PhoneAndroid,
        )
        syncState.badge == SyncBadgeState.UNPAIRED -> Triple("Local-only · Tap to pair Desktop", MLockerColors.TextSecondary, Icons.Default.QrCodeScanner)
        syncState.badge == SyncBadgeState.SYNCING -> Triple("Syncing…", MLockerColors.Accent, Icons.Default.Sync)
        syncState.badge == SyncBadgeState.LAN_LIVE -> Triple("Wi-Fi Live Sync (${syncState.desktopName ?: "Desktop"})", MLockerColors.StatusCompleted, Icons.Default.Wifi)
        syncState.badge == SyncBadgeState.FOLDER_READY -> Triple("Syncthing Folder Ready", MLockerColors.StatusCompleted, Icons.Default.Folder)
        syncState.badge == SyncBadgeState.OFFLINE_PENDING -> Triple(
            if (pendingCount > 0) "Offline · $pendingCount change(s) queued" else "Offline · Up to date",
            MLockerColors.StatusOnHold,
            Icons.Default.CloudOff,
        )
        else -> Triple(
            syncState.lastError ?: "Sync attention required",
            MLockerColors.StatusDropped,
            Icons.Default.Warning,
        )
    }

    Surface(
        onClick = { if (syncState.paired) onSyncClick() else onOpenSettings() },
        shape = RoundedCornerShape(8.dp),
        color = MLockerColors.BgSubtle,
        border = BorderStroke(1.dp, color.copy(alpha = 0.35f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f),
            ) {
                Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(8.dp))
                Text(
                    text = label,
                    color = MLockerColors.TextMain,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                text = when {
                    syncState.paired -> "Sync"
                    isStandaloneUnpaired -> "Profile"
                    else -> "Pair"
                },
                color = MLockerColors.Accent,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@Composable
fun HomeScreen(
    allMedia: List<UserMediaEntity>,
    allSources: List<MediaSourceEntity>,
    sealedSessions: List<ActivitySessionEntity>,
    activeSession: ActivitySessionEntity?,
    syncState: SyncUiState,
    pendingCount: Int,
    onOpenMedia: (String) -> Unit,
    onOpenInAppBrowser: (String, String, String) -> Unit,
    onQuickIncrement: (String) -> Unit,
    onToggleFavorite: (String) -> Unit,
    onSyncNow: () -> Unit,
    onOpenSettings: () -> Unit,
    onGoToSearch: () -> Unit,
    onStopSession: (String) -> Unit,
    showOnboarding: Boolean = false,
    onDismissOnboarding: () -> Unit = {},
    appMode: String = "companion",
    localDisplayName: String = "",
) {
    val inProgress = remember(allMedia) {
        allMedia.filter { it.status == MediaStatus.IN_PROGRESS.wire }
    }
    val nonGameInProgress = remember(inProgress) {
        inProgress.filter { MediaType.fromWire(it.mediaType) != MediaType.GAME }
    }
    val sourcesByMedia = remember(allSources) {
        allSources.groupBy { it.userMediaId }
    }
    val completedCount = remember(allMedia) {
        allMedia.count { it.status == MediaStatus.COMPLETED.wire }
    }
    val recent = remember(allMedia) { allMedia.take(10) }
    val nonGameRecent = remember(recent) {
        recent.filter { MediaType.fromWire(it.mediaType) != MediaType.GAME }
    }
    val totalActiveSeconds = remember(sealedSessions) {
        sealedSessions.sumOf { it.activeSeconds }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerAppearance.screenBg(MLockerColors.BgMain)),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item {
            SyncStatusBanner(
                syncState = syncState,
                pendingCount = pendingCount,
                onSyncClick = onSyncNow,
                onOpenSettings = onOpenSettings,
                appMode = appMode,
                localDisplayName = localDisplayName,
            )
        }

        if (showOnboarding) {
            item {
                SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                "WELCOME TO MLOCKER",
                                color = MLockerColors.Accent,
                                fontFamily = MonoFamily,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            TextButton(onClick = onDismissOnboarding) {
                                Text("Skip", color = MLockerColors.TextMuted, fontSize = 11.sp)
                            }
                        }
                        Text(
                            "Your personal local-first archive. Add your first title, pair Desktop over Wi-Fi for live SyncProtocol v2 event sync, or customize themes & GIF/video backgrounds in Settings.",
                            color = MLockerColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    onDismissOnboarding()
                                    onGoToSearch()
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                modifier = Modifier.weight(1f),
                            ) {
                                Text("Add First Title", color = MLockerColors.AccentContrast, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                            OutlinedButton(
                                onClick = {
                                    onDismissOnboarding()
                                    onOpenSettings()
                                },
                                modifier = Modifier.weight(1f),
                            ) {
                                Text("Pair / Themes", color = MLockerColors.TextMain, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }

        if (activeSession != null) {
            val activeTitle = allMedia.firstOrNull { it.id == activeSession.userMediaId }?.title ?: "Active title"
            item {
                SurfaceCard(
                    elevated = true,
                    onClick = { onOpenMedia(activeSession.userMediaId) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (activeSession.status == "paused") "SESSION PAUSED" else "ACTIVE SESSION",
                                color = MLockerColors.Accent,
                                fontSize = 11.sp,
                                fontFamily = MonoFamily,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = activeTitle,
                                color = MLockerColors.TextMain,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = formatDuration(activeSession.activeSeconds),
                                color = MLockerColors.TextSecondary,
                                fontSize = 12.sp,
                                fontFamily = MonoFamily,
                            )
                        }
                        Button(
                            onClick = { onStopSession(activeSession.id) },
                            colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                        ) {
                            Text("Finish", color = MLockerColors.AccentContrast, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }

        // Featured Spotlight Hero (editorial split with blurred poster wash; excludes games)
        val spotlightSlides = (if (nonGameInProgress.isNotEmpty()) nonGameInProgress else nonGameRecent).take(6)
        if (spotlightSlides.isNotEmpty()) {
            item {
                MobileSpotlightHero(
                    slides = spotlightSlides,
                    sourcesByMedia = sourcesByMedia,
                    onOpenMedia = onOpenMedia,
                    onOpenInAppBrowser = onOpenInAppBrowser,
                    onQuickIncrement = onQuickIncrement,
                )
            }
        }

        // Compact Summary Strip
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    MetricChip("TOTAL", allMedia.size.toString())
                    MetricChip("ACTIVE", inProgress.size.toString())
                    MetricChip("DONE", completedCount.toString())
                    MetricChip("TRACKED", formatDuration(totalActiveSeconds))
                }
            }
        }

        if (allMedia.isEmpty()) {
            item {
                SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Icon(
                            Icons.Default.LibraryAdd,
                            contentDescription = null,
                            tint = MLockerColors.Accent,
                            modifier = Modifier.size(32.dp),
                        )
                        Spacer(Modifier.height(10.dp))
                        Text(
                            text = "Your local archive is ready",
                            color = MLockerColors.TextMain,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "Scan your Desktop QR code in Settings to pull your library, or search and add titles directly.",
                            color = MLockerColors.TextSecondary,
                            fontSize = 13.sp,
                        )
                        Spacer(Modifier.height(14.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = onOpenSettings,
                                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                            ) {
                                Text("Pair Desktop", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                            }
                            OutlinedButton(onClick = onGoToSearch) {
                                Text("Search Titles", color = MLockerColors.TextMain)
                            }
                        }
                    }
                }
            }
        }

        if (inProgress.isNotEmpty()) {
            item {
                Text(
                    text = "Continue Watching & Reading",
                    color = MLockerColors.TextMain,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(inProgress, key = { it.id }) { item ->
                        CompactMediaCard(
                            item = item,
                            onClick = { onOpenMedia(item.id) },
                            onIncrement = { onQuickIncrement(item.id) },
                            onToggleFav = { onToggleFavorite(item.id) },
                            modifier = Modifier.width(148.dp),
                        )
                    }
                }
            }
        }

        if (recent.isNotEmpty()) {
            item {
                Text(
                    text = "Recently Updated",
                    color = MLockerColors.TextMain,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(recent, key = { it.id }) { item ->
                        CompactMediaCard(
                            item = item,
                            onClick = { onOpenMedia(item.id) },
                            onIncrement = { onQuickIncrement(item.id) },
                            onToggleFav = { onToggleFavorite(item.id) },
                            modifier = Modifier.width(148.dp),
                        )
                    }
                }
            }
        }
    }
}

private fun mobileProgressFraction(item: UserMediaEntity): Float? {
    return when (MediaType.fromWire(item.mediaType)) {
        MediaType.TV, MediaType.ANIME -> {
            val tot = item.totalEpisodes?.takeIf { it > 0 } ?: return null
            ((item.watchedEpisodes ?: 0).toFloat() / tot.toFloat()).coerceIn(0f, 1f)
        }
        MediaType.MANGA, MediaType.NOVEL -> {
            val tot = item.totalChapters?.takeIf { it > 0 } ?: return null
            ((item.readChapters ?: 0).toFloat() / tot.toFloat()).coerceIn(0f, 1f)
        }
        else -> null
    }
}

@Composable
private fun MobileSpotlightHero(
    slides: List<UserMediaEntity>,
    sourcesByMedia: Map<String, List<MediaSourceEntity>>,
    onOpenMedia: (String) -> Unit,
    onOpenInAppBrowser: (String, String, String) -> Unit,
    onQuickIncrement: (String) -> Unit,
) {
    val pagerState = rememberPagerState(pageCount = { slides.size })
    val scope = rememberCoroutineScope()

    // Netflix-style 5s auto-slide that pauses while swiping and resets on every slide change
    LaunchedEffect(slides.size, pagerState.currentPage, pagerState.isScrollInProgress) {
        if (slides.size <= 1 || pagerState.isScrollInProgress) return@LaunchedEffect
        delay(5000L)
        val next = (pagerState.currentPage + 1) % slides.size
        pagerState.animateScrollToPage(next)
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        HorizontalPager(
            state = pagerState,
            pageSpacing = 10.dp,
            modifier = Modifier.fillMaxWidth(),
        ) { page ->
            val item = slides[page]
            val mediaType = MediaType.fromWire(item.mediaType)
            val catColor = categoryColor(item.mediaType)
            val pct = mobileProgressFraction(item)
            val primarySource = remember(item.id, item.status, item.mediaType, sourcesByMedia) {
                if (item.status == MediaStatus.IN_PROGRESS.wire) {
                    DomainValidators.pickPrimaryLaunchSource(
                        sources = sourcesByMedia[item.id],
                        mediaType = item.mediaType,
                        urlOf = { it.url },
                        sourceTypeOf = { it.sourceType },
                        domainOf = { it.normalizedDomain },
                    )
                } else {
                    null
                }
            }

            Surface(
                onClick = { onOpenMedia(item.id) },
                shape = RoundedCornerShape(12.dp),
                color = MLockerAppearance.cardColor(MLockerColors.BgSubtle, elevated = false),
                border = BorderStroke(1.dp, MLockerAppearance.cardBorder(MLockerColors.BorderSubtle, elevated = false)),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 188.dp),
            ) {
                Box(modifier = Modifier.fillMaxWidth()) {
                    if (!item.posterUrl.isNullOrBlank()) {
                        AsyncImage(
                            model = item.posterUrl,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            alpha = if (MLockerAppearance.isGlassMode) 0.20f else 0.28f,
                            modifier = Modifier
                                .matchParentSize()
                                .blur(26.dp),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .matchParentSize()
                            .background(
                                Brush.horizontalGradient(
                                    colors = if (MLockerAppearance.isGlassMode) {
                                        listOf(
                                            MLockerAppearance.cardColor(MLockerColors.BgMain, elevated = true).copy(alpha = 0.56f),
                                            MLockerAppearance.cardColor(MLockerColors.BgSubtle, elevated = false).copy(alpha = 0.20f),
                                        )
                                    } else {
                                        listOf(
                                            MLockerColors.BgMain.copy(alpha = 0.94f),
                                            MLockerColors.BgSubtle.copy(alpha = 0.80f),
                                        )
                                    },
                                ),
                            ),
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(6.dp)
                                        .clip(RoundedCornerShape(3.dp))
                                        .background(catColor),
                                )
                                Text(
                                    text = (if (item.status == MediaStatus.IN_PROGRESS.wire) "CONTINUE · " else "FEATURED · ") +
                                        mediaType.label.uppercase(),
                                    color = catColor,
                                    fontFamily = MonoFamily,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            Text(
                                text = item.title,
                                color = MLockerColors.TextMain,
                                fontSize = 18.sp,
                                fontWeight = FontWeight.ExtraBold,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                lineHeight = 22.sp,
                            )
                            if (!item.overview.isNullOrBlank()) {
                                Text(
                                    text = item.overview,
                                    color = MLockerColors.TextSecondary,
                                    fontSize = 11.sp,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            if (pct != null && item.status == MediaStatus.IN_PROGRESS.wire) {
                                LinearProgressIndicator(
                                    progress = { pct },
                                    color = catColor,
                                    trackColor = MLockerColors.BorderSubtle,
                                    modifier = Modifier.fillMaxWidth().height(4.dp),
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Button(
                                    onClick = {
                                        if (primarySource != null) {
                                            onOpenInAppBrowser(item.id, primarySource.id, primarySource.url)
                                        } else {
                                            onOpenMedia(item.id)
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                                    modifier = Modifier.height(34.dp),
                                ) {
                                    Icon(Icons.Default.PlayArrow, contentDescription = null, tint = MLockerColors.AccentContrast, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text(if (item.status == MediaStatus.IN_PROGRESS.wire) "Resume" else "Open", color = MLockerColors.AccentContrast, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    if (primarySource != null) {
                                        Spacer(Modifier.width(4.dp))
                                        Icon(
                                            Icons.Default.OpenInBrowser,
                                            contentDescription = "Open ${primarySource.name} in browser",
                                            tint = MLockerColors.AccentContrast,
                                            modifier = Modifier.size(13.dp),
                                        )
                                    }
                                }
                                if (mediaType != MediaType.MOVIE) {
                                    OutlinedButton(
                                        onClick = { onQuickIncrement(item.id) },
                                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                        modifier = Modifier.height(34.dp),
                                    ) {
                                        Text("+1", color = MLockerColors.TextMain, fontFamily = MonoFamily, fontSize = 12.sp)
                                    }
                                }
                            }
                        }
                        MediaPoster(
                            posterUrl = item.posterUrl,
                            title = item.title,
                            modifier = Modifier
                                .width(96.dp)
                                .aspectRatio(2f / 3f),
                        )
                    }
                }
            }
        }

        if (slides.size > 1) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                slides.forEachIndexed { idx, _ ->
                    val active = idx == pagerState.currentPage
                    Box(
                        modifier = Modifier
                            .padding(horizontal = 3.dp)
                            .width(if (active) 22.dp else 10.dp)
                            .height(3.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(if (active) MLockerColors.Accent else MLockerColors.TextMuted.copy(alpha = 0.4f))
                            .clickable { scope.launch { pagerState.animateScrollToPage(idx) } },
                    )
                }
            }
        }
    }
}

@Composable
private fun MetricChip(label: String, value: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            text = value,
            color = MLockerColors.TextMain,
            fontFamily = MonoFamily,
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
        )
        Text(
            text = label,
            color = MLockerColors.TextMuted,
            fontFamily = MonoFamily,
            fontSize = 10.sp,
        )
    }
}

@Composable
fun CompactMediaCard(
    item: UserMediaEntity,
    onClick: () -> Unit,
    onIncrement: () -> Unit,
    onToggleFav: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.clickable(onClick = onClick),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f),
        ) {
            MediaPoster(
                posterUrl = item.posterUrl,
                title = item.title,
                modifier = Modifier.fillMaxSize(),
            )
            IconButton(
                onClick = onToggleFav,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(4.dp)
                    .size(28.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(MLockerColors.BgMain.copy(alpha = 0.7f)),
            ) {
                Icon(
                    imageVector = if (item.isFavorite) Icons.Default.Favorite else Icons.Default.FavoriteBorder,
                    contentDescription = "Favorite",
                    tint = if (item.isFavorite) MLockerColors.Accent else MLockerColors.TextSecondary,
                    modifier = Modifier.size(15.dp),
                )
            }
            val pct = mobileProgressFraction(item)
            if (item.status == MediaStatus.IN_PROGRESS.wire && pct != null && pct > 0f) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .height(3.dp)
                        .background(MLockerColors.BgMain.copy(alpha = 0.65f)),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxHeight()
                            .fillMaxWidth(pct)
                            .background(categoryColor(item.mediaType)),
                    )
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            text = item.title,
            color = MLockerColors.TextMain,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            lineHeight = 16.sp,
        )
        Spacer(Modifier.height(2.dp))
        Text(
            text = formatProgressText(item),
            color = MLockerColors.TextSecondary,
            fontSize = 11.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(4.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            StatusPill(statusWire = item.status, modifier = Modifier.weight(1f, fill = false))
            if (MediaType.fromWire(item.mediaType) != MediaType.MOVIE) {
                Surface(
                    onClick = onIncrement,
                    shape = RoundedCornerShape(5.dp),
                    color = MLockerColors.BgSubtle,
                    border = BorderStroke(1.dp, MLockerColors.BorderSubtle),
                ) {
                    Text(
                        text = "+1",
                        color = MLockerColors.Accent,
                        fontFamily = MonoFamily,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
            }
        }
    }
}

@Composable
fun LibraryScreen(
    allMedia: List<UserMediaEntity>,
    onOpenMedia: (String) -> Unit,
    onQuickIncrement: (String) -> Unit,
    onToggleFavorite: (String) -> Unit,
    onAddManual: (MediaType, String, MediaStatus, Int?, Int?) -> Unit,
) {
    var selectedType by remember { mutableStateOf<MediaType?>(null) }
    var selectedStatus by remember { mutableStateOf<MediaStatus?>(null) }
    var favoritesOnly by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var disabledChipIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var showAddDialog by remember { mutableStateOf(false) }

    val parsedNl = remember(query) { NlSearchParser.parse(query) }

    val filtered = remember(allMedia, selectedType, selectedStatus, favoritesOnly, query, parsedNl, disabledChipIds) {
        allMedia.filter { item ->
            val baseMatch = (selectedType == null || item.mediaType == selectedType!!.wire) &&
                (selectedStatus == null || item.status == selectedStatus!!.wire) &&
                (!favoritesOnly || item.isFavorite)
            if (!baseMatch) return@filter false
            if (query.isBlank()) return@filter true
            if (parsedNl.isStructured) {
                NlSearchParser.matches(
                    item = NlSearchableItem(
                        id = item.id,
                        title = item.title,
                        mediaType = item.mediaType,
                        status = item.status,
                        rating = item.rating,
                        isFavorite = item.isFavorite,
                        genres = EcosystemEngine.parseList(item.genres),
                        tags = EcosystemEngine.parseList(item.tags),
                        hoursPlayed = item.hoursPlayed ?: 0.0,
                        repeatCount = item.repeatCount,
                        totalEpisodes = item.totalEpisodes,
                        totalChapters = item.totalChapters,
                    ),
                    parsed = parsedNl,
                    disabledChipIds = disabledChipIds,
                )
            } else {
                item.title.contains(query.trim(), ignoreCase = true)
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerAppearance.screenBg(MLockerColors.BgMain)),
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // 6-Category Tabs
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                CategoryTabChip(
                    label = "All (${allMedia.size})",
                    selected = selectedType == null,
                    onClick = { selectedType = null },
                )
                for (t in MediaType.entries) {
                    val count = allMedia.count { it.mediaType == t.wire }
                    CategoryTabChip(
                        label = "${t.label} ($count)",
                        selected = selectedType == t,
                        onClick = { selectedType = t },
                    )
                }
            }

            // Search & Status Filter
            Column(modifier = Modifier.padding(horizontal = 12.dp)) {
                OutlinedTextField(
                    value = query,
                    onValueChange = {
                        query = it
                        disabledChipIds = emptySet()
                    },
                    placeholder = { Text("Try: \"unwatched sci-fi movies under 2h rated 8+\"", color = MLockerColors.TextMuted, fontSize = 12.sp) },
                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = MLockerColors.TextMuted) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MLockerColors.BgInput,
                        unfocusedContainerColor = MLockerColors.BgInput,
                        focusedBorderColor = MLockerColors.Accent,
                        unfocusedBorderColor = MLockerColors.Divider,
                        focusedTextColor = MLockerColors.TextMain,
                        unfocusedTextColor = MLockerColors.TextMain,
                    ),
                )
                if (parsedNl.isStructured) {
                    Spacer(Modifier.height(6.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        for (chip in parsedNl.chips) {
                            val active = chip.id !in disabledChipIds
                            FilterChip(
                                selected = active,
                                onClick = {
                                    disabledChipIds = if (active) disabledChipIds + chip.id else disabledChipIds - chip.id
                                },
                                label = { Text(chip.label, fontSize = 11.sp) },
                            )
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    FilterChip(
                        selected = favoritesOnly,
                        onClick = { favoritesOnly = !favoritesOnly },
                        label = { Text("Favorites", fontSize = 12.sp) },
                    )
                    FilterChip(
                        selected = selectedStatus == null,
                        onClick = { selectedStatus = null },
                        label = { Text("Any Status", fontSize = 12.sp) },
                    )
                    for (st in MediaStatus.entries) {
                        FilterChip(
                            selected = selectedStatus == st,
                            onClick = { selectedStatus = if (selectedStatus == st) null else st },
                            label = { Text(st.label, fontSize = 12.sp) },
                        )
                    }
                }
            }

            if (filtered.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = if (allMedia.isEmpty()) "No titles yet. Tap + to add one." else "No matching titles.",
                        color = MLockerColors.TextSecondary,
                    )
                }
            } else {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 148.dp),
                    contentPadding = PaddingValues(12.dp, 10.dp, 12.dp, 88.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    items(filtered, key = { it.id }) { item ->
                        CompactMediaCard(
                            item = item,
                            onClick = { onOpenMedia(item.id) },
                            onIncrement = { onQuickIncrement(item.id) },
                            onToggleFav = { onToggleFavorite(item.id) },
                        )
                    }
                }
            }
        }

        FloatingActionButton(
            onClick = { showAddDialog = true },
            containerColor = MLockerColors.Accent,
            contentColor = MLockerColors.AccentContrast,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(16.dp),
        ) {
            Icon(Icons.Default.Add, contentDescription = "Add title manually")
        }
    }

    if (showAddDialog) {
        ManualAddMediaDialog(
            initialType = selectedType ?: MediaType.ANIME,
            onDismiss = { showAddDialog = false },
            onSave = { type, title, status, year, total ->
                onAddManual(type, title, status, year, total)
                showAddDialog = false
            },
        )
    }
}

@Composable
private fun CategoryTabChip(label: String, selected: Boolean, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(6.dp),
        color = if (selected) MLockerColors.AccentSoft else MLockerColors.BgSubtle,
        border = BorderStroke(
            1.dp,
            if (selected) MLockerColors.AccentBorder else MLockerColors.BorderSubtle,
        ),
    ) {
        Text(
            text = label,
            color = if (selected) MLockerColors.Accent else MLockerColors.TextSecondary,
            fontSize = 12.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
        )
    }
}

@Composable
fun ManualAddMediaDialog(
    initialType: MediaType,
    onDismiss: () -> Unit,
    onSave: (MediaType, String, MediaStatus, Int?, Int?) -> Unit,
) {
    var mediaType by remember { mutableStateOf(initialType) }
    var title by remember { mutableStateOf("") }
    var status by remember { mutableStateOf(MediaStatus.PLAN_TO_CONSUME) }
    var yearStr by remember { mutableStateOf("") }
    var totalStr by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MLockerColors.BgElevated,
        title = { Text("Add Unlisted Title", color = MLockerColors.TextMain) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (t in MediaType.entries) {
                        FilterChip(
                            selected = mediaType == t,
                            onClick = { mediaType = t },
                            label = { Text(t.label, fontSize = 11.sp) },
                        )
                    }
                }
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Title") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (s in MediaStatus.entries) {
                        FilterChip(
                            selected = status == s,
                            onClick = { status = s },
                            label = { Text(s.label, fontSize = 11.sp) },
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = yearStr,
                        onValueChange = { yearStr = it.filter(Char::isDigit).take(4) },
                        label = { Text("Year") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    if (mediaType != MediaType.MOVIE && mediaType != MediaType.GAME) {
                        OutlinedTextField(
                            value = totalStr,
                            onValueChange = { totalStr = it.filter(Char::isDigit).take(5) },
                            label = { Text(if (mediaType == MediaType.MANGA || mediaType == MediaType.NOVEL) "Chapters" else "Episodes") },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = title.trim().isNotEmpty(),
                onClick = {
                    onSave(
                        mediaType,
                        title.trim(),
                        status,
                        yearStr.toIntOrNull(),
                        totalStr.toIntOrNull(),
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
            ) {
                Text("Add", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = MLockerColors.TextSecondary)
            }
        },
    )
}
