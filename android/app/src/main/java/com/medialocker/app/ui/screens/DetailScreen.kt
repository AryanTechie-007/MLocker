package com.medialocker.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.medialocker.app.core.domain.DomainValidators
import com.medialocker.app.core.domain.MediaEventSpec
import com.medialocker.app.core.domain.MediaHistoryEngine
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.MediaUnitSpec
import com.medialocker.app.core.domain.PlatformRefInput
import com.medialocker.app.core.domain.RatePlatforms
import com.medialocker.app.core.domain.SourceType
import com.medialocker.app.data.db.ActivitySessionEntity
import com.medialocker.app.data.db.MediaEventEntity
import com.medialocker.app.data.db.MediaProviderRefEntity
import com.medialocker.app.data.db.MediaSourceEntity
import com.medialocker.app.data.db.MediaUnitEntity
import com.medialocker.app.data.db.UserMediaEntity
import com.medialocker.app.ui.theme.*
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun DetailScreen(
    item: UserMediaEntity?,
    sources: List<MediaSourceEntity>,
    sessions: List<ActivitySessionEntity>,
    activeSession: ActivitySessionEntity?,
    onBack: () -> Unit,
    onSave: (UserMediaEntity) -> Unit,
    onDelete: (String) -> Unit,
    onAddSource: (String, String, String, SourceType) -> Unit,
    onDeleteSource: (String) -> Unit,
    onLaunchUrl: (android.content.Context, String) -> Unit,
    onOpenReader: (String, String, String) -> Unit,
    onLaunchTrackedCustomTab: (android.content.Context, String, String, String?, String) -> Unit,
    onStartSession: (String, String?) -> Unit,
    onPauseResumeSession: (String, Boolean) -> Unit,
    onStopSession: (String, Boolean) -> Unit,
    onLogManualSession: (String, Int, String?, Int?) -> Unit,
    onDeleteSession: (String) -> Unit,
    providerRefs: List<MediaProviderRefEntity> = emptyList(),
    units: List<MediaUnitEntity> = emptyList(),
    mediaEvents: List<MediaEventEntity> = emptyList(),
    onGenerateUnits: (String, Int, Int, Int?, List<String>?) -> Unit = { _, _, _, _, _ -> },
    onRecordMediaEvent: (String, String?, Int, Double?, String?) -> Unit = { _, _, _, _, _ -> },
    onDeleteMediaEvent: (String) -> Unit = {},
    onStartRepeatCycle: (String) -> Unit = {},
    onAddProviderRef: (String, String) -> Unit = { _, _ -> },
    onDeleteProviderRef: (String) -> Unit = {},
) {
    if (item == null) {
        Box(Modifier.fillMaxSize().background(MLockerAppearance.screenBg(MLockerColors.BgMain)), contentAlignment = Alignment.Center) {
            Text("Title not found", color = MLockerColors.TextSecondary)
        }
        return
    }

    val context = LocalContext.current
    val mediaType = MediaType.fromWire(item.mediaType)

    // Reset form state whenever item.id or item.updatedAtMs changes (per AGENTS.md!)
    var status by remember(item.id, item.updatedAtMs) { mutableStateOf(MediaStatus.fromWire(item.status)) }
    var ratingStr by remember(item.id, item.updatedAtMs) { mutableStateOf(item.rating?.toString() ?: "") }
    var watchedEp by remember(item.id, item.updatedAtMs) { mutableStateOf(item.watchedEpisodes ?: 0) }
    var totalEp by remember(item.id, item.updatedAtMs) { mutableStateOf(item.totalEpisodes) }
    var readCh by remember(item.id, item.updatedAtMs) { mutableStateOf(item.readChapters ?: 0) }
    var totalCh by remember(item.id, item.updatedAtMs) { mutableStateOf(item.totalChapters) }
    var hoursStr by remember(item.id, item.updatedAtMs) { mutableStateOf((item.hoursPlayed ?: 0.0).toString()) }
    var review by remember(item.id, item.updatedAtMs) { mutableStateOf(item.review ?: "") }

    var showDeleteConfirm by remember { mutableStateOf(false) }
    var showAddSourceDialog by remember { mutableStateOf(false) }
    var showManualSessionDialog by remember { mutableStateOf(false) }

    val runningForThis = activeSession?.takeIf { it.userMediaId == item.id }
    val sealedSessions = remember(sessions) {
        sessions.filter { it.status !in listOf("active", "paused") }
    }
    val totalObservedSec = remember(sealedSessions) { sealedSessions.sumOf { it.activeSeconds } }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerAppearance.screenBg(MLockerColors.BgMain)),
        contentPadding = PaddingValues(14.dp, 10.dp, 14.dp, 32.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Header row
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = MLockerColors.TextMain)
                }
                Row {
                    IconButton(onClick = { onSave(item.copy(isFavorite = !item.isFavorite)) }) {
                        Icon(
                            if (item.isFavorite) Icons.Default.Favorite else Icons.Default.FavoriteBorder,
                            contentDescription = "Favorite",
                            tint = if (item.isFavorite) MLockerColors.Accent else MLockerColors.TextSecondary,
                        )
                    }
                    IconButton(onClick = { showDeleteConfirm = true }) {
                        Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = MLockerColors.StatusDropped)
                    }
                }
            }
        }

        // Hero card with ambient poster wash
        item {
            val catColor = categoryColor(item.mediaType)
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MLockerColors.BgSubtle,
                border = BorderStroke(1.dp, MLockerColors.BorderSubtle),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Box(modifier = Modifier.fillMaxWidth()) {
                    if (!item.posterUrl.isNullOrBlank()) {
                        AsyncImage(
                            model = item.posterUrl,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            alpha = 0.24f,
                            modifier = Modifier.matchParentSize().blur(28.dp),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .matchParentSize()
                            .background(
                                Brush.horizontalGradient(
                                    colors = listOf(
                                        MLockerColors.BgSubtle.copy(alpha = 0.78f),
                                        MLockerColors.BgSubtle.copy(alpha = 0.94f),
                                    ),
                                ),
                            ),
                    )
                    Row(modifier = Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        MediaPoster(item.posterUrl, item.title, Modifier.width(104.dp).aspectRatio(2f / 3f))
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Box(modifier = Modifier.size(6.dp).clip(RoundedCornerShape(3.dp)).background(catColor))
                                Text(
                                    listOfNotNull(mediaType.label, item.year?.toString()).joinToString(" · "),
                                    color = catColor,
                                    fontFamily = MonoFamily,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            Text(item.title, color = MLockerColors.TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                            StatusPill(item.status)
                            if (!item.overview.isNullOrBlank()) {
                                Text(
                                    text = item.overview,
                                    color = MLockerColors.TextSecondary,
                                    fontSize = 12.sp,
                                    maxLines = 4,
                                )
                            }
                        }
                    }
                }
            }
        }

        // Tracking & Progress Editor
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Progress & Rating", color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)

                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        for (st in MediaStatus.entries) {
                            FilterChip(
                                selected = status == st,
                                onClick = { status = st },
                                label = { Text(st.label, fontSize = 11.sp) },
                            )
                        }
                    }

                    when (mediaType) {
                        MediaType.TV, MediaType.ANIME -> {
                            ProgressStepperRow(
                                label = "Episodes Watched",
                                value = watchedEp,
                                total = totalEp,
                                onDecrement = { watchedEp = (watchedEp - 1).coerceAtLeast(0) },
                                onIncrement = {
                                    watchedEp += 1
                                    if (totalEp != null && totalEp!! > 0 && watchedEp >= totalEp!!) {
                                        status = MediaStatus.COMPLETED
                                    } else if (status == MediaStatus.PLAN_TO_CONSUME) {
                                        status = MediaStatus.IN_PROGRESS
                                    }
                                },
                            )
                        }
                        MediaType.MANGA -> {
                            ProgressStepperRow(
                                label = "Chapters Read",
                                value = readCh,
                                total = totalCh,
                                onDecrement = { readCh = (readCh - 1).coerceAtLeast(0) },
                                onIncrement = {
                                    readCh += 1
                                    if (totalCh != null && totalCh!! > 0 && readCh >= totalCh!!) {
                                        status = MediaStatus.COMPLETED
                                    } else if (status == MediaStatus.PLAN_TO_CONSUME) {
                                        status = MediaStatus.IN_PROGRESS
                                    }
                                },
                            )
                        }
                        MediaType.GAME -> {
                            OutlinedTextField(
                                value = hoursStr,
                                onValueChange = { hoursStr = it },
                                label = { Text("Hours Played") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        MediaType.MOVIE, MediaType.NOVEL -> Unit
                    }

                    OutlinedTextField(
                        value = ratingStr,
                        onValueChange = { ratingStr = it },
                        label = { Text("Rating (0 - 10)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )

                    val rateLinks = remember(item.id, item.mediaType, item.title, item.externalSource, item.externalId, providerRefs) {
                        RatePlatforms.buildLinks(
                            mediaType = item.mediaType,
                            title = item.title,
                            providerRefs = providerRefs.map { PlatformRefInput(it.provider, it.externalId, it.url) },
                            primarySource = item.externalSource,
                            primaryExternalId = item.externalId,
                        )
                    }
                    if (rateLinks.isNotEmpty()) {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Icon(Icons.Default.Star, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(13.dp))
                                Text(
                                    "RATE ON PLATFORM",
                                    color = MLockerColors.TextMuted,
                                    fontFamily = MonoFamily,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            Row(
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                for (link in rateLinks) {
                                    AssistChip(
                                        onClick = { onLaunchUrl(context, link.url) },
                                        label = { Text(link.label, fontSize = 11.sp) },
                                        trailingIcon = {
                                            Icon(
                                                Icons.Default.OpenInNew,
                                                contentDescription = null,
                                                tint = if (link.isDirect) MLockerColors.Accent else MLockerColors.TextMuted,
                                                modifier = Modifier.size(13.dp),
                                            )
                                        },
                                    )
                                }
                            }
                        }
                    }

                    OutlinedTextField(
                        value = review,
                        onValueChange = { review = it },
                        label = { Text("Personal Notes / Review") },
                        minLines = 2,
                        maxLines = 5,
                        modifier = Modifier.fillMaxWidth(),
                    )

                    Button(
                        onClick = {
                            onSave(
                                item.copy(
                                    status = status.wire,
                                    rating = ratingStr.toDoubleOrNull()?.coerceIn(0.0, 10.0),
                                    watchedEpisodes = watchedEp,
                                    readChapters = readCh,
                                    hoursPlayed = hoursStr.toDoubleOrNull()?.coerceIn(0.0, 100000.0) ?: item.hoursPlayed,
                                    review = review.trim().ifEmpty { null },
                                )
                            )
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(Icons.Default.Save, contentDescription = null, tint = MLockerColors.AccentContrast, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Save Changes", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        // External Sources & Safe Launcher
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("External Sources", color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        TextButton(onClick = { showAddSourceDialog = true }) {
                            Icon(Icons.Default.AddLink, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Add Link", color = MLockerColors.Accent, fontSize = 12.sp)
                        }
                    }

                    if (sources.isEmpty()) {
                        Text("No links attached yet. Add a streaming, reader, or store link.", color = MLockerColors.TextMuted, fontSize = 12.sp)
                    } else {
                        for (src in sources) {
                            SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(src.name, color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                            Text(src.normalizedDomain, color = MLockerColors.TextMuted, fontSize = 11.sp, fontFamily = MonoFamily)
                                        }
                                        IconButton(onClick = { onDeleteSource(src.id) }) {
                                            Icon(Icons.Default.DeleteOutline, contentDescription = "Remove link", tint = MLockerColors.StatusDropped)
                                        }
                                    }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Button(
                                            onClick = { onOpenReader(item.id, src.id, src.url) },
                                            colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                            modifier = Modifier.weight(1f),
                                        ) {
                                            Icon(Icons.Default.MenuBook, contentDescription = null, tint = MLockerColors.AccentContrast, modifier = Modifier.size(15.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text("Read & Track", color = MLockerColors.AccentContrast, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                        }
                                        OutlinedButton(
                                            onClick = { onLaunchTrackedCustomTab(context, item.id, item.title, src.id, src.url) },
                                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                        ) {
                                            Icon(Icons.Default.Timer, contentDescription = "Browser stopwatch", tint = MLockerColors.Accent, modifier = Modifier.size(15.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text("Browser", color = MLockerColors.TextMain, fontSize = 11.sp)
                                        }
                                        IconButton(
                                            onClick = { onLaunchUrl(context, src.url) },
                                            modifier = Modifier.size(36.dp),
                                        ) {
                                            Icon(Icons.Default.OpenInBrowser, contentDescription = "Open without tracking", tint = MLockerColors.TextSecondary, modifier = Modifier.size(18.dp))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Session Engine & Manual Logging
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column {
                            Text("Active Sessions", color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                            Text(
                                "${formatDuration(totalObservedSec)} observed · ${sealedSessions.size} session(s)",
                                color = MLockerColors.TextMuted,
                                fontSize = 11.sp,
                                fontFamily = MonoFamily,
                            )
                        }
                        TextButton(onClick = { showManualSessionDialog = true }) {
                            Text("+ Log Manual", color = MLockerColors.Accent, fontSize = 12.sp)
                        }
                    }

                    if (runningForThis != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = formatDuration(runningForThis.activeSeconds),
                                color = MLockerColors.Accent,
                                fontFamily = MonoFamily,
                                fontSize = 18.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedButton(
                                onClick = {
                                    onPauseResumeSession(runningForThis.id, runningForThis.status == "active")
                                }
                            ) {
                                Text(if (runningForThis.status == "active") "Pause" else "Resume", color = MLockerColors.TextMain, fontSize = 12.sp)
                            }
                            Button(
                                onClick = { onStopSession(runningForThis.id, false) },
                                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                            ) {
                                Text("Save", color = MLockerColors.AccentContrast, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    } else if (item.status == MediaStatus.COMPLETED.wire) {
                        Text(
                            "Marked Completed — automatic tracking is off. Change status to track again, or log a manual session.",
                            color = MLockerColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                    } else {
                        Button(
                            onClick = { onStartSession(item.id, sources.firstOrNull()?.id) },
                            colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.BgElevated),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Icon(Icons.Default.PlayArrow, contentDescription = null, tint = MLockerColors.Accent)
                            Spacer(Modifier.width(6.dp))
                            Text("Start Focus Session Timer", color = MLockerColors.TextMain)
                        }
                    }
                }
            }
        }

        items(sealedSessions, key = { it.id }) { s ->
            val fmt = remember { SimpleDateFormat("MMM d, HH:mm", Locale.getDefault()) }
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "${formatDuration(s.activeSeconds)} · ${s.sourceType}",
                            color = MLockerColors.TextMain,
                            fontFamily = MonoFamily,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(fmt.format(Date(s.startedAtMs)), color = MLockerColors.TextMuted, fontSize = 11.sp)
                        s.notes?.let {
                            Text(it, color = MLockerColors.TextSecondary, fontSize = 12.sp)
                        }
                    }
                    IconButton(onClick = { onDeleteSession(s.id) }) {
                        Icon(Icons.Default.DeleteOutline, contentDescription = "Delete session", tint = MLockerColors.TextMuted, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }

        // v4.0 Title-Unit-Event History Section
        item {
            MediaHistorySection(
                item = item,
                mediaType = mediaType,
                providerRefs = providerRefs,
                units = units,
                events = mediaEvents,
                onGenerateUnits = onGenerateUnits,
                onRecordEvent = onRecordMediaEvent,
                onDeleteEvent = onDeleteMediaEvent,
                onStartRepeatCycle = onStartRepeatCycle,
                onAddProviderRef = onAddProviderRef,
                onDeleteProviderRef = onDeleteProviderRef,
            )
        }
    }

    if (showDeleteConfirm) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Delete \"${item.title}\"?", color = MLockerColors.TextMain) },
            text = { Text("This deletes the item, its links, and its sessions across your synced devices.", color = MLockerColors.TextSecondary) },
            confirmButton = {
                Button(
                    onClick = {
                        showDeleteConfirm = false
                        onDelete(item.id)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.StatusDropped),
                ) {
                    Text("Delete", color = MLockerColors.TextMain)
                }
            },
            dismissButton = { TextButton(onClick = { showDeleteConfirm = false }) { Text("Cancel") } },
        )
    }

    if (showAddSourceDialog) {
        var name by remember { mutableStateOf("") }
        var url by remember { mutableStateOf("") }
        var sourceType by remember { mutableStateOf(SourceType.STREAM) }
        val validUrl = DomainValidators.isValidSourceUrl(url)
        AlertDialog(
            onDismissRequest = { showAddSourceDialog = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Add External Source", color = MLockerColors.TextMain) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Label (e.g. Crunchyroll, MangaDex)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(
                        value = url,
                        onValueChange = { url = it },
                        label = { Text("HTTPS URL") },
                        isError = url.isNotBlank() && !validUrl,
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        for (st in SourceType.entries) {
                            FilterChip(selected = sourceType == st, onClick = { sourceType = st }, label = { Text(st.label, fontSize = 11.sp) })
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = name.trim().isNotEmpty() && validUrl,
                    onClick = {
                        onAddSource(item.id, name, url, sourceType)
                        showAddSourceDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Text("Save Link", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = { TextButton(onClick = { showAddSourceDialog = false }) { Text("Cancel") } },
        )
    }

    if (showManualSessionDialog) {
        var minutesStr by remember { mutableStateOf("30") }
        var notes by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showManualSessionDialog = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Log Manual Session", color = MLockerColors.TextMain) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = minutesStr,
                        onValueChange = { minutesStr = it.filter(Char::isDigit).take(4) },
                        label = { Text("Minutes") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = notes,
                        onValueChange = { notes = it },
                        label = { Text("Notes (optional)") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                val mins = minutesStr.toIntOrNull() ?: 0
                Button(
                    enabled = mins in 1..1440,
                    onClick = {
                        onLogManualSession(item.id, mins, notes.ifBlank { null }, null)
                        showManualSessionDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Text("Log Session", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = { TextButton(onClick = { showManualSessionDialog = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun ProgressStepperRow(
    label: String,
    value: Int,
    total: Int?,
    onDecrement: () -> Unit,
    onIncrement: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column {
            Text(label, color = MLockerColors.TextSecondary, fontSize = 12.sp)
            Text(
                text = if (total != null && total > 0) "$value / $total" else "$value",
                color = MLockerColors.TextMain,
                fontFamily = MonoFamily,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilledTonalIconButton(onClick = onDecrement) {
                Icon(Icons.Default.Remove, contentDescription = "Decrease")
            }
            FilledTonalIconButton(onClick = onIncrement) {
                Icon(Icons.Default.Add, contentDescription = "Increase")
            }
        }
    }
}

@Composable
private fun MediaHistorySection(
    item: UserMediaEntity,
    mediaType: MediaType,
    providerRefs: List<MediaProviderRefEntity>,
    units: List<MediaUnitEntity>,
    events: List<MediaEventEntity>,
    onGenerateUnits: (String, Int, Int, Int?, List<String>?) -> Unit,
    onRecordEvent: (String, String?, Int, Double?, String?) -> Unit,
    onDeleteEvent: (String) -> Unit,
    onStartRepeatCycle: (String) -> Unit,
    onAddProviderRef: (String, String) -> Unit,
    onDeleteProviderRef: (String) -> Unit,
) {
    val unitKind = when (mediaType) {
        MediaType.ANIME, MediaType.TV -> "episode"
        MediaType.MANGA, MediaType.NOVEL -> "chapter"
        MediaType.GAME -> "milestone"
        MediaType.MOVIE -> "movie"
    }
    val pluralLabel = when (unitKind) {
        "episode" -> "Episodes"
        "chapter" -> "Chapters"
        "milestone" -> "Milestones"
        else -> "Viewings"
    }
    val repeatVerb = when (unitKind) {
        "episode", "movie" -> "Rewatch"
        "chapter" -> "Reread"
        else -> "Replay"
    }

    val summary = remember(units, events, item.repeatCount) {
        val base = MediaHistoryEngine.deriveTitleHistorySummary(
            units = units.map {
                MediaUnitSpec(it.id, it.userMediaId, it.kind, it.number, it.parentUnitId, it.name, it.releaseDateMs, it.durationMinutes)
            },
            events = events.map {
                MediaEventSpec(it.id, it.userMediaId, it.unitId, it.type, it.cycle, it.rating, it.progressValue, it.note, it.occurredAtMs, it.originDeviceId, it.deletedAtMs)
            },
        )
        val restartRepeat = events.filter { it.deletedAtMs == null && it.type == "restarted" }
            .maxOfOrNull { (it.cycle - 1).coerceAtLeast(0) } ?: 0
        base.copy(repeatCount = maxOf(base.repeatCount, restartRepeat, item.repeatCount))
    }

    val activeCycle = maxOf(summary.latestCycle, summary.repeatCount + 1)
    val trackableUnits = remember(units) { units.filter { it.kind != "season" && it.kind != "volume" } }
    val completionMap = remember(events) {
        val map = mutableMapOf<String, Pair<Boolean, Int>>()
        for (ev in events.sortedBy { it.occurredAtMs }) {
            val uid = ev.unitId ?: continue
            val prev = map[uid] ?: (false to 0)
            if (ev.type == "completed") map[uid] = true to (prev.second + 1)
            else if (ev.type == "uncompleted") map[uid] = false to prev.second
        }
        map
    }

    var seasonText by remember(item.id) { mutableStateOf("1") }
    var countText by remember(item.id) { mutableStateOf(if (unitKind == "episode") "12" else "10") }
    var milestoneText by remember(item.id) { mutableStateOf("") }
    var providerText by remember(item.id) { mutableStateOf("anilist") }
    var extIdText by remember(item.id) { mutableStateOf("") }
    val dateFmt = remember { SimpleDateFormat("MMM d", Locale.getDefault()) }

    SurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        "$pluralLabel & History" + if (summary.repeatCount > 0) " · ×${summary.repeatCount + 1}" else "",
                        color = MLockerColors.TextMain,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        "${summary.completedUniqueCount}/${summary.trackableUnitCount} done (${summary.completionPercent}%)" +
                            (summary.averageUnitRating?.let { " · Avg ★ $it" } ?: "") +
                            " · Cycle $activeCycle",
                        color = MLockerColors.TextMuted,
                        fontSize = 11.sp,
                    )
                }
                OutlinedButton(
                    onClick = { onStartRepeatCycle(repeatVerb) },
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                ) {
                    Icon(Icons.Default.Refresh, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(repeatVerb, color = MLockerColors.TextMain, fontSize = 12.sp)
                }
            }

            when (unitKind) {
                "milestone" -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = milestoneText,
                            onValueChange = { milestoneText = it },
                            placeholder = { Text("Add milestone", fontSize = 12.sp) },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                        )
                        Button(
                            onClick = {
                                val label = milestoneText.trim()
                                if (label.isNotEmpty()) {
                                    onGenerateUnits("milestone", 1, trackableUnits.size + 1, null, listOf(label))
                                    milestoneText = ""
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                        ) { Text("Add", fontSize = 12.sp) }
                    }
                    if (trackableUnits.isEmpty()) {
                        TextButton(onClick = {
                            onGenerateUnits("milestone", 4, 1, null, listOf("Main Story", "Side Quests", "DLC", "100%"))
                        }) {
                            Text("Add Standard Milestones", color = MLockerColors.Accent, fontSize = 12.sp)
                        }
                    }
                }
                "movie" -> {
                    OutlinedButton(onClick = { onRecordEvent("completed", null, activeCycle, null, "Watched movie (cycle $activeCycle)") }) {
                        Icon(Icons.Default.Check, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Log Viewing", color = MLockerColors.TextMain, fontSize = 12.sp)
                    }
                }
                else -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (unitKind == "episode") {
                            OutlinedTextField(
                                value = seasonText,
                                onValueChange = { seasonText = it.filter(Char::isDigit).take(3) },
                                label = { Text("Season", fontSize = 10.sp) },
                                singleLine = true,
                                modifier = Modifier.width(72.dp),
                            )
                        }
                        OutlinedTextField(
                            value = countText,
                            onValueChange = { countText = it.filter(Char::isDigit).take(3) },
                            label = { Text("Count", fontSize = 10.sp) },
                            singleLine = true,
                            modifier = Modifier.width(76.dp),
                        )
                        Button(
                            onClick = {
                                val count = (countText.toIntOrNull() ?: 1).coerceIn(1, 200)
                                val parentSeason = if (unitKind == "episode") (seasonText.toIntOrNull() ?: 1).coerceAtLeast(1) else null
                                onGenerateUnits(unitKind, count, 1, parentSeason, null)
                            },
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                        ) { Text("Add $pluralLabel", fontSize = 12.sp) }
                    }
                }
            }

            if (trackableUnits.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (unit in trackableUnits.take(36)) {
                        val st = completionMap[unit.id]
                        val done = st?.first == true
                        val cycleHits = st?.second ?: 0
                        val unitRating = summary.unitRatings[unit.id]
                        Surface(
                            onClick = { onRecordEvent(if (done) "uncompleted" else "completed", unit.id, activeCycle, null, null) },
                            shape = RoundedCornerShape(8.dp),
                            color = if (done) MLockerColors.Accent.copy(alpha = 0.14f) else MLockerAppearance.cardColor(MLockerColors.BgMain, elevated = false),
                            border = BorderStroke(1.dp, if (done) MLockerColors.Accent.copy(alpha = 0.45f) else MLockerColors.BorderSubtle),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                                    Icon(
                                        if (done) Icons.Default.CheckCircle else Icons.Default.RadioButtonUnchecked,
                                        contentDescription = null,
                                        tint = if (done) MLockerColors.Accent else MLockerColors.TextMuted,
                                        modifier = Modifier.size(16.dp),
                                    )
                                    Text(unit.name ?: "${unit.kind} ${unit.number}", color = MLockerColors.TextMain, fontSize = 12.sp)
                                    if (cycleHits > 1) {
                                        Text("×$cycleHits", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp)
                                    }
                                }
                                Text(
                                    unitRating?.let { "★ $it" } ?: "Tap",
                                    color = if (unitRating != null) MLockerColors.Accent else MLockerColors.TextMuted,
                                    fontFamily = MonoFamily,
                                    fontSize = 11.sp,
                                )
                            }
                        }
                    }
                }
            }

            HorizontalDivider(color = MLockerColors.BorderSubtle)
            Text("Provider References", color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            if (providerRefs.isNotEmpty()) {
                Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (ref in providerRefs) {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MLockerAppearance.cardColor(MLockerColors.BgMain, elevated = false),
                            border = BorderStroke(1.dp, if (ref.isPrimary) MLockerColors.Accent else MLockerColors.BorderSubtle),
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text("${ref.provider}:${ref.externalId}", color = MLockerColors.TextMain, fontFamily = MonoFamily, fontSize = 10.sp)
                                IconButton(onClick = { onDeleteProviderRef(ref.id) }, modifier = Modifier.size(16.dp)) {
                                    Icon(Icons.Default.Close, contentDescription = "Remove provider", tint = MLockerColors.TextMuted, modifier = Modifier.size(12.dp))
                                }
                            }
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = providerText,
                    onValueChange = { providerText = it },
                    label = { Text("Source", fontSize = 10.sp) },
                    singleLine = true,
                    modifier = Modifier.width(104.dp),
                )
                OutlinedTextField(
                    value = extIdText,
                    onValueChange = { extIdText = it },
                    label = { Text("External ID", fontSize = 10.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                OutlinedButton(
                    onClick = {
                        if (providerText.isNotBlank() && extIdText.isNotBlank()) {
                            onAddProviderRef(providerText.trim(), extIdText.trim())
                            extIdText = ""
                        }
                    },
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                ) { Text("Link", color = MLockerColors.TextMain, fontSize = 11.sp) }
            }

            if (events.isNotEmpty()) {
                HorizontalDivider(color = MLockerColors.BorderSubtle)
                Text("Recent Events (${events.size})", color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                for (ev in events.take(12)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "${ev.type.uppercase()} · cycle ${ev.cycle}" +
                                (ev.rating?.let { " · ★ $it" } ?: "") +
                                (ev.note?.let { " · $it" } ?: ""),
                            color = MLockerColors.TextSecondary,
                            fontSize = 11.sp,
                            modifier = Modifier.weight(1f),
                        )
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(dateFmt.format(Date(ev.occurredAtMs)), color = MLockerColors.TextMuted, fontFamily = MonoFamily, fontSize = 10.sp)
                            IconButton(onClick = { onDeleteEvent(ev.id) }, modifier = Modifier.size(24.dp)) {
                                Icon(Icons.Default.DeleteOutline, contentDescription = "Remove event", tint = MLockerColors.TextMuted, modifier = Modifier.size(14.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}
