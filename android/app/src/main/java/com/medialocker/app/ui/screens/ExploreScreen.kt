package com.medialocker.app.ui.screens

import android.content.Intent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sin
import com.medialocker.app.core.domain.*
import com.medialocker.app.data.db.ActivitySessionEntity
import com.medialocker.app.data.db.CollectionEntity
import com.medialocker.app.data.db.CollectionItemEntity
import com.medialocker.app.data.db.UserMediaEntity
import com.medialocker.app.data.tracking.LocalReleaseAlert
import com.medialocker.app.ui.theme.*
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

private enum class ExploreTab(val label: String) {
    TASTE("Taste"),
    DISCOVER("Discover"),
    BACKLOG("Backlog"),
    TIMELINE("Timeline"),
}

@Composable
fun ExploreScreen(
    allMedia: List<UserMediaEntity>,
    sealedSessions: List<ActivitySessionEntity>,
    comparison: TasteCompatibilityResult?,
    collections: List<CollectionEntity> = emptyList(),
    collectionItems: List<CollectionItemEntity> = emptyList(),
    feedback: List<RecommendationFeedbackEntry> = emptyList(),
    releaseAlerts: List<LocalReleaseAlert> = emptyList(),
    quietHours: QuietHoursConfig = QuietHoursConfig(),
    onAddReleaseAlert: (String, Long) -> Unit = { _, _ -> },
    onRemoveReleaseAlert: (String) -> Unit = {},
    onSnoozeReleaseAlert: (String, String) -> Unit = { _, _ -> },
    onDismissReleaseAlert: (String) -> Unit = {},
    onResetAlertFilters: () -> Unit = {},
    onUpdateQuietHours: (QuietHoursConfig) -> Unit = {},
    onSaveFeedback: (String?, String, String, String, List<String>) -> Unit = { _, _, _, _, _ -> },
    onRemoveFeedback: (String) -> Unit = {},
    onClearFeedback: () -> Unit = {},
    onBack: () -> Unit,
    onOpenMedia: (String) -> Unit,
    onExportTaste: () -> Unit,
    onPickFriendTaste: () -> Unit,
    onClearComparison: () -> Unit,
) {
    var selectedTab by remember { mutableStateOf(ExploreTab.TASTE) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerAppearance.screenBg(MLockerColors.BgMain)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(MLockerAppearance.navColor(MLockerColors.BgNav))
                .statusBarsPadding()
                .padding(horizontal = 6.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = MLockerColors.TextMain)
            }
            Column {
                Text("Explore", color = MLockerColors.TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text("Taste Â· Discovery Â· Backlog Â· Timeline", color = MLockerColors.TextMuted, fontSize = 11.sp)
            }
        }

        TabRow(
            selectedTabIndex = selectedTab.ordinal,
            containerColor = MLockerAppearance.navColor(MLockerColors.BgNav),
            contentColor = MLockerColors.Accent,
        ) {
            for (tab in ExploreTab.entries) {
                Tab(
                    selected = selectedTab == tab,
                    onClick = { selectedTab = tab },
                    text = {
                        Text(
                            tab.label,
                            fontSize = 12.sp,
                            fontWeight = if (selectedTab == tab) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (selectedTab == tab) MLockerColors.Accent else MLockerColors.TextSecondary,
                        )
                    },
                )
            }
        }

        when (selectedTab) {
            ExploreTab.TASTE -> TasteTabContent(
                allMedia = allMedia,
                comparison = comparison,
                onExportTaste = onExportTaste,
                onPickFriendTaste = onPickFriendTaste,
                onClearComparison = onClearComparison,
            )
            ExploreTab.DISCOVER -> DiscoverTabContent(
                allMedia = allMedia,
                collections = collections,
                collectionItems = collectionItems,
                feedback = feedback,
                releaseAlerts = releaseAlerts,
                quietHours = quietHours,
                onAddReleaseAlert = onAddReleaseAlert,
                onRemoveReleaseAlert = onRemoveReleaseAlert,
                onSnoozeReleaseAlert = onSnoozeReleaseAlert,
                onDismissReleaseAlert = onDismissReleaseAlert,
                onResetAlertFilters = onResetAlertFilters,
                onUpdateQuietHours = onUpdateQuietHours,
                onSaveFeedback = onSaveFeedback,
                onRemoveFeedback = onRemoveFeedback,
                onClearFeedback = onClearFeedback,
                onOpenMedia = onOpenMedia,
            )
            ExploreTab.BACKLOG -> BacklogTabContent(
                allMedia = allMedia,
                sealedSessions = sealedSessions,
                onOpenMedia = onOpenMedia,
            )
            ExploreTab.TIMELINE -> TimelineTabContent(
                allMedia = allMedia,
                sealedSessions = sealedSessions,
                onOpenMedia = onOpenMedia,
            )
        }
    }
}

@Composable
private fun TasteTabContent(
    allMedia: List<UserMediaEntity>,
    comparison: TasteCompatibilityResult?,
    onExportTaste: () -> Unit,
    onPickFriendTaste: () -> Unit,
    onClearComparison: () -> Unit,
) {
    val profile = remember(allMedia) { EcosystemEngine.buildTasteProfile(allMedia) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp, 14.dp, 14.dp, 32.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "MEDIA PERSONALITY Â· ${profile.totalTitles} TITLES",
                        color = MLockerColors.Accent,
                        fontFamily = MonoFamily,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(profile.archetypeName, color = MLockerColors.TextMain, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                    Text(profile.archetypeDescription, color = MLockerColors.TextSecondary, fontSize = 13.sp)

                    val ctx = LocalContext.current
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = onExportTaste, modifier = Modifier.weight(1f)) {
                            Icon(Icons.Default.Download, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Export Taste", color = MLockerColors.TextMain, fontSize = 12.sp)
                        }
                        OutlinedButton(onClick = onPickFriendTaste, modifier = Modifier.weight(1f)) {
                            Icon(Icons.Default.Upload, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Compare Friend", color = MLockerColors.TextMain, fontSize = 12.sp)
                        }
                    }
                    OutlinedButton(
                        onClick = {
                            val snap = PortableStatsFile(
                                displayName = "Android Library",
                                totalTitles = allMedia.size,
                                completedCount = allMedia.count { it.status == MediaStatus.COMPLETED.wire },
                                averageRating = profile.ratingAverage,
                                activeHours = 0.0,
                                topGenres = profile.genreDna.take(5).map { it.label },
                                titles = allMedia.map {
                                    PortableStatsTitle(it.title, it.mediaType, it.status, it.rating)
                                },
                            )
                            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                                type = "application/json"
                                putExtra(Intent.EXTRA_SUBJECT, "mlocker-stats.mlstats.json")
                                putExtra(Intent.EXTRA_TEXT, ShareableExport.encodeStats(snap))
                            }
                            ctx.startActivity(Intent.createChooser(shareIntent, "Share Stats Snapshot"))
                        },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(Icons.Default.Share, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Share .mlstats.json Snapshot", color = MLockerColors.TextMain, fontSize = 12.sp)
                    }

                    HorizontalDivider(color = MLockerColors.BorderSubtle)
                    val favLabel = profile.favouriteMedium?.let { MediaType.fromWire(it).label } ?: "â€”"
                    val avgText = profile.ratingAverage?.let { " (avg $it/10)" } ?: ""
                    Text(
                        "Rating style: ${profile.ratingLabel}$avgText Â· Favourite medium: $favLabel",
                        color = MLockerColors.TextSecondary,
                        fontSize = 12.sp,
                    )
                }
            }
        }

        if (comparison != null) {
            item {
                SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("VS ${comparison.friendName.uppercase(Locale.US)}", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 10.sp)
                                Text(
                                    "${comparison.scorePercent}% Â· ${comparison.label}",
                                    color = MLockerColors.TextMain,
                                    fontSize = 17.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                            IconButton(onClick = onClearComparison) {
                                Icon(Icons.Default.Close, contentDescription = "Clear comparison", tint = MLockerColors.TextMuted)
                            }
                        }
                        if (comparison.sharedFavourites.isNotEmpty()) {
                            Text(
                                "Shared favourites: ${comparison.sharedFavourites.joinToString(", ")}",
                                color = MLockerColors.TextSecondary,
                                fontSize = 12.sp,
                            )
                        }
                        if (comparison.biggestDisagreements.isNotEmpty()) {
                            Text(
                                "Biggest splits: ${comparison.biggestDisagreements.joinToString(", ")}",
                                color = MLockerColors.TextMuted,
                                fontSize = 12.sp,
                            )
                        }
                    }
                }
            }
        }

        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Genre DNA", color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    if (profile.genreDna.isEmpty()) {
                        Text(
                            "Add genres via Search or item details to build your Taste DNA.",
                            color = MLockerColors.TextMuted,
                            fontSize = 12.sp,
                        )
                    } else {
                        for (g in profile.genreDna) {
                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text("${g.label} (${g.count})", color = MLockerColors.TextSecondary, fontSize = 12.sp)
                                    Text("${g.sharePercent}%", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 12.sp)
                                }
                                LinearProgressIndicator(
                                    progress = { (g.barPercent / 100f).coerceIn(0f, 1f) },
                                    color = MLockerColors.Accent,
                                    trackColor = MLockerColors.BorderSubtle,
                                    modifier = Modifier.fillMaxWidth().height(6.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DiscoverTabContent(
    allMedia: List<UserMediaEntity>,
    collections: List<CollectionEntity>,
    collectionItems: List<CollectionItemEntity>,
    feedback: List<RecommendationFeedbackEntry>,
    releaseAlerts: List<LocalReleaseAlert>,
    quietHours: QuietHoursConfig,
    onAddReleaseAlert: (String, Long) -> Unit,
    onRemoveReleaseAlert: (String) -> Unit,
    onSnoozeReleaseAlert: (String, String) -> Unit,
    onDismissReleaseAlert: (String) -> Unit,
    onResetAlertFilters: () -> Unit,
    onUpdateQuietHours: (QuietHoursConfig) -> Unit,
    onSaveFeedback: (String?, String, String, String, List<String>) -> Unit,
    onRemoveFeedback: (String) -> Unit,
    onClearFeedback: () -> Unit,
    onOpenMedia: (String) -> Unit,
) {
    var mode by remember { mutableStateOf(DiscoveryMode.SIMILAR_TO_FAVOURITES) }
    var query by remember { mutableStateOf("") }
    var seed by remember { mutableIntStateOf(1) }
    var selectedMood by remember { mutableStateOf<String?>(null) }
    var selectedMaxMinutes by remember { mutableStateOf<Int?>(null) }
    val posterById = remember(allMedia) { allMedia.associate { it.id to it.posterUrl } }
    val genresById = remember(allMedia) { allMedia.associate { it.id to EcosystemEngine.parseList(it.genres) } }

    val rawResults = remember(allMedia, mode, query, seed) {
        EcosystemEngine.runDiscovery(allMedia, mode, query, seed)
    }

    val summary = remember(feedback) {
        DecisionEngine.summarizeFeedback(feedback, System.currentTimeMillis())
    }

    val rankedResults = remember(rawResults, genresById, feedback, selectedMood, selectedMaxMinutes) {
        val byKey = mutableMapOf<String, DiscoveryResult>()
        val candidates = rawResults.mapIndexed { idx, rec ->
            val key = "${rec.mediaId ?: "ext"}|${rec.mediaType}|${rec.title}"
            byKey[key] = rec
            DecisionCandidate(
                id = rec.mediaId,
                title = rec.title,
                mediaType = rec.mediaType,
                genres = rec.mediaId?.let { genresById[it] } ?: emptyList(),
                estimatedHours = rec.estimatedHours,
                rating = rec.rating,
                baseScore = ((rawResults.size - idx) * 4).toDouble(),
            )
        }
        DecisionEngine.applyDecisionRanking(
            candidates = candidates,
            feedback = feedback,
            mood = selectedMood,
            maxMinutes = selectedMaxMinutes,
            nowMs = System.currentTimeMillis(),
        ).mapNotNull { ranked ->
            val lookupKey = "${ranked.item.id ?: "ext"}|${ranked.item.mediaType}|${ranked.item.title}"
            val rec = byKey[lookupKey] ?: return@mapNotNull null
            Triple(rec, ranked, ranked.item.genres)
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp, 14.dp, 14.dp, 32.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("What Next?", color = MLockerColors.TextMain, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    FilterChip(
                        selected = summary.preferShorter,
                        onClick = {
                            if (summary.preferShorter) {
                                onRemoveFeedback("pref:short")
                            } else {
                                onSaveFeedback(null, "", "", "want_shorter", emptyList())
                            }
                        },
                        label = { Text("Prefer shorter", fontSize = 11.sp) },
                    )
                }

                Text("Mood", color = MLockerColors.TextMuted, fontSize = 11.sp)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    FilterChip(
                        selected = selectedMood == null,
                        onClick = { selectedMood = null },
                        label = { Text("Any mood", fontSize = 11.sp) },
                    )
                    for (preset in DecisionEngine.MOOD_PRESETS) {
                        FilterChip(
                            selected = selectedMood == preset.id,
                            onClick = { selectedMood = if (selectedMood == preset.id) null else preset.id },
                            label = { Text(preset.label, fontSize = 11.sp) },
                        )
                    }
                }

                Text("Available Time", color = MLockerColors.TextMuted, fontSize = 11.sp)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    for (budget in DecisionEngine.TIME_BUDGET_PRESETS) {
                        FilterChip(
                            selected = selectedMaxMinutes == budget.maxMinutes,
                            onClick = { selectedMaxMinutes = budget.maxMinutes },
                            label = { Text(budget.label, fontSize = 11.sp) },
                        )
                    }
                }

                if (summary.hiddenCount > 0 || summary.snoozedCount > 0 || summary.likedCount > 0 || summary.preferShorter) {
                    SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            val parts = buildList {
                                if (summary.likedCount > 0) add("${summary.likedCount} liked")
                                if (summary.snoozedCount > 0) add("${summary.snoozedCount} snoozed")
                                if (summary.hiddenCount > 0) add("${summary.hiddenCount} hidden")
                                if (summary.preferShorter) add("shorter bias")
                            }
                            Text(
                                parts.joinToString(" Â· "),
                                color = MLockerColors.TextSecondary,
                                fontSize = 11.sp,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(onClick = onClearFeedback) {
                                Text("Reset", color = MLockerColors.Accent, fontSize = 11.sp)
                            }
                        }
                    }
                }

                Text("Discovery Mode", color = MLockerColors.TextMuted, fontSize = 11.sp)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (m in DiscoveryMode.entries) {
                        FilterChip(
                            selected = mode == m,
                            onClick = { mode = m },
                            label = { Text(m.label, fontSize = 12.sp) },
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        label = { Text("Mood, genre, or keyword") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    if (mode == DiscoveryMode.RANDOM_PICK) {
                        Button(
                            onClick = { seed++ },
                            colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                        ) {
                            Icon(Icons.Default.Shuffle, contentDescription = "Roll again", tint = MLockerColors.AccentContrast, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
        }

        if (rankedResults.isEmpty()) {
            item {
                SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "No titles matched this mode, mood, and time budget. Try widening the time filter or resetting feedback.",
                        color = MLockerColors.TextMuted,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(14.dp),
                    )
                }
            }
        } else {
            items(rankedResults, key = { (rec, _, _) -> "${rec.mediaId ?: "ext"}-${rec.mediaType}-${rec.title}" }) { (rec, ranked, genres) ->
                DiscoveryCard(
                    rec = rec,
                    posterUrl = rec.mediaId?.let { posterById[it] },
                    reasons = ranked.reasons,
                    liked = ranked.liked,
                    onFeedback = { kind -> onSaveFeedback(rec.mediaId, rec.title, rec.mediaType, kind, genres) },
                    onOpenMedia = onOpenMedia,
                )
            }
        }

        item {
            HorizontalDivider(color = MLockerColors.BorderSubtle)
            ReleaseAlertsCard(
                alerts = releaseAlerts,
                quietHours = quietHours,
                onAdd = onAddReleaseAlert,
                onRemove = onRemoveReleaseAlert,
                onSnooze = onSnoozeReleaseAlert,
                onDismiss = onDismissReleaseAlert,
                onResetFilters = onResetAlertFilters,
                onUpdateQuietHours = onUpdateQuietHours,
            )
        }

        item {
            HorizontalDivider(color = MLockerColors.BorderSubtle)
            LibraryGraphCard(
                allMedia = allMedia,
                collections = collections,
                collectionItems = collectionItems,
                onOpenMedia = onOpenMedia,
            )
        }

        item {
            HorizontalDivider(color = MLockerColors.BorderSubtle)
            LocalLibrarianCard(allMedia = allMedia, onOpenMedia = onOpenMedia)
        }

        item {
            HorizontalDivider(color = MLockerColors.BorderSubtle)
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("MLOCKER ASSISTANT (OLLAMA)", color = MLockerColors.TextMuted, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                        Text("DISABLED", color = MLockerColors.TextMuted, fontFamily = MonoFamily, fontSize = 10.sp)
                    }
                    Text(
                        "MLocker Assistant is disabled until a local Ollama interface is connected (configure it on Desktop in Settings â†’ Optional Ecosystem Features).",
                        color = MLockerColors.TextSecondary,
                        fontSize = 12.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = "",
                            onValueChange = {},
                            enabled = false,
                            label = { Text("Connect local Ollama to enableâ€¦") },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                        )
                        Button(
                            enabled = false,
                            onClick = {},
                        ) {
                            Text("Ask", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DiscoveryCard(
    rec: DiscoveryResult,
    posterUrl: String? = null,
    reasons: List<String> = emptyList(),
    liked: Boolean = false,
    onFeedback: (String) -> Unit = {},
    onOpenMedia: (String) -> Unit,
) {
    SurfaceCard(
        elevated = rec.mediaId != null,
        onClick = rec.mediaId?.let { id -> { onOpenMedia(id) } },
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                MediaPoster(
                    posterUrl = posterUrl,
                    title = rec.title,
                    modifier = Modifier.width(48.dp).aspectRatio(2f / 3f),
                )
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(rec.title, color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                    Text(rec.reason, color = MLockerColors.TextSecondary, fontSize = 12.sp)
                    if (reasons.isNotEmpty()) {
                        Text(
                            reasons.joinToString(" Â· "),
                            color = MLockerColors.Accent,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(MediaType.fromWire(rec.mediaType).label, color = categoryColor(rec.mediaType), fontSize = 11.sp, fontWeight = FontWeight.Medium)
                    val meta = rec.rating?.let { "â˜… $it" } ?: "~${rec.estimatedHours}h"
                    Text(meta, color = MLockerColors.TextMuted, fontFamily = MonoFamily, fontSize = 11.sp)
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = { onFeedback("more_like_this") }, modifier = Modifier.size(32.dp)) {
                    Icon(
                        Icons.Default.ThumbUp,
                        contentDescription = "More like this",
                        tint = if (liked) MLockerColors.Accent else MLockerColors.TextMuted,
                        modifier = Modifier.size(16.dp),
                    )
                }
                IconButton(onClick = { onFeedback("not_in_mood") }, modifier = Modifier.size(32.dp)) {
                    Icon(
                        Icons.Default.Snooze,
                        contentDescription = "Not in mood (7d snooze)",
                        tint = MLockerColors.TextMuted,
                        modifier = Modifier.size(16.dp),
                    )
                }
                IconButton(onClick = { onFeedback("watched_elsewhere") }, modifier = Modifier.size(32.dp)) {
                    Icon(
                        Icons.Default.VisibilityOff,
                        contentDescription = "Already seen elsewhere",
                        tint = MLockerColors.TextMuted,
                        modifier = Modifier.size(16.dp),
                    )
                }
                IconButton(onClick = { onFeedback("not_interested") }, modifier = Modifier.size(32.dp)) {
                    Icon(
                        Icons.Default.Close,
                        contentDescription = "Not interested",
                        tint = MLockerColors.TextMuted,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun BacklogTabContent(
    allMedia: List<UserMediaEntity>,
    sealedSessions: List<ActivitySessionEntity>,
    onOpenMedia: (String) -> Unit,
) {
    var moodQuery by remember { mutableStateOf("") }
    var maxHoursText by remember { mutableStateOf("") }
    val posterById = remember(allMedia) { allMedia.associate { it.id to it.posterUrl } }
    val recent90DaysSec = remember(sealedSessions) {
        val cutoff = System.currentTimeMillis() - 90L * 86_400_000L
        sealedSessions.filter { it.startedAtMs >= cutoff }.sumOf { it.activeSeconds.toLong() }
    }
    val maxHours = maxHoursText.toDoubleOrNull()?.takeIf { it > 0.0 }
    val overview = remember(allMedia, recent90DaysSec, moodQuery, maxHours) {
        EcosystemEngine.buildBacklogOverview(allMedia, recent90DaysSec, moodQuery, maxHours)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp, 14.dp, 14.dp, 32.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MetricTile("Unstarted", overview.unstartedCount.toString(), null, Modifier.weight(1f))
                MetricTile("Estimated Backlog", "${overview.estimatedTotalHours}h", null, Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val paceSub = if (overview.monthlyPaceHours > 0.0) "~${overview.monthlyPaceHours}h/mo tracked" else "Track sessions to forecast"
                MetricTile(
                    "At Current Pace",
                    overview.estimatedMonthsToClear?.let { "$it mo" } ?: "â€”",
                    paceSub,
                    Modifier.weight(1f),
                )
                MetricTile(
                    "Oldest Saved",
                    "${overview.oldestAgeDays}d",
                    overview.oldestTitle,
                    Modifier.weight(1f),
                )
            }
        }

        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("WHAT SHOULD I CONSUME NOW?", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = moodQuery,
                            onValueChange = { moodQuery = it },
                            label = { Text("Mood or genre (e.g. Survival Horror)") },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedTextField(
                            value = maxHoursText,
                            onValueChange = { maxHoursText = it.filter { ch -> ch.isDigit() || ch == '.' } },
                            label = { Text("Max h") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.width(84.dp),
                        )
                    }
                    val pick = overview.suggestedNext
                    if (pick != null) {
                        SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                MediaPoster(
                                    posterUrl = posterById[pick.id],
                                    title = pick.title,
                                    modifier = Modifier.width(50.dp).aspectRatio(2f / 3f),
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(pick.title, color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                                    Text("${MediaType.fromWire(pick.mediaType).label} Â· ${pick.reason}", color = MLockerColors.TextSecondary, fontSize = 12.sp)
                                }
                                Button(
                                    onClick = { onOpenMedia(pick.id) },
                                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                ) {
                                    Text("Open", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    } else if (overview.activeQuery != null) {
                        Text(
                            "No backlog titles matched \"${overview.activeQuery}\". Try a different mood, genre, or clear the search.",
                            color = MLockerColors.TextMuted,
                            fontSize = 12.sp,
                        )
                    } else {
                        Text("Your backlog is empty â€” nice work!", color = MLockerColors.TextMuted, fontSize = 12.sp)
                    }
                }
            }
        }

        if (overview.smartQueue.isNotEmpty()) {
            item {
                Text("Smart Priority Queue", color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
            itemsIndexed(overview.smartQueue, key = { _, entry -> entry.id }) { idx, entry ->
                SurfaceCard(onClick = { onOpenMedia(entry.id) }, modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text(
                            "#${idx + 1}",
                            color = MLockerColors.Accent,
                            fontFamily = MonoFamily,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.widthIn(min = 26.dp),
                        )
                        MediaPoster(
                            posterUrl = posterById[entry.id],
                            title = entry.title,
                            modifier = Modifier.width(42.dp).aspectRatio(2f / 3f),
                        )
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(entry.title, color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            Text(entry.reason, color = MLockerColors.TextSecondary, fontSize = 12.sp)
                        }
                        Text(MediaType.fromWire(entry.mediaType).label, color = categoryColor(entry.mediaType), fontSize = 11.sp, fontWeight = FontWeight.Medium)
                    }
                }
            }
        }

        if (overview.abandonedRecovery.isNotEmpty()) {
            item {
                Text("Abandoned Recovery (${overview.abandonedCount})", color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(6.dp))
                Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (entry in overview.abandonedRecovery) {
                        AssistChip(
                            onClick = { onOpenMedia(entry.id) },
                            label = { Text(entry.title, fontSize = 12.sp) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MetricTile(label: String, value: String, subtitle: String?, modifier: Modifier = Modifier) {
    SurfaceCard(modifier = modifier) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, color = MLockerColors.TextMuted, fontSize = 11.sp)
            Text(value, color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            if (!subtitle.isNullOrBlank()) {
                Text(subtitle, color = MLockerColors.TextSecondary, fontSize = 10.sp, maxLines = 1)
            }
        }
    }
}

@Composable
private fun TimelineTabContent(
    allMedia: List<UserMediaEntity>,
    sealedSessions: List<ActivitySessionEntity>,
    onOpenMedia: (String) -> Unit,
) {
    val events = remember(allMedia, sealedSessions) {
        EcosystemEngine.buildTimeline(allMedia, sealedSessions)
    }
    val fmt = remember { SimpleDateFormat("MMM d, yyyy", Locale.getDefault()) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp, 14.dp, 14.dp, 32.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (events.isEmpty()) {
            item {
                SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "Your entertainment timeline will appear here as you add, complete, and track titles.",
                        color = MLockerColors.TextMuted,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(16.dp),
                    )
                }
            }
        } else {
            items(events, key = { it.id }) { ev ->
                val badgeColor = when (ev.kind) {
                    "completed" -> MLockerColors.StatusCompleted
                    "session" -> MLockerColors.Accent
                    "started" -> MLockerColors.StatusProgress
                    else -> MLockerColors.TextMuted
                }
                val icon = when (ev.kind) {
                    "completed" -> Icons.Default.CheckCircle
                    "session" -> Icons.Default.Timer
                    "started" -> Icons.Default.PlayCircle
                    else -> Icons.Default.BookmarkAdd
                }
                SurfaceCard(onClick = { onOpenMedia(ev.mediaId) }, modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(icon, contentDescription = null, tint = badgeColor, modifier = Modifier.size(20.dp))
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(ev.headline, color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            val sub = listOfNotNull(fmt.format(Date(ev.timestampMs)), ev.detail?.takeIf { it.isNotBlank() }).joinToString(" Â· ")
                            Text(sub, color = MLockerColors.TextMuted, fontSize = 11.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ReleaseAlertsCard(
    alerts: List<LocalReleaseAlert>,
    quietHours: QuietHoursConfig,
    onAdd: (String, Long) -> Unit,
    onRemove: (String) -> Unit,
    onSnooze: (String, String) -> Unit,
    onDismiss: (String) -> Unit,
    onResetFilters: () -> Unit,
    onUpdateQuietHours: (QuietHoursConfig) -> Unit,
) {
    var title by remember { mutableStateOf("") }
    var daysOffset by remember { mutableIntStateOf(7) }
    val nowMs = System.currentTimeMillis()
    val localHour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
    val dismissedIds = remember(alerts) { alerts.filter { it.dismissed }.map { it.id }.toSet() }
    val snoozeMap = remember(alerts) {
        alerts.mapNotNull { a -> a.snoozedUntilMs?.let { a.id to it } }.toMap()
    }
    val evaluated = remember(alerts, quietHours, nowMs, localHour) {
        ReleaseAlerts.findDueReleases(
            items = alerts.map { ReleaseAlertInput(it.id, it.title, it.scheduledAtMs, it.notes) },
            nowMs = nowMs,
            dismissedIds = dismissedIds,
            snoozeMap = snoozeMap,
            quietHours = quietHours,
            localHour = localHour,
        )
    }
    val hiddenCount = (alerts.size - evaluated.upcomingSorted.size).coerceAtLeast(0)
    val dateFmt = remember { SimpleDateFormat("MMM d, yyyy", Locale.getDefault()) }

    SurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "RELEASE ALERTS & QUIET HOURS",
                    color = MLockerColors.Accent,
                    fontFamily = MonoFamily,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                if (quietHours.enabled) {
                    val startStr = quietHours.startHour.toString().padStart(2, '0')
                    val endStr = quietHours.endHour.toString().padStart(2, '0')
                    Text(
                        "Quiet $startStr:00â€“$endStr:00",
                        color = MLockerColors.TextMuted,
                        fontFamily = MonoFamily,
                        fontSize = 10.sp,
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Quiet Hours", color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    Text("Suppress due release alerts overnight", color = MLockerColors.TextMuted, fontSize = 11.sp)
                }
                Switch(
                    checked = quietHours.enabled,
                    onCheckedChange = { onUpdateQuietHours(quietHours.copy(enabled = it)) },
                )
            }

            if (quietHours.enabled) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Start ${quietHours.startHour.toString().padStart(2, '0')}:00", color = MLockerColors.TextSecondary, fontSize = 12.sp)
                    OutlinedButton(onClick = { onUpdateQuietHours(quietHours.copy(startHour = (quietHours.startHour + 23) % 24)) }) {
                        Text("-", fontSize = 12.sp)
                    }
                    OutlinedButton(onClick = { onUpdateQuietHours(quietHours.copy(startHour = (quietHours.startHour + 1) % 24)) }) {
                        Text("+", fontSize = 12.sp)
                    }
                    Spacer(Modifier.width(4.dp))
                    Text("End ${quietHours.endHour.toString().padStart(2, '0')}:00", color = MLockerColors.TextSecondary, fontSize = 12.sp)
                    OutlinedButton(onClick = { onUpdateQuietHours(quietHours.copy(endHour = (quietHours.endHour + 1) % 24)) }) {
                        Text("+", fontSize = 12.sp)
                    }
                }
            }

            HorizontalDivider(color = MLockerColors.BorderSubtle)

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Upcoming release title") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                Button(
                    enabled = title.trim().isNotEmpty(),
                    onClick = {
                        val scheduled = nowMs + daysOffset * ReleaseAlerts.DAY_MS
                        onAdd(title.trim(), scheduled)
                        title = ""
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Icon(Icons.Default.Add, contentDescription = "Add alert", tint = MLockerColors.AccentContrast, modifier = Modifier.size(16.dp))
                }
            }

            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (d in listOf(0, 1, 3, 7, 14, 30)) {
                    FilterChip(
                        selected = daysOffset == d,
                        onClick = { daysOffset = d },
                        label = { Text(if (d == 0) "Today" else "+${d}d", fontSize = 11.sp) },
                    )
                }
            }

            if (hiddenCount > 0) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("$hiddenCount snoozed or dismissed", color = MLockerColors.TextMuted, fontSize = 11.sp)
                    TextButton(onClick = onResetFilters) {
                        Text("Show All", color = MLockerColors.Accent, fontSize = 11.sp)
                    }
                }
            }

            if (evaluated.upcomingSorted.isEmpty()) {
                Text(
                    "No upcoming local release alerts scheduled yet.",
                    color = MLockerColors.TextMuted,
                    fontSize = 12.sp,
                )
            } else {
                for (alert in evaluated.upcomingSorted) {
                    val badgeColor = when (alert.urgency) {
                        "overdue" -> MLockerColors.StatusProgress
                        "today" -> MLockerColors.StatusCompleted
                        "soon" -> MLockerColors.Accent
                        else -> MLockerColors.TextMuted
                    }
                    SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(alert.title, color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                                Text(
                                    "${ReleaseAlerts.urgencyLabel(alert.urgency, alert.daysAway)} Â· ${dateFmt.format(Date(alert.scheduledAtMs))}",
                                    color = badgeColor,
                                    fontFamily = MonoFamily,
                                    fontSize = 10.sp,
                                )
                            }
                            TextButton(onClick = { onSnooze(alert.id, "1d") }) {
                                Text("+1d", fontSize = 11.sp, color = MLockerColors.TextSecondary)
                            }
                            IconButton(onClick = { onDismiss(alert.id) }) {
                                Icon(Icons.Default.NotificationsOff, contentDescription = "Dismiss alert", tint = MLockerColors.TextMuted, modifier = Modifier.size(16.dp))
                            }
                            IconButton(onClick = { onRemove(alert.id) }) {
                                Icon(Icons.Default.Delete, contentDescription = "Delete alert", tint = MLockerColors.TextMuted, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LibraryGraphCard(
    allMedia: List<UserMediaEntity>,
    collections: List<CollectionEntity>,
    collectionItems: List<CollectionItemEntity>,
    onOpenMedia: (String) -> Unit,
) {
    var showGenres by remember { mutableStateOf(true) }
    var showCollections by remember { mutableStateOf(true) }
    var showTags by remember { mutableStateOf(true) }
    var motionEnabled by remember { mutableStateOf(true) }
    var spacingMode by remember { mutableStateOf("airy") }
    var selectedNodeId by remember { mutableStateOf<String?>(null) }
    var showFullScreen by remember { mutableStateOf(false) }

    val spacingMultiplier = when (spacingMode) {
        "cozy" -> 0.82f
        "vast" -> 1.38f
        else -> 1.08f
    }

    val graph = remember(allMedia, collections, collectionItems) {
        val mediaInputs = allMedia.map { m ->
            GraphMediaNodeInput(
                id = m.id,
                title = m.title,
                mediaType = m.mediaType,
                status = m.status,
                rating = m.rating,
                repeatCount = m.repeatCount,
                genres = EcosystemEngine.parseList(m.genres),
                tags = EcosystemEngine.parseList(m.tags),
            )
        }
        val itemsByCol = collectionItems.groupBy { it.collectionId }
        val colInputs = collections.map { c ->
            GraphCollectionNodeInput(
                id = c.id,
                name = c.name,
                itemIds = itemsByCol[c.id].orEmpty().map { it.userMediaId },
            )
        }
        LibraryGraphEngine.build(mediaInputs, colInputs)
    }

    val visibleNodes = remember(graph, showGenres, showCollections, showTags) {
        graph.nodes.filter { n ->
            when (n.type) {
                "media" -> true
                "genre" -> showGenres
                "collection" -> showCollections
                "tag" -> showTags
                else -> false
            }
        }
    }
    val visibleIds = remember(visibleNodes) { visibleNodes.map { it.id }.toSet() }
    val visibleEdges = remember(graph, visibleIds) {
        graph.edges.filter { it.source in visibleIds && it.target in visibleIds }
    }
    val layout = remember(visibleNodes, visibleEdges, spacingMultiplier) {
        LibraryGraphEngine.constellationLayout(visibleNodes, visibleEdges, spacingMultiplier)
    }
    val nodeById = remember(visibleNodes) { visibleNodes.associateBy { it.id } }
    val selectedNode = selectedNodeId?.let { nodeById[it] }
    val linkedNodes = remember(selectedNode, visibleEdges, nodeById) {
        if (selectedNode == null) emptyList()
        else visibleEdges.mapNotNull { e ->
            when (selectedNode.id) {
                e.source -> nodeById[e.target]
                e.target -> nodeById[e.source]
                else -> null
            }
        }.distinctBy { it.id }
    }
    val posterById = remember(allMedia) { allMedia.associate { it.id to it.posterUrl } }

    SurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        "LIBRARY GRAPH",
                        color = MLockerColors.Accent,
                        fontFamily = MonoFamily,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        "${graph.stats.nodeCount} NODES · ${graph.stats.edgeCount} LINKS",
                        color = MLockerColors.TextMuted,
                        fontFamily = MonoFamily,
                        fontSize = 10.sp,
                    )
                }
                OutlinedButton(
                    onClick = { showFullScreen = true },
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                ) {
                    Icon(
                        Icons.Default.OpenInFull,
                        contentDescription = "View graph in full screen",
                        tint = MLockerColors.Accent,
                        modifier = Modifier.size(15.dp),
                    )
                    Spacer(Modifier.width(5.dp))
                    Text("Full Screen", color = MLockerColors.TextMain, fontSize = 11.sp)
                }
            }
            Text(
                "On-device Room graph linking your titles, collections, genres, and tags. Pinch to zoom, drag to pan, or tap any node.",
                color = MLockerColors.TextSecondary,
                fontSize = 12.sp,
            )
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                FilterChip(selected = showGenres, onClick = { showGenres = !showGenres }, label = { Text("Genres", fontSize = 11.sp) })
                FilterChip(selected = showCollections, onClick = { showCollections = !showCollections }, label = { Text("Collections", fontSize = 11.sp) })
                FilterChip(selected = showTags, onClick = { showTags = !showTags }, label = { Text("Tags", fontSize = 11.sp) })
                FilterChip(
                    selected = motionEnabled,
                    onClick = { motionEnabled = !motionEnabled },
                    label = { Text(if (motionEnabled) "Live" else "Paused", fontSize = 11.sp) },
                )
                FilterChip(
                    selected = spacingMode == "airy",
                    onClick = { spacingMode = "airy" },
                    label = { Text("Airy", fontSize = 11.sp) },
                )
                FilterChip(
                    selected = spacingMode == "vast",
                    onClick = { spacingMode = "vast" },
                    label = { Text("Vast", fontSize = 11.sp) },
                )
            }

            if (visibleNodes.isNotEmpty()) {
                InteractiveLibraryGraphCanvas(
                    visibleNodes = visibleNodes,
                    visibleEdges = visibleEdges,
                    layout = layout,
                    selectedNode = selectedNode,
                    linkedNodes = linkedNodes,
                    motionEnabled = motionEnabled,
                    onSelectNode = { id -> selectedNodeId = if (selectedNodeId == id) null else id },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(300.dp)
                        .clip(MaterialTheme.shapes.small),
                )
                selectedNode?.let { node ->
                    GraphSelectedNodeCard(
                        node = node,
                        linkedNodes = linkedNodes,
                        posterUrl = node.refId?.let { posterById[it] },
                        onOpenMedia = onOpenMedia,
                        onClear = { selectedNodeId = null },
                    )
                }
            }
        }
    }

    if (showFullScreen) {
        Dialog(
            onDismissRequest = { showFullScreen = false },
            properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xFF050608))
                    .statusBarsPadding()
                    .navigationBarsPadding(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF0B0E14))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "LIBRARY GRAPH",
                            color = MLockerColors.Accent,
                            fontFamily = MonoFamily,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            "${visibleNodes.size} nodes · ${visibleEdges.size} links · Drag & pinch",
                            color = Color(0xFF94A3B8),
                            fontSize = 11.sp,
                        )
                    }
                    IconButton(onClick = { showFullScreen = false }) {
                        Icon(
                            Icons.Default.CloseFullscreen,
                            contentDescription = "Exit full screen",
                            tint = Color(0xFFF8FAFC),
                        )
                    }
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF0B0E14))
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    FilterChip(selected = showGenres, onClick = { showGenres = !showGenres }, label = { Text("Genres", fontSize = 11.sp) })
                    FilterChip(selected = showCollections, onClick = { showCollections = !showCollections }, label = { Text("Collections", fontSize = 11.sp) })
                    FilterChip(selected = showTags, onClick = { showTags = !showTags }, label = { Text("Tags", fontSize = 11.sp) })
                    FilterChip(selected = motionEnabled, onClick = { motionEnabled = !motionEnabled }, label = { Text(if (motionEnabled) "Live" else "Paused", fontSize = 11.sp) })
                    FilterChip(selected = spacingMode == "cozy", onClick = { spacingMode = "cozy" }, label = { Text("Cozy", fontSize = 11.sp) })
                    FilterChip(selected = spacingMode == "airy", onClick = { spacingMode = "airy" }, label = { Text("Airy", fontSize = 11.sp) })
                    FilterChip(selected = spacingMode == "vast", onClick = { spacingMode = "vast" }, label = { Text("Vast", fontSize = 11.sp) })
                }
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    InteractiveLibraryGraphCanvas(
                        visibleNodes = visibleNodes,
                        visibleEdges = visibleEdges,
                        layout = layout,
                        selectedNode = selectedNode,
                        linkedNodes = linkedNodes,
                        motionEnabled = motionEnabled,
                        onSelectNode = { id -> selectedNodeId = if (selectedNodeId == id) null else id },
                        modifier = Modifier.fillMaxSize(),
                    )
                    selectedNode?.let { node ->
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .fillMaxWidth()
                                .padding(12.dp),
                        ) {
                            GraphSelectedNodeCard(
                                node = node,
                                linkedNodes = linkedNodes,
                                posterUrl = node.refId?.let { posterById[it] },
                                onOpenMedia = {
                                    showFullScreen = false
                                    onOpenMedia(it)
                                },
                                onClear = { selectedNodeId = null },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GraphSelectedNodeCard(
    node: LibraryGraphNode,
    linkedNodes: List<LibraryGraphNode>,
    posterUrl: String?,
    onOpenMedia: (String) -> Unit,
    onClear: () -> Unit,
) {
    SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.padding(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (node.type == "media" && node.refId != null) {
                MediaPoster(
                    posterUrl = posterUrl,
                    title = node.label,
                    modifier = Modifier.width(44.dp).aspectRatio(2f / 3f),
                )
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    "${node.type.uppercase()} · ${node.label}",
                    color = MLockerColors.TextMain,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    "Connected to ${linkedNodes.size} node(s): ${linkedNodes.take(5).joinToString { it.label }}",
                    color = MLockerColors.TextSecondary,
                    fontSize = 11.sp,
                )
                if (node.type == "media" && node.refId != null) {
                    TextButton(
                        onClick = { onOpenMedia(node.refId) },
                        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp),
                    ) {
                        Text("Open Title", color = MLockerColors.Accent, fontSize = 12.sp)
                    }
                }
            }
            IconButton(onClick = onClear) {
                Icon(Icons.Default.Close, contentDescription = "Clear selection", tint = MLockerColors.TextMuted, modifier = Modifier.size(16.dp))
            }
        }
    }
}

@Composable
private fun InteractiveLibraryGraphCanvas(
    visibleNodes: List<LibraryGraphNode>,
    visibleEdges: List<LibraryGraphEdge>,
    layout: ConstellationLayout,
    selectedNode: LibraryGraphNode?,
    linkedNodes: List<LibraryGraphNode>,
    motionEnabled: Boolean,
    onSelectNode: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val accentColor = MLockerColors.Accent
    val textMeasurer = rememberTextMeasurer()
    var viewSize by remember { mutableStateOf(IntSize.Zero) }
    var scale by remember { mutableFloatStateOf(0.4f) }
    var offset by remember { mutableStateOf(Offset.Zero) }
    var animTime by remember { mutableFloatStateOf(0f) }

    LaunchedEffect(motionEnabled) {
        if (!motionEnabled) return@LaunchedEffect
        var startNanos = 0L
        while (true) {
            withFrameNanos { nanos ->
                if (startNanos == 0L) startNanos = nanos
                animTime = ((nanos - startNanos) / 1_000_000_000.0).toFloat()
            }
        }
    }

    val phases = remember(visibleNodes) {
        visibleNodes.associate { node ->
            val h = (node.id.hashCode().toLong() and 0xFFFFFFFFL).toDouble() / 4294967295.0
            node.id to (h * 2.0 * PI).toFloat()
        }
    }

    fun nodeWorldPos(node: LibraryGraphNode, t: Float): GraphPoint? {
        val base = layout.positions[node.id] ?: return null
        if (!motionEnabled) return base
        val ph = phases[node.id] ?: 0f
        val damp = if (node.id == selectedNode?.id) 0.16f else 1f
        val amp = (if (node.type == "media") 24f else 14f) * damp
        return GraphPoint(
            x = base.x + sin(t * 0.42f + ph) * amp,
            y = base.y + cos(t * 0.34f + ph * 1.37f) * amp * 0.85f,
        )
    }

    fun openAtDefaultScale(size: IntSize) {
        if (size.width <= 0 || size.height <= 0 || visibleNodes.isEmpty()) return
        val anchor = visibleNodes.maxByOrNull { it.degree } ?: visibleNodes.first()
        val p = layout.positions[anchor.id] ?: GraphPoint(layout.width / 2f, layout.height / 2f)
        scale = 1.0f
        offset = Offset(
            x = size.width / 2f - p.x,
            y = size.height / 2f - p.y,
        )
    }

    fun fitCamera(size: IntSize) {
        if (size.width <= 0 || size.height <= 0 || visibleNodes.isEmpty()) return
        val pad = 48f
        val fitScale = min(
            1.1f,
            min((size.width - pad * 2f) / layout.width, (size.height - pad * 2f) / layout.height)
        ).coerceIn(0.08f, 2.2f)
        scale = fitScale
        offset = Offset(
            x = size.width / 2f - (layout.width / 2f) * fitScale,
            y = size.height / 2f - (layout.height / 2f) * fitScale,
        )
    }

    LaunchedEffect(viewSize, layout, visibleNodes.size) {
        if (viewSize.width > 0 && viewSize.height > 0) openAtDefaultScale(viewSize)
    }

    val neighborIds = remember(selectedNode, linkedNodes) {
        (linkedNodes.map { it.id } + listOfNotNull(selectedNode?.id)).toSet()
    }
    val currentNodes by rememberUpdatedState(visibleNodes)
    val currentLayout by rememberUpdatedState(layout)
    val currentMotion by rememberUpdatedState(motionEnabled)
    val currentSelectedId by rememberUpdatedState(selectedNode?.id)
    val currentPhases by rememberUpdatedState(phases)
    val currentScale by rememberUpdatedState(scale)
    val currentOffset by rememberUpdatedState(offset)
    val currentTime by rememberUpdatedState(animTime)
    val currentOnSelect by rememberUpdatedState(onSelectNode)

    Box(
        modifier = modifier
            .background(Color(0xFF050608))
            .clipToBounds()
            .onSizeChanged { viewSize = it },
    ) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(Unit) {
                    detectTransformGestures { centroid, pan, zoom, _ ->
                        val nextScale = (scale * zoom).coerceIn(0.12f, 2.8f)
                        val wx = (centroid.x - offset.x) / scale
                        val wy = (centroid.y - offset.y) / scale
                        scale = nextScale
                        offset = Offset(
                            x = centroid.x - wx * nextScale + pan.x,
                            y = centroid.y - wy * nextScale + pan.y,
                        )
                    }
                }
                .pointerInput(Unit) {
                    detectTapGestures { tap ->
                        val s = currentScale
                        val o = currentOffset
                        val t = currentTime
                        val wx = (tap.x - o.x) / s
                        val wy = (tap.y - o.y) / s
                        val hitRadius = (46f / s).coerceIn(32f, 100f)
                        var hitId: String? = null
                        var bestDist = Float.POSITIVE_INFINITY
                        for (node in currentNodes) {
                            val base = currentLayout.positions[node.id] ?: continue
                            val px: Float
                            val py: Float
                            if (currentMotion) {
                                val ph = currentPhases[node.id] ?: 0f
                                val damp = if (node.id == currentSelectedId) 0.16f else 1f
                                val amp = (if (node.type == "media") 24f else 14f) * damp
                                px = base.x + sin(t * 0.42f + ph) * amp
                                py = base.y + cos(t * 0.34f + ph * 1.37f) * amp * 0.85f
                            } else {
                                px = base.x
                                py = base.y
                            }
                            val d = hypot(px - wx, py - wy)
                            if (d <= hitRadius && d < bestDist) {
                                bestDist = d
                                hitId = node.id
                            }
                        }
                        currentOnSelect(hitId)
                    }
                },
        ) {
            val w = size.width
            val h = size.height
            var gx = 20f
            while (gx < w) {
                var gy = 20f
                while (gy < h) {
                    drawCircle(color = Color.White.copy(alpha = 0.06f), radius = 1.2f, center = Offset(gx, gy))
                    gy += 28f
                }
                gx += 28f
            }

            val framePos = HashMap<String, GraphPoint>(visibleNodes.size)
            for (node in visibleNodes) {
                val p = nodeWorldPos(node, animTime) ?: continue
                framePos[node.id] = p
            }

            for (edge in visibleEdges) {
                val p1 = framePos[edge.source] ?: continue
                val p2 = framePos[edge.target] ?: continue
                val s1 = Offset(p1.x * scale + offset.x, p1.y * scale + offset.y)
                val s2 = Offset(p2.x * scale + offset.x, p2.y * scale + offset.y)
                val hi = selectedNode == null || (edge.source in neighborIds && edge.target in neighborIds)
                drawLine(
                    color = if (selectedNode != null && hi) accentColor else Color(0xFFA5B4FC).copy(alpha = if (hi) 0.28f else 0.05f),
                    start = s1,
                    end = s2,
                    strokeWidth = if (selectedNode != null && hi) 2.5f else 1.15f,
                )
            }

            val labelStyle = TextStyle(color = Color(0xFFF8FAFC), fontSize = 10.sp, fontWeight = FontWeight.Medium)
            for (node in visibleNodes) {
                val p = framePos[node.id] ?: continue
                val sx = p.x * scale + offset.x
                val sy = p.y * scale + offset.y
                if (sx < -68f || sx > w + 68f || sy < -68f || sy > h + 68f) continue
                val hi = selectedNode == null || node.id in neighborIds
                val baseColor = when (node.type) {
                    "media" -> Color(0xFFFBBF24)
                    "collection" -> Color(0xFF34D399)
                    "genre" -> Color(0xFF60A5FA)
                    else -> Color(0xFFF59E0B)
                }
                val baseR = when (node.type) {
                    "collection" -> 42f
                    "media" -> 38f
                    else -> 28f
                }
                val radius = (baseR * scale).coerceIn(if (node.id == selectedNode?.id) 18f else 9f, if (node.id == selectedNode?.id) 54f else 46f)
                if (hi) {
                    drawCircle(color = baseColor.copy(alpha = 0.16f), radius = radius * 1.55f, center = Offset(sx, sy))
                }
                drawCircle(color = baseColor.copy(alpha = if (hi) 1f else 0.16f), radius = radius, center = Offset(sx, sy))

                val showLabel = node.id == selectedNode?.id ||
                    (selectedNode != null && node.id in neighborIds) ||
                    scale >= 0.45f ||
                    (node.type != "media" && scale >= 0.24f)
                if (showLabel) {
                    val shortText = if (node.label.length > 16) "${node.label.take(15)}…" else node.label
                    val measured = textMeasurer.measure(shortText, style = labelStyle)
                    drawText(
                        textLayoutResult = measured,
                        topLeft = Offset(sx - measured.size.width / 2f, sy + radius + 4f),
                    )
                }
            }
        }

        // Fit/Reset overlay button
        FilledTonalIconButton(
            onClick = { fitCamera(viewSize) },
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(8.dp)
                .size(34.dp),
            colors = IconButtonDefaults.filledTonalIconButtonColors(
                containerColor = Color(0xCC0B0E14),
                contentColor = Color(0xFFF8FAFC),
            ),
        ) {
            Icon(Icons.Default.CenterFocusStrong, contentDescription = "Fit graph", modifier = Modifier.size(16.dp))
        }

        Box(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(8.dp)
                .background(Color(0xCC050608), RoundedCornerShape(999.dp))
                .padding(horizontal = 9.dp, vertical = 3.dp),
        ) {
            Text(
                "${(scale * 100).toInt()}% · Pinch to zoom · Tap node",
                color = Color(0xFFCBD5E1),
                fontSize = 9.sp,
            )
        }
    }
}

@Composable
private fun LocalLibrarianCard(
    allMedia: List<UserMediaEntity>,
    onOpenMedia: (String) -> Unit,
) {
    var query by remember { mutableStateOf("") }
    var answer by remember { mutableStateOf<LibrarianAnswer?>(null) }
    val libItems = remember(allMedia) {
        allMedia.map { m ->
            LibrarianItem(
                id = m.id,
                title = m.title,
                mediaType = m.mediaType,
                status = m.status,
                rating = m.rating,
                isFavorite = m.isFavorite,
                genres = EcosystemEngine.parseList(m.genres),
                tags = EcosystemEngine.parseList(m.tags),
                watchedEpisodes = m.watchedEpisodes ?: 0,
                totalEpisodes = m.totalEpisodes,
                readChapters = m.readChapters ?: 0,
                totalChapters = m.totalChapters,
                hoursPlayed = m.hoursPlayed ?: 0.0,
                repeatCount = m.repeatCount,
                unitCount = 0,
                eventCount = 0,
                lastNote = m.review?.takeIf { it.isNotBlank() }?.take(120),
            )
        }
    }

    SurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "LOCAL LIBRARY LIBRARIAN",
                    color = MLockerColors.Accent,
                    fontFamily = MonoFamily,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text("ON-DEVICE · NO AI", color = MLockerColors.TextMuted, fontFamily = MonoFamily, fontSize = 10.sp)
            }
            Text(
                "Instant offline lookup over your Room archive (zero network, no Ollama required).",
                color = MLockerColors.TextSecondary,
                fontSize = 12.sp,
            )
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (prompt in listOf("What did I rewatch?", "Recap active titles", "What did I finish recently?")) {
                    FilterChip(
                        selected = false,
                        onClick = {
                            query = prompt
                            answer = LibrarianEngine.answerQuery(prompt, libItems)
                        },
                        label = { Text(prompt, fontSize = 11.sp) },
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    label = { Text("Ask about rewatches, recaps, or a title") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                Button(
                    enabled = query.trim().isNotEmpty(),
                    onClick = { answer = LibrarianEngine.answerQuery(query.trim(), libItems) },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Text("Ask", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                }
            }
            answer?.let { ans ->
                SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(ans.reply, color = MLockerColors.TextMain, fontSize = 12.sp)
                        for (m in ans.matches.take(6)) {
                            TextButton(
                                onClick = { onOpenMedia(m.id) },
                                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp),
                            ) {
                                Text(
                                    "${m.title} · ${m.reason}",
                                    color = MLockerColors.Accent,
                                    fontSize = 12.sp,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
