package com.medialocker.app.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import android.view.ViewGroup
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.medialocker.app.BuildConfig
import com.medialocker.app.core.domain.EcosystemEngine
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.ReaderTrackingRules
import com.medialocker.app.data.update.AndroidReleaseInfo
import com.medialocker.app.data.update.AndroidUpdateChecker
import com.medialocker.app.data.update.UpdateCheckResult
import com.medialocker.app.ui.theme.MLockerBookmarkLogo
import kotlinx.coroutines.launch
import com.medialocker.app.data.db.ActivitySessionEntity
import com.medialocker.app.data.db.UserMediaEntity
import com.medialocker.app.data.sync.SyncUiState
import com.medialocker.app.data.tracking.AppUsageHelper
import com.medialocker.app.data.tracking.ApprovedAppLink
import com.medialocker.app.data.tracking.CustomThemeSpec
import com.medialocker.app.data.tracking.ServiceSessionStatus
import com.medialocker.app.data.tracking.TrackingSettingsState
import com.medialocker.app.ui.theme.*
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

@Composable
fun StatsScreen(
    allMedia: List<UserMediaEntity>,
    sealedSessions: List<ActivitySessionEntity>,
    achievementsEnabled: Boolean,
    onOpenExplore: () -> Unit,
    onOpenMedia: (String) -> Unit,
) {
    val total = allMedia.size
    val completed = allMedia.count { it.status == MediaStatus.COMPLETED.wire }
    val inProgress = allMedia.count { it.status == MediaStatus.IN_PROGRESS.wire }
    val rated = allMedia.mapNotNull { it.rating }.filter { it > 0.0 }
    val avgRating = if (rated.isNotEmpty()) String.format(Locale.US, "%.1f", rated.average()) else "—"
    val totalActiveSec = sealedSessions.sumOf { it.activeSeconds }
    val topRated = remember(allMedia) {
        allMedia.filter { (it.rating ?: 0.0) > 0.0 }.sortedByDescending { it.rating }.take(6)
    }
    val achievements = remember(allMedia, sealedSessions, achievementsEnabled) {
        if (achievementsEnabled) EcosystemEngine.evaluateAchievements(allMedia, sealedSessions) else null
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerColors.BgMain),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Text("Statistics", color = MLockerColors.TextMain, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }

        item {
            SurfaceCard(onClick = onOpenExplore, elevated = true, modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Taste, Discovery & Backlog", color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        Text("Open Taste DNA, 11 discovery modes, Backlog & Timeline", color = MLockerColors.TextMuted, fontSize = 11.sp)
                    }
                    Icon(Icons.Default.Explore, contentDescription = "Open Explore", tint = MLockerColors.Accent)
                }
            }
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StatTile("Total Titles", total.toString(), Modifier.weight(1f))
                StatTile("Completed", "$completed", Modifier.weight(1f))
            }
            Spacer(Modifier.height(10.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StatTile("In Progress", inProgress.toString(), Modifier.weight(1f))
                StatTile("Avg Rating", avgRating, Modifier.weight(1f))
            }
            Spacer(Modifier.height(10.dp))
            StatTile("Observed Activity Time", formatDuration(totalActiveSec), Modifier.fillMaxWidth())
        }

        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("By Category", color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    for (t in MediaType.entries) {
                        val count = allMedia.count { it.mediaType == t.wire }
                        val frac = if (total > 0) count.toFloat() / total.toFloat() else 0f
                        val cColor = categoryColor(t.wire)
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Box(modifier = Modifier.size(7.dp).background(cColor, RoundedCornerShape(4.dp)))
                                    Text(t.label, color = MLockerColors.TextSecondary, fontSize = 12.sp)
                                }
                                Text(count.toString(), color = MLockerColors.TextMain, fontFamily = MonoFamily, fontSize = 12.sp)
                            }
                            LinearProgressIndicator(
                                progress = { frac },
                                color = cColor,
                                trackColor = MLockerColors.BorderSubtle,
                                modifier = Modifier.fillMaxWidth().height(5.dp),
                            )
                        }
                    }
                }
            }
        }

        if (achievements != null) {
            item {
                SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("ACHIEVEMENTS & LEVEL", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                            Text("Lvl ${achievements.level} · ${achievements.xp} XP", color = MLockerColors.TextMain, fontFamily = MonoFamily, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                        Text("${achievements.unlockedCount} / ${achievements.achievements.size} unlocked", color = MLockerColors.TextMuted, fontSize = 11.sp)
                        for (ach in achievements.achievements) {
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(
                                        ach.name,
                                        color = if (ach.unlocked) MLockerColors.Accent else MLockerColors.TextSecondary,
                                        fontSize = 12.sp,
                                        fontWeight = if (ach.unlocked) FontWeight.SemiBold else FontWeight.Normal,
                                    )
                                    Text("${ach.current}/${ach.target}", color = MLockerColors.TextMuted, fontFamily = MonoFamily, fontSize = 11.sp)
                                }
                                LinearProgressIndicator(
                                    progress = { (ach.current.toFloat() / ach.target.coerceAtLeast(1).toFloat()).coerceIn(0f, 1f) },
                                    color = if (ach.unlocked) MLockerColors.StatusCompleted else MLockerColors.Accent,
                                    trackColor = MLockerColors.BorderSubtle,
                                    modifier = Modifier.fillMaxWidth().height(4.dp),
                                )
                            }
                        }
                    }
                }
            }
        }

        if (topRated.isNotEmpty()) {
            item {
                Text("Top-Rated", color = MLockerColors.TextMain, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            }
            items(topRated, key = { it.id }) { m ->
                SurfaceCard(onClick = { onOpenMedia(m.id) }, modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(m.title, color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            Text(MediaType.fromWire(m.mediaType).label, color = MLockerColors.TextMuted, fontSize = 11.sp)
                        }
                        Text(
                            "★ ${m.rating}",
                            color = MLockerColors.Accent,
                            fontFamily = MonoFamily,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun StatTile(label: String, value: String, modifier: Modifier = Modifier) {
    SurfaceCard(modifier = modifier) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(label, color = MLockerColors.TextMuted, fontSize = 11.sp)
            Spacer(Modifier.height(4.dp))
            Text(value, color = MLockerColors.TextMain, fontFamily = MonoFamily, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
fun SettingsScreen(
    syncState: SyncUiState,
    pendingCount: Int,
    trackingSettings: TrackingSettingsState,
    serviceStatus: ServiceSessionStatus,
    allMedia: List<UserMediaEntity>,
    onBack: () -> Unit,
    onPairFromQr: (String) -> Unit,
    onPairManual: (String, String, String) -> Unit,
    onSyncNow: () -> Unit,
    onPickSyncFolder: () -> Unit,
    onClearSyncFolder: () -> Unit,
    onSetCustomLanHost: (String) -> Unit,
    onDisconnect: () -> Unit,
    onExportZip: () -> Unit,
    onImportZip: () -> Unit,
    onSetIdleCutoff: (Int) -> Unit,
    onSetKeepScreenOn: (Boolean) -> Unit,
    onSetBlockOffDomain: (Boolean) -> Unit,
    onSetAchievementsEnabled: (Boolean) -> Unit,
    onSetThemePalette: (String) -> Unit,
    onSaveCustomTheme: (CustomThemeSpec) -> Unit,
    onUpsertApprovedApp: (ApprovedAppLink) -> Unit,
    onRemoveApprovedApp: (String) -> Unit,
    onStartAppUsageTracking: (String, String, String, String) -> Unit,
    onStopForegroundTracking: () -> Unit,
) {
    val context = LocalContext.current
    var showScanner by remember { mutableStateOf(false) }
    var showManualPair by remember { mutableStateOf(false) }
    var showCustomHostDialog by remember { mutableStateOf(false) }
    var showAddAppDialog by remember { mutableStateOf(false) }
    var startUsageTarget by remember { mutableStateOf<ApprovedAppLink?>(null) }
    val usageAccessGranted = remember { mutableStateOf(AppUsageHelper.hasUsageAccess(context)) }
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val obs = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
                usageAccessGranted.value = AppUsageHelper.hasUsageAccess(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(obs)
        onDispose { lifecycleOwner.lifecycle.removeObserver(obs) }
    }

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) showScanner = true
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerColors.BgMain),
        contentPadding = PaddingValues(14.dp, 8.dp, 14.dp, 32.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = MLockerColors.TextMain)
                }
                Text("Settings & Local Sync", color = MLockerColors.TextMain, fontSize = 19.sp, fontWeight = FontWeight.Bold)
            }
        }

        // Customization (5 Color Palettes)
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("CUSTOMIZATION", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text("Choose a warm, poster-first color palette (70–25–5 rule).", color = MLockerColors.TextSecondary, fontSize = 12.sp)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (palette in MLOCKER_PALETTES) {
                            val active = trackingSettings.themePaletteId == palette.id
                            Surface(
                                onClick = { onSetThemePalette(palette.id) },
                                shape = RoundedCornerShape(8.dp),
                                color = if (active) MLockerColors.BgElevated else MLockerColors.BgMain,
                                border = BorderStroke(1.dp, if (active) palette.accent else MLockerColors.BorderSubtle),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    MLockerBookmarkLogo(
                                        modifier = Modifier.size(28.dp),
                                        accentColor = palette.accent,
                                        bgColor = palette.bgNav,
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                        Box(modifier = Modifier.size(16.dp).background(palette.bgMain, RoundedCornerShape(4.dp)))
                                        Box(modifier = Modifier.size(16.dp).background(palette.bgSubtle, RoundedCornerShape(4.dp)))
                                        Box(modifier = Modifier.size(16.dp).background(palette.accent, RoundedCornerShape(4.dp)))
                                    }
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(palette.name, color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                        Text(palette.tagline, color = MLockerColors.TextMuted, fontSize = 11.sp)
                                    }
                                    if (active) {
                                        Icon(Icons.Default.CheckCircle, contentDescription = "Selected", tint = palette.accent, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                    }
                    var showCustomThemeDialog by remember { mutableStateOf(false) }
                    val customActive = trackingSettings.themePaletteId == "custom"
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        OutlinedButton(onClick = { showCustomThemeDialog = true }) {
                            Icon(Icons.Default.Palette, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(if (customActive) "Edit Custom Theme" else "Create Custom Theme", color = MLockerColors.TextMain, fontSize = 12.sp)
                        }
                        if (customActive) {
                            Icon(Icons.Default.CheckCircle, contentDescription = "Custom active", tint = MLockerColors.Accent, modifier = Modifier.size(18.dp))
                        }
                    }
                    if (showCustomThemeDialog) {
                        var bgHex by remember { mutableStateOf(trackingSettings.customTheme.bgMainHex) }
                        var cardHex by remember { mutableStateOf(trackingSettings.customTheme.bgSubtleHex) }
                        var accentHex by remember { mutableStateOf(trackingSettings.customTheme.accentHex) }
                        var textHex by remember { mutableStateOf(trackingSettings.customTheme.textMainHex) }
                        AlertDialog(
                            onDismissRequest = { showCustomThemeDialog = false },
                            containerColor = MLockerColors.BgElevated,
                            title = { Text("Custom Theme (Hex)", color = MLockerColors.TextMain) },
                            text = {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(value = bgHex, onValueChange = { bgHex = it.take(7) }, label = { Text("Background (#RRGGBB)") }, singleLine = true)
                                    OutlinedTextField(value = cardHex, onValueChange = { cardHex = it.take(7) }, label = { Text("Card (#RRGGBB)") }, singleLine = true)
                                    OutlinedTextField(value = accentHex, onValueChange = { accentHex = it.take(7) }, label = { Text("Accent (#RRGGBB)") }, singleLine = true)
                                    OutlinedTextField(value = textHex, onValueChange = { textHex = it.take(7) }, label = { Text("Text (#RRGGBB)") }, singleLine = true)
                                }
                            },
                            confirmButton = {
                                Button(
                                    onClick = {
                                        onSaveCustomTheme(CustomThemeSpec(bgHex.trim(), cardHex.trim(), accentHex.trim(), textHex.trim()))
                                        showCustomThemeDialog = false
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                ) {
                                    Text("Apply", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                                }
                            },
                            dismissButton = {
                                TextButton(onClick = { showCustomThemeDialog = false }) { Text("Cancel") }
                            },
                        )
                    }
                }
            }
        }

        // Sync Card (1 + 2 Hybrid)
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("DESKTOP SYNC (ZERO CLOUD)", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)

                    if (!syncState.paired) {
                        Text(
                            "Open MLocker Desktop → Settings → Mobile sync → Pair Android Phone, then scan the QR code.",
                            color = MLockerColors.TextSecondary,
                            fontSize = 13.sp,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                                        PackageManager.PERMISSION_GRANTED
                                    if (granted) showScanner = true
                                    else cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                modifier = Modifier.weight(1f),
                            ) {
                                Icon(Icons.Default.QrCodeScanner, contentDescription = null, tint = MLockerColors.AccentContrast, modifier = Modifier.size(17.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Scan Desktop QR", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                            }
                            OutlinedButton(onClick = { showManualPair = true }) {
                                Text("Manual", color = MLockerColors.TextMain)
                            }
                        }
                    } else {
                        val fmt = remember { SimpleDateFormat("MMM d, HH:mm", Locale.getDefault()) }
                        Text(
                            text = "${syncState.desktopName ?: "Desktop"} · ${syncState.accountEmail ?: "Account"}",
                            color = MLockerColors.TextMain,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = buildString {
                                append(if (syncState.activeLanHost != null) "LAN Connected: ${syncState.activeLanHost}" else "LAN Standby")
                                append(" · Pending: $pendingCount")
                                syncState.lastSyncAtMs?.let { append(" · Last: ${fmt.format(Date(it))}") }
                            },
                            color = MLockerColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                        syncState.clockSkewSeconds?.let { skew ->
                            Text(
                                "Warning: Device clocks differ by ${skew}s. Enable automatic date & time.",
                                color = MLockerColors.StatusOnHold,
                                fontSize = 12.sp,
                            )
                        }
                        syncState.lastError?.let { err ->
                            Text(err, color = MLockerColors.StatusDropped, fontSize = 12.sp)
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = onSyncNow,
                                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                            ) {
                                Icon(Icons.Default.Sync, contentDescription = null, tint = MLockerColors.AccentContrast, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Sync Now", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                            }
                            OutlinedButton(onClick = { showCustomHostDialog = true }) {
                                Text("LAN Host", color = MLockerColors.TextMain, fontSize = 12.sp)
                            }
                            TextButton(onClick = onDisconnect) {
                                Text("Unpair", color = MLockerColors.StatusDropped, fontSize = 12.sp)
                            }
                        }

                        HorizontalDivider(color = MLockerColors.BorderSubtle)
                        Text("Syncthing / Shared Sync Folder (Option 2)", color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        Text(
                            "Select the Syncthing folder shared with Desktop to keep edits flowing automatically even when offline from home Wi-Fi.",
                            color = MLockerColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = onPickSyncFolder) {
                                Icon(Icons.Default.FolderOpen, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(if (syncState.folderConfigured) "Change Folder" else "Choose Folder", color = MLockerColors.TextMain)
                            }
                            if (syncState.folderConfigured) {
                                TextButton(onClick = onClearSyncFolder) {
                                    Text("Clear", color = MLockerColors.TextMuted)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Reading & Tracking (Options 1, 2, 3)
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("READING & TRACKING", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)

                    Text("In-App Reader Idle Timeout", color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (sec in ReaderTrackingRules.IDLE_CUTOFF_CHOICES) {
                            FilterChip(
                                selected = trackingSettings.readerIdleCutoffSeconds == sec,
                                onClick = { onSetIdleCutoff(sec) },
                                label = { Text("${sec}s", fontSize = 12.sp) },
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Keep screen awake in reader", color = MLockerColors.TextMain, fontSize = 13.sp)
                            Text("Only while actively reading and unpaused", color = MLockerColors.TextMuted, fontSize = 11.sp)
                        }
                        Switch(checked = trackingSettings.keepScreenOnInReader, onCheckedChange = onSetKeepScreenOn)
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Block off-site redirects", color = MLockerColors.TextMain, fontSize = 13.sp)
                            Text("Prevents popup tabs from leaving the saved domain", color = MLockerColors.TextMuted, fontSize = 11.sp)
                        }
                        Switch(checked = trackingSettings.blockOffDomainRedirects, onCheckedChange = onSetBlockOffDomain)
                    }

                    HorizontalDivider(color = MLockerColors.BorderSubtle)
                    Text("Native App Usage Tracking (Option 3)", color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        "Optional: detects only which approved app is in the foreground and whether the screen is on. Never reads screen contents or history.",
                        color = MLockerColors.TextSecondary,
                        fontSize = 12.sp,
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedButton(onClick = { AppUsageHelper.openUsageAccessSettings(context) }) {
                            Icon(
                                if (usageAccessGranted.value) Icons.Default.CheckCircle else Icons.Default.Security,
                                contentDescription = null,
                                tint = if (usageAccessGranted.value) MLockerColors.StatusCompleted else MLockerColors.StatusOnHold,
                                modifier = Modifier.size(16.dp),
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                if (usageAccessGranted.value) "Usage Access On" else "Grant Usage Access",
                                color = MLockerColors.TextMain,
                                fontSize = 12.sp,
                            )
                        }
                        TextButton(onClick = { showAddAppDialog = true }) {
                            Text("+ Add App", color = MLockerColors.Accent, fontSize = 12.sp)
                        }
                    }

                    if (serviceStatus.running) {
                        SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${serviceStatus.mode.label}: ${serviceStatus.mediaTitle}", color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    Text("${formatDuration(serviceStatus.activeSeconds)} observed", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp)
                                }
                                TextButton(onClick = onStopForegroundTracking) {
                                    Text("Stop", color = MLockerColors.StatusDropped)
                                }
                            }
                        }
                    }

                    for (app in trackingSettings.approvedApps) {
                        SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(app.label, color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                    Text(app.packageName, color = MLockerColors.TextMuted, fontSize = 10.sp, fontFamily = MonoFamily)
                                }
                                Row {
                                    TextButton(
                                        enabled = usageAccessGranted.value && allMedia.isNotEmpty(),
                                        onClick = { startUsageTarget = app },
                                    ) {
                                        Text("Track", color = MLockerColors.Accent, fontSize = 12.sp)
                                    }
                                    IconButton(onClick = { onRemoveApprovedApp(app.packageName) }) {
                                        Icon(Icons.Default.DeleteOutline, contentDescription = "Remove app", tint = MLockerColors.TextMuted, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Optional Ecosystem Features
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("OPTIONAL ECOSYSTEM FEATURES", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Achievements & Leveling", color = MLockerColors.TextMain, fontSize = 13.sp)
                            Text("Show optional XP and milestones inside Statistics", color = MLockerColors.TextMuted, fontSize = 11.sp)
                        }
                        Switch(checked = trackingSettings.achievementsEnabled, onCheckedChange = onSetAchievementsEnabled)
                    }
                }
            }
        }

        // App Updates (GitHub Releases self-updater)
        item {
            val scope = rememberCoroutineScope()
            var checkingUpdate by remember { mutableStateOf(false) }
            var updateStatus by remember { mutableStateOf("Installed version: v${BuildConfig.VERSION_NAME}") }
            var availableRelease by remember { mutableStateOf<AndroidReleaseInfo?>(null) }
            var downloadProgress by remember { mutableStateOf<Int?>(null) }

            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("APP UPDATES", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text(updateStatus, color = MLockerColors.TextSecondary, fontSize = 12.sp)
                    downloadProgress?.let { pct ->
                        LinearProgressIndicator(
                            progress = { pct / 100f },
                            color = MLockerColors.Accent,
                            trackColor = MLockerColors.BorderSubtle,
                            modifier = Modifier.fillMaxWidth().height(5.dp),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            enabled = !checkingUpdate && downloadProgress == null,
                            onClick = {
                                checkingUpdate = true
                                updateStatus = "Checking GitHub Releases…"
                                scope.launch {
                                    when (val res = AndroidUpdateChecker.checkLatest()) {
                                        is UpdateCheckResult.UpToDate -> {
                                            availableRelease = null
                                            updateStatus = "You're up to date (v${BuildConfig.VERSION_NAME})."
                                        }
                                        is UpdateCheckResult.Available -> {
                                            availableRelease = res.release
                                            updateStatus = "Update available: ${res.release.tagName}"
                                        }
                                        is UpdateCheckResult.Error -> {
                                            updateStatus = res.message
                                        }
                                    }
                                    checkingUpdate = false
                                }
                            },
                        ) {
                            Text(if (checkingUpdate) "Checking…" else "Check for Updates", color = MLockerColors.TextMain, fontSize = 12.sp)
                        }
                        availableRelease?.let { rel ->
                            Button(
                                enabled = downloadProgress == null,
                                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                onClick = {
                                    downloadProgress = 0
                                    updateStatus = "Downloading ${rel.tagName}…"
                                    scope.launch {
                                        val dl = AndroidUpdateChecker.downloadAndInstall(context, rel) { pct ->
                                            downloadProgress = pct
                                        }
                                        downloadProgress = null
                                        updateStatus = if (dl.isSuccess) {
                                            "Opening installer for ${rel.tagName}…"
                                        } else {
                                            dl.exceptionOrNull()?.message ?: "Update download failed"
                                        }
                                    }
                                },
                            ) {
                                Text("Install ${rel.tagName}", color = MLockerColors.AccentContrast, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }

        // Portable Zip Backup
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("PORTABLE BACKUP (.ZIP)", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        "Export or import an MLocker v1 .zip archive compatible with Desktop.",
                        color = MLockerColors.TextSecondary,
                        fontSize = 12.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = onExportZip, modifier = Modifier.weight(1f)) {
                            Icon(Icons.Default.Download, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Export .zip", color = MLockerColors.TextMain)
                        }
                        OutlinedButton(onClick = onImportZip, modifier = Modifier.weight(1f)) {
                            Icon(Icons.Default.Upload, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Import .zip", color = MLockerColors.TextMain)
                        }
                    }
                }
            }
        }
    }

    if (showScanner) {
        QrScannerDialog(
            onDismiss = { showScanner = false },
            onScanned = { raw ->
                showScanner = false
                onPairFromQr(raw)
            },
        )
    }

    if (showManualPair) {
        var addrs by remember { mutableStateOf("192.168.1.100:47832") }
        var pin by remember { mutableStateOf("sha256/") }
        var code by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showManualPair = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Manual Pairing", color = MLockerColors.TextMain) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = addrs, onValueChange = { addrs = it }, label = { Text("LAN IP:Port") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = code, onValueChange = { code = it }, label = { Text("Pairing Code (XXXX-XXXX)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = pin, onValueChange = { pin = it }, label = { Text("TLS SPKI Pin (sha256/...)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(
                    enabled = addrs.isNotBlank() && code.isNotBlank() && pin.startsWith("sha256/"),
                    onClick = {
                        showManualPair = false
                        onPairManual(addrs, pin, code)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Text("Connect", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = { TextButton(onClick = { showManualPair = false }) { Text("Cancel") } },
        )
    }

    if (showCustomHostDialog) {
        var host by remember { mutableStateOf(syncState.lanAddrs.firstOrNull() ?: "") }
        AlertDialog(
            onDismissRequest = { showCustomHostDialog = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Add Tailscale / Custom Host", color = MLockerColors.TextMain) },
            text = {
                OutlinedTextField(
                    value = host,
                    onValueChange = { host = it },
                    label = { Text("host:port (e.g. 100.64.0.5:47832)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                Button(
                    enabled = host.contains(":"),
                    onClick = {
                        showCustomHostDialog = false
                        onSetCustomLanHost(host)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Text("Save", color = MLockerColors.AccentContrast)
                }
            },
            dismissButton = { TextButton(onClick = { showCustomHostDialog = false }) { Text("Cancel") } },
        )
    }

    if (showAddAppDialog) {
        val installed = remember { AppUsageHelper.listLaunchableApps(context) }
        var manualPkg by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showAddAppDialog = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Approve Reader App", color = MLockerColors.TextMain) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        for (preset in ReaderTrackingRules.KNOWN_READER_APPS.take(6)) {
                            AssistChip(
                                onClick = {
                                    onUpsertApprovedApp(ApprovedAppLink(preset.packageName, preset.label))
                                    showAddAppDialog = false
                                },
                                label = { Text(preset.label, fontSize = 11.sp) },
                            )
                        }
                    }
                    OutlinedTextField(
                        value = manualPkg,
                        onValueChange = { manualPkg = it },
                        label = { Text("Or package name (e.g. app.mihon)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    LazyColumn(modifier = Modifier.heightIn(max = 180.dp)) {
                        items(installed.take(40), key = { it.packageName }) { app ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        onUpsertApprovedApp(ApprovedAppLink(app.packageName, app.label))
                                        showAddAppDialog = false
                                    }
                                    .padding(vertical = 6.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(app.label, color = MLockerColors.TextMain, fontSize = 13.sp, modifier = Modifier.weight(1f))
                                Text("Add", color = MLockerColors.Accent, fontSize = 12.sp)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = manualPkg.contains("."),
                    onClick = {
                        onUpsertApprovedApp(ApprovedAppLink(manualPkg.trim(), manualPkg.trim()))
                        showAddAppDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Text("Add Package", color = MLockerColors.AccentContrast)
                }
            },
            dismissButton = { TextButton(onClick = { showAddAppDialog = false }) { Text("Cancel") } },
        )
    }

    startUsageTarget?.let { targetApp ->
        AlertDialog(
            onDismissRequest = { startUsageTarget = null },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Track ${targetApp.label} for…", color = MLockerColors.TextMain) },
            text = {
                LazyColumn(modifier = Modifier.heightIn(max = 260.dp)) {
                    items(allMedia.take(40), key = { it.id }) { m ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    onStartAppUsageTracking(m.id, m.title, targetApp.packageName, targetApp.label)
                                    startUsageTarget = null
                                }
                                .padding(vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(m.title, color = MLockerColors.TextMain, fontSize = 13.sp, modifier = Modifier.weight(1f))
                            Text(MediaType.fromWire(m.mediaType).label, color = MLockerColors.TextMuted, fontSize = 11.sp)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { startUsageTarget = null }) { Text("Cancel") }
            },
        )
    }
}

@OptIn(ExperimentalGetImage::class)
@Composable
fun QrScannerDialog(
    onDismiss: () -> Unit,
    onScanned: (String) -> Unit,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val executor = remember { Executors.newSingleThreadExecutor() }
    var delivered by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        onDispose { executor.shutdown() }
    }

    Dialog(onDismissRequest = onDismiss) {
        SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Scan Desktop Pairing QR", color = MLockerColors.TextMain, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(300.dp),
                ) {
                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { ctx ->
                            val previewView = PreviewView(ctx).apply {
                                layoutParams = ViewGroup.LayoutParams(
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                )
                            }
                            val cameraProviderFuture = ProcessCameraProvider.getInstance(ctx)
                            cameraProviderFuture.addListener({
                                val cameraProvider = cameraProviderFuture.get()
                                val preview = Preview.Builder().build().also {
                                    it.setSurfaceProvider(previewView.surfaceProvider)
                                }
                                val scanner = BarcodeScanning.getClient()
                                val analysis = ImageAnalysis.Builder()
                                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                    .build()
                                    .also { imageAnalysis ->
                                        imageAnalysis.setAnalyzer(executor) { imageProxy ->
                                            val mediaImage = imageProxy.image
                                            if (mediaImage != null && !delivered) {
                                                val input = InputImage.fromMediaImage(
                                                    mediaImage,
                                                    imageProxy.imageInfo.rotationDegrees,
                                                )
                                                scanner.process(input)
                                                    .addOnSuccessListener { barcodes ->
                                                        val match = barcodes.firstOrNull {
                                                            it.format == Barcode.FORMAT_QR_CODE &&
                                                                it.rawValue?.startsWith("mlocker://pair/") == true
                                                        }?.rawValue
                                                        if (match != null && !delivered) {
                                                            delivered = true
                                                            onScanned(match)
                                                        }
                                                    }
                                                    .addOnCompleteListener { imageProxy.close() }
                                            } else {
                                                imageProxy.close()
                                            }
                                        }
                                    }
                                runCatching {
                                    cameraProvider.unbindAll()
                                    cameraProvider.bindToLifecycle(
                                        lifecycleOwner,
                                        CameraSelector.DEFAULT_BACK_CAMERA,
                                        preview,
                                        analysis,
                                    )
                                }
                            }, ContextCompat.getMainExecutor(ctx))
                            previewView
                        },
                    )
                }
                TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End)) {
                    Text("Cancel", color = MLockerColors.TextSecondary)
                }
            }
        }
    }
}
