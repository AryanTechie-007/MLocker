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
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.SourceType
import com.medialocker.app.data.db.ActivitySessionEntity
import com.medialocker.app.data.db.MediaSourceEntity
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
