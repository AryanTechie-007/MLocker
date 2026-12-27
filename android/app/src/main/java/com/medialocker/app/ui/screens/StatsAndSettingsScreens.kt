package com.medialocker.app.ui.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.OpenableColumns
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
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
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
import com.medialocker.app.core.domain.AnnualRecap
import com.medialocker.app.core.domain.AppearanceLogic
import com.medialocker.app.core.domain.BACKGROUND_TINT_SWATCHES
import com.medialocker.app.core.domain.DuplicateMatchGroup
import com.medialocker.app.core.domain.EcosystemEngine
import com.medialocker.app.core.domain.LocalProfileLogic
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.ReaderTrackingRules
import com.medialocker.app.core.domain.RecapMediaItem
import com.medialocker.app.core.domain.RecapSessionItem
import com.medialocker.app.data.backup.ImportPreviewResult
import com.medialocker.app.data.update.AndroidReleaseInfo
import com.medialocker.app.data.update.AndroidUpdateChecker
import com.medialocker.app.data.update.UpdateCheckResult
import com.medialocker.app.ui.theme.MLockerBookmarkLogo
import kotlinx.coroutines.launch
import com.medialocker.app.data.db.ActivitySessionEntity
import com.medialocker.app.data.db.UserMediaEntity
import com.medialocker.app.data.sync.SyncUiState
import com.medialocker.app.data.tracking.AppUsageHelper
import com.medialocker.app.data.tracking.AppearancePrefs
import com.medialocker.app.data.tracking.ApprovedAppLink
import com.medialocker.app.data.tracking.CustomThemeSpec
import com.medialocker.app.data.tracking.PosterCacheManager
import com.medialocker.app.data.tracking.PosterCacheStats
import com.medialocker.app.data.tracking.ServiceSessionStatus
import com.medialocker.app.data.tracking.TrackingSettingsState
import com.medialocker.app.ui.theme.*
import java.text.SimpleDateFormat
import java.util.Calendar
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
            .background(MLockerAppearance.screenBg(MLockerColors.BgMain)),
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
            AnnualRecapCard(allMedia = allMedia, sealedSessions = sealedSessions)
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
    importPreview: ImportPreviewResult? = null,
    onApplyImport: (String, Map<String, String>) -> Unit = { _, _ -> },
    onDismissImportPreview: () -> Unit = {},
    duplicateGroups: List<DuplicateMatchGroup> = emptyList(),
    onScanDuplicates: () -> Unit = {},
    onMergeDuplicates: (String, List<String>) -> Unit = { _, _ -> },
    onRefreshMetadata: (String, List<String>) -> Unit = { _, _ -> },
    onSetIdleCutoff: (Int) -> Unit,
    onSetKeepScreenOn: (Boolean) -> Unit,
    onSetBlockOffDomain: (Boolean) -> Unit,
    onSetAchievementsEnabled: (Boolean) -> Unit,
    onSetThemePalette: (String) -> Unit,
    onSaveCustomTheme: (CustomThemeSpec) -> Unit,
    onDeleteCustomTheme: (String) -> Unit,
    onUpdateAppearance: ((AppearancePrefs) -> AppearancePrefs) -> Unit,
    onPickBackgroundImage: (Uri, String?) -> Unit,
    onClearBackgroundImage: () -> Unit,
    onResetAppearance: () -> Unit,
    onUpsertApprovedApp: (ApprovedAppLink) -> Unit,
    onRemoveApprovedApp: (String) -> Unit,
    onStartAppUsageTracking: (String, String, String, String) -> Unit,
    onStopForegroundTracking: () -> Unit,
    onSetAppMode: (String) -> Unit = {},
    onUpdateLocalProfile: (String, String) -> Unit = { _, _ -> },
    onSetLocalPin: (String) -> Boolean = { false },
    onClearLocalPin: () -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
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

    val wallpaperPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            val displayName = runCatching {
                context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                    if (c.moveToFirst()) c.getString(0) else null
                }
            }.getOrNull()
            onPickBackgroundImage(uri, displayName)
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerAppearance.screenBg(MLockerColors.BgMain)),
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

        // App Mode & Standalone Local Profile (v5.7.0)
        item {
            var editName by remember(trackingSettings.localDisplayName) { mutableStateOf(trackingSettings.localDisplayName) }
            var editUser by remember(trackingSettings.localUsername) { mutableStateOf(trackingSettings.localUsername) }
            var newPin by remember { mutableStateOf("") }
            SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "APP MODE & LOCAL PROFILE",
                        color = MLockerColors.Accent,
                        fontFamily = MonoFamily,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        if (trackingSettings.appMode == LocalProfileLogic.MODE_STANDALONE)
                            "Running standalone on this phone — no laptop or cloud server needed. Switch to Companion anytime to pair Desktop."
                        else
                            "Running as Desktop Companion — pair below via QR code, LAN IP, or Syncthing folder. Switch to Standalone if you use MLocker phone-only.",
                        color = MLockerColors.TextSecondary,
                        fontSize = 12.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = trackingSettings.appMode == LocalProfileLogic.MODE_STANDALONE,
                            onClick = { onSetAppMode(LocalProfileLogic.MODE_STANDALONE) },
                            label = { Text("Standalone Phone", fontSize = 11.sp) },
                        )
                        FilterChip(
                            selected = trackingSettings.appMode != LocalProfileLogic.MODE_STANDALONE,
                            onClick = { onSetAppMode(LocalProfileLogic.MODE_COMPANION) },
                            label = { Text("Desktop Companion", fontSize = 11.sp) },
                        )
                    }
                    OutlinedTextField(
                        value = editName,
                        onValueChange = { editName = it },
                        label = { Text("Local Display Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = editUser,
                        onValueChange = { editUser = it },
                        label = { Text("@username (optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Button(
                        onClick = { onUpdateLocalProfile(editName, editUser) },
                        colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Save Local Profile", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                    }
                    HorizontalDivider(color = MLockerColors.BorderSubtle)
                    Text(
                        if (trackingSettings.hasPinLock) "App Lock PIN: Enabled (salted PBKDF2 hash)" else "App Lock PIN: Off (optional 4–8 digits)",
                        color = MLockerColors.TextSecondary,
                        fontSize = 11.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = newPin,
                            onValueChange = { if (it.length <= 8 && it.all { ch -> ch.isDigit() }) newPin = it },
                            label = { Text("New PIN (4–8 digits)") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedButton(
                            enabled = LocalProfileLogic.isValidPin(newPin),
                            onClick = {
                                if (onSetLocalPin(newPin)) newPin = ""
                            },
                        ) {
                            Text("Set PIN", fontSize = 12.sp, color = MLockerColors.Accent)
                        }
                    }
                    if (trackingSettings.hasPinLock) {
                        TextButton(onClick = onClearLocalPin) {
                            Text("Remove App Lock PIN", color = MLockerColors.StatusDropped, fontSize = 12.sp)
                        }
                    }
                }
            }
        }

        // Customization (Full Parity: 5 Palettes + Multi Custom Theme Builder + Wallpaper + Glassmorphism + Readable Text)
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("CUSTOMIZATION", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text("Choose a palette, build saved custom themes, or add a local wallpaper with frosted glassmorphism.", color = MLockerColors.TextSecondary, fontSize = 12.sp)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (palette in MLOCKER_PALETTES) {
                            val active = trackingSettings.themePaletteId == palette.id
                            Surface(
                                onClick = { onSetThemePalette(palette.id) },
                                shape = RoundedCornerShape(8.dp),
                                color = if (active) MLockerAppearance.cardColor(MLockerColors.BgElevated, elevated = true) else MLockerAppearance.cardColor(MLockerColors.BgMain, elevated = false),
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

                        // Saved Custom Themes (multiple named themes with Edit/Delete)
                        for (spec in trackingSettings.savedCustomThemes) {
                            val customPal = buildCustomPalette(
                                bgMainHex = spec.bgMainHex,
                                bgSubtleHex = spec.bgSubtleHex,
                                accentHex = spec.accentHex,
                                textMainHex = spec.textMainHex,
                                bgNavHex = spec.bgNavHex,
                                id = "custom:${spec.id}",
                                name = spec.name,
                            )
                            val active = trackingSettings.themePaletteId == "custom:${spec.id}"
                            var showEditThis by remember(spec.id) { mutableStateOf(false) }
                            Surface(
                                onClick = { onSetThemePalette("custom:${spec.id}") },
                                shape = RoundedCornerShape(8.dp),
                                color = if (active) MLockerAppearance.cardColor(MLockerColors.BgElevated, elevated = true) else MLockerAppearance.cardColor(MLockerColors.BgMain, elevated = false),
                                border = BorderStroke(1.dp, if (active) customPal.accent else MLockerColors.BorderSubtle),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    MLockerBookmarkLogo(
                                        modifier = Modifier.size(26.dp),
                                        accentColor = customPal.accent,
                                        bgColor = customPal.bgNav,
                                    )
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(spec.name, color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                        Text("CUSTOM", color = MLockerColors.TextMuted, fontFamily = MonoFamily, fontSize = 10.sp)
                                    }
                                    IconButton(onClick = { showEditThis = true }, modifier = Modifier.size(32.dp)) {
                                        Icon(Icons.Default.Edit, contentDescription = "Edit theme", tint = MLockerColors.TextSecondary, modifier = Modifier.size(16.dp))
                                    }
                                    IconButton(onClick = { onDeleteCustomTheme(spec.id) }, modifier = Modifier.size(32.dp)) {
                                        Icon(Icons.Default.DeleteOutline, contentDescription = "Delete theme", tint = MLockerColors.StatusDropped, modifier = Modifier.size(16.dp))
                                    }
                                    if (active) {
                                        Icon(Icons.Default.CheckCircle, contentDescription = "Selected", tint = customPal.accent, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                            if (showEditThis) {
                                CustomThemeEditorDialog(
                                    initial = spec,
                                    onDismiss = { showEditThis = false },
                                    onSave = { updated ->
                                        onSaveCustomTheme(updated)
                                        showEditThis = false
                                    },
                                )
                            }
                        }
                    }

                    var showNewCustomThemeDialog by remember { mutableStateOf(false) }
                    OutlinedButton(onClick = { showNewCustomThemeDialog = true }) {
                        Icon(Icons.Default.Add, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Create Your Own Theme", color = MLockerColors.TextMain, fontSize = 12.sp)
                    }
                    if (showNewCustomThemeDialog) {
                        CustomThemeEditorDialog(
                            initial = CustomThemeSpec(
                                id = System.currentTimeMillis().toString(),
                                name = "My Custom Theme",
                            ),
                            onDismiss = { showNewCustomThemeDialog = false },
                            onSave = { spec ->
                                onSaveCustomTheme(spec)
                                showNewCustomThemeDialog = false
                            },
                        )
                    }

                    // Background Image, Glassmorphism, Readable Text & 16 Tint Swatches
                    HorizontalDivider(color = MLockerColors.BorderSubtle)
                    val ap = trackingSettings.appearance
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Background Media & Glass Tint", color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            Text("Local image, animated GIF, or MP4/WebM video (up to 150 MB), frost blur, tint & glassmorphism.", color = MLockerColors.TextMuted, fontSize = 11.sp)
                        }
                        TextButton(onClick = onResetAppearance) {
                            Text("Reset", color = MLockerColors.TextSecondary, fontSize = 12.sp)
                        }
                    }

                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = MLockerAppearance.cardColor(MLockerColors.BgMain, elevated = false),
                        border = BorderStroke(1.dp, MLockerColors.BorderSubtle),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(
                                    if (!ap.backgroundImagePath.isNullOrBlank() && ap.mediaKind == "video") Icons.Default.Movie else Icons.Default.Image,
                                    contentDescription = null,
                                    tint = MLockerColors.Accent,
                                    modifier = Modifier.size(18.dp),
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Text("Background media", color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                                        if (!ap.backgroundImagePath.isNullOrBlank() && ap.mediaKind != "image") {
                                            Text(
                                                ap.mediaKind.uppercase(),
                                                color = MLockerColors.Accent,
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                modifier = Modifier
                                                    .background(MLockerColors.Accent.copy(alpha = 0.14f), RoundedCornerShape(999.dp))
                                                    .padding(horizontal = 6.dp, vertical = 1.dp),
                                            )
                                        }
                                    }
                                    Text(
                                        if (!ap.backgroundImagePath.isNullOrBlank()) ap.backgroundImageName ?: "Saved background"
                                        else "Images, GIFs, or MP4/WebM up to 150 MB",
                                        color = MLockerColors.TextMuted,
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                    )
                                }
                                OutlinedButton(
                                    onClick = { wallpaperPicker.launch(arrayOf("image/*", "video/mp4", "video/webm")) },
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                ) {
                                    Text("Browse", color = MLockerColors.TextMain, fontSize = 12.sp)
                                }
                                if (!ap.backgroundImagePath.isNullOrBlank()) {
                                    TextButton(onClick = onClearBackgroundImage, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp)) {
                                        Text("Clear", color = MLockerColors.StatusDropped, fontSize = 12.sp)
                                    }
                                }
                            }
                            if (!ap.backgroundImagePath.isNullOrBlank() && ap.mediaKind == "video") {
                                HorizontalDivider(color = MLockerColors.BorderSubtle)
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("Pause background video", color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                                        Text("Muted loop · pauses automatically when app is in background.", color = MLockerColors.TextMuted, fontSize = 10.sp)
                                    }
                                    Switch(
                                        checked = ap.videoPaused,
                                        onCheckedChange = { checked -> onUpdateAppearance { it.copy(videoPaused = checked) } },
                                    )
                                }
                            }
                        }
                    }

                    // Full Glassmorphism toggle + Readable text color
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = MLockerAppearance.cardColor(MLockerColors.BgMain, elevated = false),
                        border = BorderStroke(1.dp, MLockerColors.BorderSubtle),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("Full Glassmorphism Mode", color = MLockerColors.TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                    Text("Move bars, spotlight hero, and cards onto frosted glass.", color = MLockerColors.TextMuted, fontSize = 11.sp)
                                }
                                Switch(
                                    checked = ap.glassmorphism,
                                    onCheckedChange = { checked -> onUpdateAppearance { it.copy(glassmorphism = checked) } },
                                )
                            }

                            HorizontalDivider(color = MLockerColors.BorderSubtle)
                            Text("Readable text color", color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            val presets = listOf(
                                "theme" to "Theme",
                                "light" to "Light",
                                "dark" to "Dark",
                                "custom" to "Custom",
                            )
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                for ((id, label) in presets) {
                                    val selected = ap.textColorMode == id
                                    FilterChip(
                                        selected = selected,
                                        onClick = { onUpdateAppearance { it.copy(textColorMode = id) } },
                                        label = { Text(label, fontSize = 11.sp) },
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            }
                            if (ap.textColorMode == "custom") {
                                var customTextDraft by remember(ap.customTextHex) { mutableStateOf(ap.customTextHex) }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedTextField(
                                        value = customTextDraft,
                                        onValueChange = { raw ->
                                            customTextDraft = raw.take(7)
                                            if (AppearanceLogic.isValidHexColor(raw)) {
                                                onUpdateAppearance { it.copy(customTextHex = raw.uppercase()) }
                                            }
                                        },
                                        label = { Text("Text Hex (#RRGGBB)") },
                                        singleLine = true,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Box(
                                        modifier = Modifier
                                            .size(34.dp)
                                            .background(hexToColorOr(customTextDraft, Color(0xFFF8FAFC)), RoundedCornerShape(6.dp))
                                            .border(1.dp, MLockerColors.BorderStrong, RoundedCornerShape(6.dp)),
                                    )
                                }
                            }
                            // Live readability preview
                            val polarity = AppearanceLogic.resolveGlassPolarity(ap.textColorMode, ap.customTextHex)
                            val previewHex = AppearanceLogic.resolvePrimaryTextHex(ap.textColorMode, ap.customTextHex)
                            val previewPrimary = previewHex?.let { hexToColorOr(it, MLockerColors.TextMain) } ?: MLockerColors.TextMain
                            val previewBg = if (polarity == "light") Color(0xFFF8FAFC).copy(alpha = 0.72f) else Color(0xFF0E1016).copy(alpha = 0.58f)
                            val previewBorder = if (polarity == "light") Color(0xFF0F172A).copy(alpha = 0.16f) else Color.White.copy(alpha = 0.16f)
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(previewBg, RoundedCornerShape(8.dp))
                                    .border(1.dp, previewBorder, RoundedCornerShape(8.dp))
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Text("Preview Heading — Crisp & Readable", color = previewPrimary, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                                Text("Secondary metadata stays easy to read over your wallpaper.", color = previewPrimary.copy(alpha = 0.84f), fontSize = 11.sp)
                                Text("Polarity: ${if (polarity == "light") "Light pearl glass (dark ink)" else "Smoked dark glass (light ink)"}", color = previewPrimary.copy(alpha = 0.70f), fontSize = 10.sp)
                            }
                        }
                    }

                    // 16 Tint Swatches (4x4 grid) + Custom tint hex
                    Text("Background tint color", color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        for (rowSwatches in BACKGROUND_TINT_SWATCHES.chunked(4)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                for (swatch in rowSwatches) {
                                    val selected = ap.tintId == swatch.id
                                    val chipColor = swatch.hex?.let { hexToColorOr(it, Color.Gray) } ?: Color.Gray.copy(alpha = 0.28f)
                                    Column(
                                        modifier = Modifier
                                            .weight(1f)
                                            .border(
                                                width = 1.dp,
                                                color = if (selected) MLockerColors.Accent else Color.Transparent,
                                                shape = RoundedCornerShape(7.dp),
                                            )
                                            .background(
                                                if (selected) MLockerColors.AccentSoft else Color.Transparent,
                                                RoundedCornerShape(7.dp),
                                            )
                                            .clickable { onUpdateAppearance { it.copy(tintId = swatch.id) } }
                                            .padding(4.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.spacedBy(3.dp),
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height(24.dp)
                                                .background(chipColor, RoundedCornerShape(5.dp))
                                                .border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(5.dp)),
                                        )
                                        Text(swatch.label, color = if (selected) MLockerColors.TextMain else MLockerColors.TextSecondary, fontSize = 9.sp, maxLines = 1)
                                    }
                                }
                            }
                        }
                    }
                    var customTintDraft by remember(ap.customTintHex) { mutableStateOf(ap.customTintHex) }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = customTintDraft,
                            onValueChange = { raw ->
                                customTintDraft = raw.take(7)
                                if (AppearanceLogic.isValidHexColor(raw)) {
                                    onUpdateAppearance { it.copy(tintId = "custom", customTintHex = raw.uppercase()) }
                                }
                            },
                            label = { Text("Custom Tint (#RRGGBB)") },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                        )
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .background(hexToColorOr(customTintDraft, Color(0xFF6F217B)), RoundedCornerShape(6.dp))
                                .border(1.dp, MLockerColors.BorderStrong, RoundedCornerShape(6.dp))
                                .clickable { onUpdateAppearance { it.copy(tintId = "custom") } },
                        )
                    }

                    // 4 Frosted Glass Sliders
                    AppearanceSliderRow("Frost", "Blur behind glass (0 = clear)", ap.frost) { v ->
                        onUpdateAppearance { it.copy(frost = v) }
                    }
                    AppearanceSliderRow("Tint", "Color overlay strength", ap.tint) { v ->
                        onUpdateAppearance { it.copy(tint = v) }
                    }
                    AppearanceSliderRow("Colour saturation", "Vividness through the glass", ap.saturation) { v ->
                        onUpdateAppearance { it.copy(saturation = v) }
                    }
                    AppearanceSliderRow("Surface wash", "Glass tint opacity on cards & bars", ap.surfaceWash) { v ->
                        onUpdateAppearance { it.copy(surfaceWash = v) }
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

        // Duplicates & Cross-Provider Merge
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("DUPLICATES & CROSS-PROVIDER MERGE", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        "Scan for duplicate titles by name or shared provider ID, then merge while keeping progress, links, collections, units, and history.",
                        color = MLockerColors.TextSecondary,
                        fontSize = 12.sp,
                    )
                    OutlinedButton(onClick = onScanDuplicates) {
                        Icon(Icons.Default.FindReplace, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Scan Library", color = MLockerColors.TextMain, fontSize = 12.sp)
                    }
                    if (duplicateGroups.isNotEmpty()) {
                        for (group in duplicateGroups.take(10)) {
                            var keepId by remember(group.key) { mutableStateOf(group.suggestedPrimaryId) }
                            SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    val reasonText = when (group.matchReason) {
                                        "both" -> "Title + Provider ID"
                                        "provider_ref" -> "Shared ID: ${group.sharedProviderKeys.take(2).joinToString(", ")}"
                                        else -> "Matching title"
                                    }
                                    Text(
                                        "${MediaType.fromWire(group.mediaType).label} · ${group.items.size} matches · $reasonText",
                                        color = MLockerColors.Accent,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    for (entry in group.items) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth().clickable { keepId = entry.id },
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            RadioButton(selected = keepId == entry.id, onClick = { keepId = entry.id })
                                            Column(modifier = Modifier.weight(1f)) {
                                                Text(entry.title, color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                                Text(
                                                    "${entry.status.replace("_", " ")}${entry.rating?.let { " · ★$it" } ?: ""}${entry.year?.let { " · $it" } ?: ""}",
                                                    color = MLockerColors.TextMuted,
                                                    fontSize = 10.sp,
                                                )
                                            }
                                        }
                                    }
                                    Button(
                                        onClick = {
                                            val dupIds = group.items.map { it.id }.filter { it != keepId }
                                            onMergeDuplicates(keepId, dupIds)
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        Text("Merge into Selected", color = MLockerColors.AccentContrast, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Portable Zip Backup
        item {
            var refreshMode by remember { mutableStateOf("missing_only") }
            var selectedFields by remember { mutableStateOf(setOf("posterUrl", "year", "genres", "overview")) }
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("METADATA REFRESH MANAGER", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        "Re-fetch posters, year, genres, and overview for up to 25 titles at a time. Never overwrites ratings, reviews, progress, or history.",
                        color = MLockerColors.TextSecondary,
                        fontSize = 12.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(
                            selected = refreshMode == "missing_only",
                            onClick = { refreshMode = "missing_only" },
                            label = { Text("Fill missing", fontSize = 11.sp) },
                        )
                        FilterChip(
                            selected = refreshMode == "overwrite_selected",
                            onClick = { refreshMode = "overwrite_selected" },
                            label = { Text("Overwrite selected", fontSize = 11.sp) },
                        )
                    }
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        for ((key, label) in listOf("posterUrl" to "Poster", "year" to "Year", "genres" to "Genres", "overview" to "Overview")) {
                            val active = key in selectedFields
                            FilterChip(
                                selected = active,
                                onClick = {
                                    selectedFields = if (active && selectedFields.size > 1) selectedFields - key else selectedFields + key
                                },
                                label = { Text(label, fontSize = 11.sp) },
                            )
                        }
                    }
                    OutlinedButton(onClick = { onRefreshMetadata(refreshMode, selectedFields.toList()) }) {
                        Icon(Icons.Default.Refresh, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Refresh Metadata", color = MLockerColors.TextMain, fontSize = 12.sp)
                    }
                }
            }
        }

        // Portable Zip Backup
        item {
            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("BACKUP & CONNECTED IMPORTERS", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        "Export MLocker .zip backups, or import backups + AniList (.json), Trakt (.json), Steam (.json/.csv), and StoryGraph (.csv) with full conflict preview.",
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
                            Text("Import file", color = MLockerColors.TextMain)
                        }
                    }
                }
            }
        }

        // Poster Cache & Diagnostics (parity with Desktop)
        item {
            val libraryUrls = remember(allMedia) {
                allMedia.mapNotNull { it.posterUrl?.takeIf { u -> u.startsWith("http") } }.distinct()
            }
            var cacheStats by remember { mutableStateOf<PosterCacheStats?>(null) }
            var cacheMessage by remember { mutableStateOf<String?>(null) }
            var cacheBusy by remember { mutableStateOf(false) }

            fun refreshCacheStats() {
                scope.launch {
                    cacheStats = PosterCacheManager.getStats(context, libraryUrls)
                }
            }

            LaunchedEffect(libraryUrls.size) {
                cacheStats = PosterCacheManager.getStats(context, libraryUrls)
            }

            fun mb(bytes: Long): String = String.format(Locale.US, "%.2f MB", bytes / 1024.0 / 1024.0)

            SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("POSTER CACHE & DIAGNOSTICS", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    Text("Version v${BuildConfig.VERSION_NAME} · Manage cached poster images offline.", color = MLockerColors.TextSecondary, fontSize = 12.sp)
                    cacheStats?.let { st ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatTile("Total Cache", "${st.totalFiles} (${mb(st.totalBytes)})", Modifier.weight(1f))
                            StatTile("Library", "${st.libraryFiles} (${mb(st.libraryBytes)})", Modifier.weight(1f))
                        }
                        StatTile("Non-Library Cache", "${st.otherFiles} (${mb(st.otherBytes)})", Modifier.fillMaxWidth())
                    }
                    cacheMessage?.let { msg ->
                        Text(msg, color = MLockerColors.TextSecondary, fontSize = 11.sp)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            enabled = !cacheBusy,
                            onClick = {
                                cacheBusy = true
                                cacheMessage = "Caching library posters…"
                                scope.launch {
                                    val cached = PosterCacheManager.warmAll(context, libraryUrls)
                                    cacheStats = PosterCacheManager.getStats(context, libraryUrls)
                                    cacheMessage = "Cached $cached/${libraryUrls.size} library poster(s) offline."
                                    cacheBusy = false
                                }
                            },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Cache All", color = MLockerColors.TextMain, fontSize = 12.sp)
                        }
                        OutlinedButton(
                            enabled = !cacheBusy,
                            onClick = { refreshCacheStats() },
                        ) {
                            Text("Refresh", color = MLockerColors.TextMain, fontSize = 12.sp)
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            enabled = !cacheBusy,
                            onClick = {
                                cacheBusy = true
                                scope.launch {
                                    val res = PosterCacheManager.clearNonLibrary(context, libraryUrls)
                                    cacheStats = PosterCacheManager.getStats(context, libraryUrls)
                                    cacheMessage = "Cleared ${res.removedFiles} non-library (${mb(res.freedBytes)}) · kept ${res.preservedFiles} library."
                                    cacheBusy = false
                                }
                            },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Clear Non-Library", color = MLockerColors.TextMain, fontSize = 11.sp)
                        }
                        OutlinedButton(
                            enabled = !cacheBusy,
                            onClick = {
                                cacheBusy = true
                                scope.launch {
                                    val res = PosterCacheManager.clearAll(context)
                                    cacheStats = PosterCacheManager.getStats(context, libraryUrls)
                                    cacheMessage = "Cleared all ${res.removedFiles} cached poster(s) (${mb(res.freedBytes)})."
                                    cacheBusy = false
                                }
                            },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Clear All", color = MLockerColors.StatusDropped, fontSize = 11.sp)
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

    if (importPreview != null) {
        ImportPreviewDialog(
            preview = importPreview,
            onDismiss = onDismissImportPreview,
            onApply = onApplyImport,
        )
    }

    startUsageTarget?.let { targetApp ->
        AlertDialog(
            onDismissRequest = { startUsageTarget = null },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Track ${targetApp.label} for…", color = MLockerColors.TextMain) },
            text = {
                val trackable = remember(allMedia) {
                    allMedia.filter { ReaderTrackingRules.isTrackableMediaStatus(it.status) }
                }
                LazyColumn(modifier = Modifier.heightIn(max = 260.dp)) {
                    items(trackable.take(40), key = { it.id }) { m ->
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

private fun hexToColorOr(hex: String, fallback: Color): Color {
    val clean = hex.trim().removePrefix("#")
    if (clean.length != 6) return fallback
    return runCatching { Color(("FF$clean").toLong(16).toInt()) }.getOrDefault(fallback)
}

@Composable
private fun AppearanceSliderRow(
    label: String,
    description: String,
    value: Int,
    onChange: (Int) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(label, color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                Text(description, color = MLockerColors.TextMuted, fontSize = 10.sp)
            }
            Text(
                value.toString(),
                color = MLockerColors.TextSecondary,
                fontFamily = MonoFamily,
                fontSize = 11.sp,
            )
        }
        Slider(
            value = value.toFloat(),
            onValueChange = { onChange(it.toInt().coerceIn(0, 100)) },
            valueRange = 0f..100f,
            colors = SliderDefaults.colors(
                thumbColor = MLockerColors.Accent,
                activeTrackColor = MLockerColors.Accent,
                inactiveTrackColor = MLockerColors.BorderSubtle,
            ),
        )
    }
}

@Composable
private fun CustomThemeEditorDialog(
    initial: CustomThemeSpec,
    onDismiss: () -> Unit,
    onSave: (CustomThemeSpec) -> Unit,
) {
    var name by remember(initial.id) { mutableStateOf(initial.name) }
    var bgHex by remember(initial.id) { mutableStateOf(initial.bgMainHex) }
    var navHex by remember(initial.id) { mutableStateOf(initial.bgNavHex) }
    var cardHex by remember(initial.id) { mutableStateOf(initial.bgSubtleHex) }
    var accentHex by remember(initial.id) { mutableStateOf(initial.accentHex) }
    var textHex by remember(initial.id) { mutableStateOf(initial.textMainHex) }
    var errorMsg by remember(initial.id) { mutableStateOf<String?>(null) }

    val preview = buildCustomPalette(
        bgMainHex = bgHex,
        bgSubtleHex = cardHex,
        accentHex = accentHex,
        textMainHex = textHex,
        bgNavHex = navHex,
        id = "custom:preview",
        name = name.ifBlank { "Preview" },
    )

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MLockerColors.BgElevated,
        title = { Text("Custom Theme Builder", color = MLockerColors.TextMain) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                // Live palette preview strip
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(30.dp)
                        .border(1.dp, preview.borderSubtle, RoundedCornerShape(6.dp)),
                ) {
                    Box(modifier = Modifier.weight(0.22f).fillMaxHeight().background(preview.bgNav))
                    Box(
                        modifier = Modifier
                            .weight(0.78f)
                            .fillMaxHeight()
                            .background(preview.bgMain)
                            .padding(horizontal = 8.dp),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(modifier = Modifier.width(34.dp).height(14.dp).background(preview.bgSubtle, RoundedCornerShape(3.dp)))
                            Box(modifier = Modifier.width(20.dp).height(8.dp).background(preview.accent, RoundedCornerShape(99.dp)))
                        }
                    }
                }
                OutlinedTextField(value = name, onValueChange = { name = it.take(40) }, label = { Text("Theme Name") }, singleLine = true)
                CustomHexField("Background (#RRGGBB)", bgHex) { bgHex = it }
                CustomHexField("Sidebar / Nav (#RRGGBB)", navHex) { navHex = it }
                CustomHexField("Cards (#RRGGBB)", cardHex) { cardHex = it }
                CustomHexField("Accent (#RRGGBB)", accentHex) { accentHex = it }
                CustomHexField("Text (#RRGGBB)", textHex) { textHex = it }
                errorMsg?.let { err ->
                    Text(err, color = MLockerColors.StatusDropped, fontSize = 11.sp)
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (name.trim().isEmpty()) {
                        errorMsg = "Give your theme a name."
                        return@Button
                    }
                    if (
                        !AppearanceLogic.isValidHexColor(bgHex) ||
                        !AppearanceLogic.isValidHexColor(navHex) ||
                        !AppearanceLogic.isValidHexColor(cardHex) ||
                        !AppearanceLogic.isValidHexColor(accentHex) ||
                        !AppearanceLogic.isValidHexColor(textHex)
                    ) {
                        errorMsg = "All colors must be valid 6-digit hex values (e.g. #171614)."
                        return@Button
                    }
                    onSave(
                        CustomThemeSpec(
                            id = initial.id,
                            name = name.trim(),
                            bgMainHex = bgHex.trim().uppercase(),
                            bgNavHex = navHex.trim().uppercase(),
                            bgSubtleHex = cardHex.trim().uppercase(),
                            accentHex = accentHex.trim().uppercase(),
                            textMainHex = textHex.trim().uppercase(),
                        ),
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
            ) {
                Text("Save & Apply", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

@Composable
private fun CustomHexField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            modifier = Modifier
                .size(28.dp)
                .background(hexToColorOr(value, Color.Gray), RoundedCornerShape(6.dp))
                .border(1.dp, MLockerColors.BorderStrong, RoundedCornerShape(6.dp)),
        )
        OutlinedTextField(
            value = value,
            onValueChange = { onValueChange(it.take(7)) },
            label = { Text(label) },
            singleLine = true,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun ImportPreviewDialog(
    preview: ImportPreviewResult,
    onDismiss: () -> Unit,
    onApply: (String, Map<String, String>) -> Unit,
) {
    var defaultStrategy by remember(preview) { mutableStateOf("skip") }
    var resolutions by remember(preview) { mutableStateOf<Map<String, String>>(emptyMap()) }
    val conflictUpdates = preview.conflicts.count {
        val eff = resolutions[it.ref] ?: defaultStrategy
        eff == "merge" || eff == "overwrite"
    }
    val skippedNew = preview.newItems.count { resolutions[it.ref] == "skip" }
    val plannedNew = (preview.newItems.size - skippedNew).coerceAtLeast(0)
    val canApply = plannedNew > 0 || conflictUpdates > 0 || (defaultStrategy != "skip" && preview.conflictsTruncated > 0)

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MLockerColors.BgElevated,
        title = {
            Text("Import Preview & Conflicts", color = MLockerColors.TextMain, fontWeight = FontWeight.Bold, fontSize = 16.sp)
        },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    "${preview.formatLabel} · +$plannedNew new · ~$conflictUpdates update/merge · ${preview.alreadyPresentCount} matched existing",
                    color = MLockerColors.Accent,
                    fontFamily = MonoFamily,
                    fontSize = 11.sp,
                )

                if (preview.conflicts.isNotEmpty()) {
                    Text("Default conflict action", color = MLockerColors.TextMuted, fontSize = 11.sp)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        for ((id, label) in listOf("skip" to "Keep existing", "merge" to "Smart merge", "overwrite" to "Overwrite")) {
                            FilterChip(
                                selected = defaultStrategy == id,
                                onClick = {
                                    defaultStrategy = id
                                    resolutions = resolutions.filterValues { it == "add" || it == "skip" }
                                },
                                label = { Text(label, fontSize = 11.sp) },
                            )
                        }
                    }
                }

                LazyColumn(
                    modifier = Modifier.fillMaxWidth().weight(1f, fill = false),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (preview.conflicts.isNotEmpty()) {
                        item {
                            Text(
                                "Conflicts (${preview.conflicts.size}${if (preview.conflictsTruncated > 0) "+${preview.conflictsTruncated}" else ""})",
                                color = MLockerColors.TextMain,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                        items(preview.conflicts, key = { "c-${it.ref}" }) { c ->
                            val active = resolutions[c.ref]?.takeIf { it in setOf("skip", "merge", "overwrite") } ?: defaultStrategy
                            SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Text("${c.title} (${c.mediaType})", color = MLockerColors.TextMain, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "Now: ${c.existingStatus.replace("_", " ")} · ${c.existingRating?.let { "★$it" } ?: "—"} · ${c.existingProgress}",
                                        color = MLockerColors.TextSecondary,
                                        fontSize = 10.sp,
                                    )
                                    Text(
                                        "File: ${c.incomingStatus.replace("_", " ")} · ${c.incomingRating?.let { "★$it" } ?: "—"} · ${c.incomingProgress}",
                                        color = MLockerColors.Accent,
                                        fontSize = 10.sp,
                                    )
                                    Text("Differs: ${c.diffFields.joinToString(", ")}", color = MLockerColors.TextMuted, fontSize = 10.sp)
                                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        for ((id, label) in listOf("skip" to "Skip", "merge" to "Merge", "overwrite" to "Overwrite")) {
                                            FilterChip(
                                                selected = active == id,
                                                onClick = { resolutions = resolutions + (c.ref to id) },
                                                label = { Text(label, fontSize = 10.sp) },
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (preview.newItems.isNotEmpty()) {
                        item {
                            Text(
                                "New titles (${preview.newItems.size}${if (preview.newItemsTruncated > 0) "+${preview.newItemsTruncated}" else ""})",
                                color = MLockerColors.TextMain,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                        items(preview.newItems, key = { "n-${it.ref}" }) { n ->
                            val checked = resolutions[n.ref] != "skip"
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { resolutions = resolutions + (n.ref to if (checked) "skip" else "add") }
                                    .padding(vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Checkbox(
                                    checked = checked,
                                    onCheckedChange = { isOn -> resolutions = resolutions + (n.ref to if (isOn) "add" else "skip") },
                                    modifier = Modifier.size(28.dp),
                                )
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    "${n.title} (${n.mediaType}${n.year?.let { " · $it" } ?: ""})",
                                    color = MLockerColors.TextSecondary,
                                    fontSize = 11.sp,
                                    maxLines = 1,
                                )
                            }
                        }
                    }

                    if (preview.conflicts.isEmpty() && preview.newItems.isEmpty()) {
                        item {
                            Text(
                                "Everything in this backup is already in your library with no differences.",
                                color = MLockerColors.TextMuted,
                                fontSize = 12.sp,
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onApply(defaultStrategy, resolutions) },
                enabled = canApply,
                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
            ) {
                Text("Apply Import", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = MLockerColors.TextSecondary)
            }
        },
    )
}

@Composable
private fun AnnualRecapCard(
    allMedia: List<UserMediaEntity>,
    sealedSessions: List<ActivitySessionEntity>,
) {
    val ctx = LocalContext.current
    var year by remember { mutableIntStateOf(Calendar.getInstance().get(Calendar.YEAR)) }
    val recap = remember(allMedia, sealedSessions, year) {
        val mediaItems = allMedia.map { m ->
            val cal = Calendar.getInstance().apply { timeInMillis = m.updatedAtMs }
            RecapMediaItem(
                id = m.id,
                title = m.title,
                mediaType = m.mediaType,
                status = m.status,
                rating = m.rating,
                genres = EcosystemEngine.parseList(m.genres),
                repeatCount = m.repeatCount,
                updatedYear = cal.get(Calendar.YEAR),
                updatedMonth = cal.get(Calendar.MONTH) + 1,
            )
        }
        val sessionItems = sealedSessions.map { s ->
            val cal = Calendar.getInstance().apply { timeInMillis = s.startedAtMs }
            RecapSessionItem(
                year = cal.get(Calendar.YEAR),
                month = cal.get(Calendar.MONTH) + 1,
                activeSeconds = s.activeSeconds,
            )
        }
        AnnualRecap.compute(
            year = year,
            media = mediaItems,
            sessions = sessionItems,
            unitCompletions = 0,
            rewatchEvents = 0,
            ratingDrifts = emptyList(),
        )
    }

    SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "ANNUAL RECAP · $year",
                    color = MLockerColors.Accent,
                    fontFamily = MonoFamily,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    OutlinedButton(
                        onClick = { year = (year - 1).coerceAtLeast(2000) },
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                    ) { Text("-", fontSize = 12.sp) }
                    OutlinedButton(
                        onClick = { year = (year + 1).coerceAtMost(2100) },
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                    ) { Text("+", fontSize = 12.sp) }
                }
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StatTile("Completed", "${recap.totalCompleted}", Modifier.weight(1f))
                StatTile("Active Hrs", "${recap.totalActiveHours}h", Modifier.weight(1f))
                StatTile("Rewatches", "${recap.rewatchCount}", Modifier.weight(1f))
            }
            Text(
                "Velocity: ${recap.completionVelocityPerMonth}/mo · Peak: ${AnnualRecap.monthName(recap.peakMonth)} · Top genre: ${recap.topGenres.firstOrNull()?.genre ?: "—"}",
                color = MLockerColors.TextSecondary,
                fontSize = 11.sp,
            )
            OutlinedButton(
                onClick = {
                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_SUBJECT, "MLocker $year Annual Recap")
                        putExtra(Intent.EXTRA_TEXT, AnnualRecap.formatMarkdown(recap))
                    }
                    ctx.startActivity(Intent.createChooser(shareIntent, "Share $year Recap"))
                },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(Icons.Default.Share, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Share $year Recap Markdown", color = MLockerColors.TextMain, fontSize = 12.sp)
            }
        }
    }
}
