package com.medialocker.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.navigation.NavType
import androidx.navigation.compose.*
import androidx.navigation.navArgument
import com.medialocker.app.core.domain.DomainValidators
import com.medialocker.app.core.domain.EcosystemEngine
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.ReaderTrackingRules
import com.medialocker.app.core.domain.SourceType
import com.medialocker.app.data.sync.SyncBadgeState
import com.medialocker.app.ui.MainViewModel
import com.medialocker.app.ui.screens.*
import com.medialocker.app.ui.theme.MLockerAppearance
import com.medialocker.app.ui.theme.MLockerAppearanceBackdrop
import com.medialocker.app.ui.theme.MLockerBookmarkLogo
import com.medialocker.app.ui.theme.MLockerColors
import com.medialocker.app.ui.theme.MLockerTheme
import com.medialocker.app.ui.theme.MonoFamily
import com.medialocker.app.ui.theme.buildCustomPalette
import com.medialocker.app.data.update.AndroidReleaseInfo
import com.medialocker.app.data.update.AndroidUpdateChecker
import com.medialocker.app.data.update.UpdateCheckResult
import kotlinx.coroutines.launch

private enum class BottomTab(val route: String, val label: String, val icon: ImageVector) {
    HOME("home", "Home", Icons.Default.Dashboard),
    LIBRARY("library", "Library", Icons.Default.VideoLibrary),
    SEARCH("search", "Search", Icons.Default.Search),
    LISTS("collections", "Lists", Icons.Default.FolderSpecial),
    STATS("stats", "Insights", Icons.Default.BarChart),
}

class MainActivity : ComponentActivity() {
    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleShareIntent(intent)
        setContent {
            val tracking by viewModel.trackingSettings.collectAsState()
            val activeCustomSpec = remember(tracking.themePaletteId, tracking.customTheme, tracking.savedCustomThemes) {
                if (tracking.themePaletteId.startsWith("custom:")) {
                    val cid = tracking.themePaletteId.removePrefix("custom:")
                    tracking.savedCustomThemes.firstOrNull { it.id == cid } ?: tracking.customTheme
                } else {
                    tracking.customTheme
                }
            }
            val customPal = remember(activeCustomSpec) {
                buildCustomPalette(
                    bgMainHex = activeCustomSpec.bgMainHex,
                    bgSubtleHex = activeCustomSpec.bgSubtleHex,
                    accentHex = activeCustomSpec.accentHex,
                    textMainHex = activeCustomSpec.textMainHex,
                    bgNavHex = activeCustomSpec.bgNavHex,
                    id = "custom:${activeCustomSpec.id}",
                    name = activeCustomSpec.name,
                )
            }
            MLockerTheme(
                themeId = tracking.themePaletteId,
                customPalette = customPal,
                appearance = tracking.appearance,
            ) {
                MLockerMobileApp(viewModel)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleShareIntent(intent)
    }

    private fun handleShareIntent(intent: Intent?) {
        if (intent?.action == Intent.ACTION_SEND && intent.type?.startsWith("text/") == true) {
            val shared = intent.getStringExtra(Intent.EXTRA_TEXT)
            val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
            viewModel.handleIncomingShareText(shared, subject)
            intent.action = Intent.ACTION_MAIN
        }
    }

    override fun onStart() {
        super.onStart()
        viewModel.setAppForeground(true)
        (application as MLockerApp).syncCoordinator.startForegroundServices()
    }

    override fun onStop() {
        super.onStop()
        viewModel.setAppForeground(false)
        (application as MLockerApp).syncCoordinator.stopForegroundServices()
    }
}

@Composable
private fun MLockerMobileApp(viewModel: MainViewModel) {
    val context = LocalContext.current
    val navController = rememberNavController()
    val snackbarHostState = remember { SnackbarHostState() }

    val allMedia by viewModel.allMedia.collectAsState()
    val mediaLoaded by viewModel.mediaLoaded.collectAsState()
    val allSources by viewModel.allSources.collectAsState()
    val collections by viewModel.collections.collectAsState()
    val collectionItems by viewModel.allCollectionItems.collectAsState()
    val sealedSessions by viewModel.sealedSessions.collectAsState()
    val activeSession by viewModel.activeSession.collectAsState()
    val syncState by viewModel.syncState.collectAsState()
    val trackingSettings by viewModel.trackingSettings.collectAsState()
    val serviceStatus by viewModel.serviceSessionStatus.collectAsState()
    val pendingSharedUrl by viewModel.pendingSharedUrl.collectAsState()
    val pendingShareSubject by viewModel.pendingShareSubject.collectAsState()
    val pendingShareRawText by viewModel.pendingShareRawText.collectAsState()
    val pendingCount by viewModel.pendingSyncCount.collectAsState()
    val searchResults by viewModel.searchResults.collectAsState()
    val searching by viewModel.searching.collectAsState()
    val toastMsg by viewModel.toastMessage.collectAsState()
    val tasteComparison by viewModel.tasteComparison.collectAsState()
    val importPreview by viewModel.importPreview.collectAsState()
    val duplicateGroups by viewModel.duplicateGroups.collectAsState()
    val appScope = rememberCoroutineScope()
    var availableUpdate by remember { mutableStateOf<AndroidReleaseInfo?>(null) }
    var updatingApk by remember { mutableStateOf(false) }
    var pinUnlocked by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        when (val res = AndroidUpdateChecker.checkLatest()) {
            is UpdateCheckResult.Available -> availableUpdate = res.release
            else -> Unit
        }
    }

    val notificationPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    fun ensureNotificationPerm() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    LaunchedEffect(toastMsg) {
        val msg = toastMsg ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg)
        viewModel.clearToast()
    }

    // SAF Folder Picker for Option 2 Syncthing Folder
    val folderPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { uri ->
        if (uri != null) {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            runCatching { context.contentResolver.takePersistableUriPermission(uri, flags) }
            viewModel.setSyncFolderUri(uri.toString())
        }
    }

    val exportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/zip")
    ) { uri ->
        if (uri != null) viewModel.exportBackup(uri)
    }

    val importLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) viewModel.importBackup(uri)
    }

    val tasteExportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri ->
        if (uri != null) {
            val rawName = trackingSettings.localDisplayName.ifBlank { null }
                ?: syncState.accountEmail?.substringBefore("@local.mlocker")?.ifBlank { null }
                ?: "MLocker User"
            viewModel.exportTasteJson(uri, rawName, allMedia)
        }
    }

    val tasteImportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            val localProfile = EcosystemEngine.buildTasteProfile(allMedia)
            viewModel.importAndCompareTaste(uri, allMedia, localProfile)
        }
    }

    val navBackStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = navBackStackEntry?.destination?.route
    val showChrome = currentRoute in BottomTab.entries.map { it.route }

    if (trackingSettings.hasPinLock && !pinUnlocked) {
        LocalPinLockScreen(
            displayName = trackingSettings.localDisplayName,
            onVerify = { pin -> viewModel.verifyLocalPin(pin) },
            onUnlocked = { pinUnlocked = true },
        )
        return
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerColors.BgMain),
    ) {
    MLockerAppearanceBackdrop(trackingSettings.appearance)
    Scaffold(
        containerColor = if (MLockerAppearance.isBgActive) Color.Transparent else MLockerColors.BgMain,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            if (showChrome) {
                Surface(color = MLockerAppearance.navColor(MLockerColors.BgNav), tonalElevation = 0.dp) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .statusBarsPadding()
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            MLockerBookmarkLogo(modifier = Modifier.size(24.dp))
                            Text("MLocker", color = MLockerColors.TextMain, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold)
                            val dotColor = when (syncState.badge) {
                                SyncBadgeState.LAN_LIVE, SyncBadgeState.FOLDER_READY -> MLockerColors.StatusCompleted
                                SyncBadgeState.SYNCING -> MLockerColors.Accent
                                SyncBadgeState.ATTENTION_REQUIRED -> MLockerColors.StatusDropped
                                SyncBadgeState.OFFLINE_PENDING -> MLockerColors.StatusOnHold
                                SyncBadgeState.UNPAIRED -> MLockerColors.TextMuted
                            }
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .background(dotColor, shape = androidx.compose.foundation.shape.CircleShape),
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton(onClick = { navController.navigate("explore") }) {
                                Icon(Icons.Default.Explore, contentDescription = "Explore", tint = MLockerColors.TextSecondary)
                            }
                            IconButton(onClick = { navController.navigate("settings") }) {
                                Icon(Icons.Default.Settings, contentDescription = "Settings", tint = MLockerColors.TextSecondary)
                            }
                        }
                    }
                }
            }
        },
        bottomBar = {
            if (showChrome) {
                NavigationBar(containerColor = MLockerAppearance.navColor(MLockerColors.BgNav)) {
                    for (tab in BottomTab.entries) {
                        val selected = currentRoute == tab.route
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(BottomTab.HOME.route) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, contentDescription = tab.label) },
                            label = { Text(tab.label, fontSize = 11.sp) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = MLockerColors.Accent,
                                selectedTextColor = MLockerColors.Accent,
                                unselectedIconColor = MLockerColors.TextMuted,
                                unselectedTextColor = MLockerColors.TextMuted,
                                indicatorColor = MLockerColors.AccentSoft,
                            ),
                        )
                    }
                }
            }
        },
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = BottomTab.HOME.route,
            modifier = Modifier.padding(innerPadding),
        ) {
            composable(BottomTab.HOME.route) {
                HomeScreen(
                    allMedia = allMedia,
                    allSources = allSources,
                    sealedSessions = sealedSessions,
                    activeSession = activeSession,
                    syncState = syncState,
                    pendingCount = pendingCount,
                    onOpenMedia = { id -> navController.navigate("detail/$id") },
                    onOpenInAppBrowser = { mid, srcId, url ->
                        val enc = Uri.encode(url)
                        navController.navigate("reader/$mid/$srcId?url=$enc")
                    },
                    onQuickIncrement = { id -> viewModel.quickIncrement(id) },
                    onToggleFavorite = { id -> viewModel.toggleFavorite(id) },
                    onSyncNow = { viewModel.syncNow() },
                    onOpenSettings = { navController.navigate("settings") },
                    onGoToSearch = { navController.navigate(BottomTab.SEARCH.route) },
                    onStopSession = { sid -> viewModel.stopSession(sid) },
                    showOnboarding = !trackingSettings.onboardingDismissed && allMedia.isEmpty(),
                    onDismissOnboarding = { viewModel.dismissOnboarding() },
                    appMode = trackingSettings.appMode,
                    localDisplayName = trackingSettings.localDisplayName,
                )
            }
            composable(BottomTab.LIBRARY.route) {
                LibraryScreen(
                    allMedia = allMedia,
                    onOpenMedia = { id -> navController.navigate("detail/$id") },
                    onQuickIncrement = { id -> viewModel.quickIncrement(id) },
                    onToggleFavorite = { id -> viewModel.toggleFavorite(id) },
                    onAddManual = { type, title, status, year, total ->
                        viewModel.addManualMedia(type, title, status, year, total)
                    },
                )
            }
            composable(BottomTab.SEARCH.route) {
                SearchScreen(
                    allMedia = allMedia,
                    results = searchResults,
                    searching = searching,
                    onSearch = { q, cat -> viewModel.runSearch(q, cat) },
                    onAddResult = { res -> viewModel.addSearchResult(res) },
                    onAddManual = { type, title, status, year, total ->
                        viewModel.addManualMedia(type, title, status, year, total)
                    },
                    onOpenMedia = { id -> navController.navigate("detail/$id") },
                )
            }
            composable(BottomTab.LISTS.route) {
                CollectionsScreen(
                    collections = collections,
                    collectionItems = collectionItems,
                    allMedia = allMedia,
                    onCreateCollection = { name, desc -> viewModel.createCollection(name, desc) },
                    onDeleteCollection = { id -> viewModel.deleteCollection(id) },
                    onAddItem = { cid, mid -> viewModel.addItemToCollection(cid, mid) },
                    onRemoveItem = { cid, mid -> viewModel.removeItemFromCollection(cid, mid) },
                    onOpenMedia = { id -> navController.navigate("detail/$id") },
                    franchises = trackingSettings.franchises,
                    onAddFranchise = { name -> viewModel.addFranchise(name) },
                    onDeleteFranchise = { id -> viewModel.deleteFranchise(id) },
                    onAddFranchiseEntry = { fid, title, rel -> viewModel.addFranchiseEntry(fid, title, rel) },
                    smartRules = trackingSettings.smartRules,
                    onAddSmartRule = { rule -> viewModel.addSmartRule(rule) },
                    onDeleteSmartRule = { id -> viewModel.deleteSmartRule(id) },
                )
            }
            composable(BottomTab.STATS.route) {
                StatsScreen(
                    allMedia = allMedia,
                    sealedSessions = sealedSessions,
                    achievementsEnabled = trackingSettings.achievementsEnabled,
                    onOpenExplore = { navController.navigate("explore") },
                    onOpenMedia = { id -> navController.navigate("detail/$id") },
                )
            }
            composable("explore") {
                ExploreScreen(
                    allMedia = allMedia,
                    sealedSessions = sealedSessions,
                    comparison = tasteComparison,
                    collections = collections,
                    collectionItems = collectionItems,
                    feedback = trackingSettings.recommendationFeedback,
                    releaseAlerts = trackingSettings.releaseAlerts,
                    quietHours = trackingSettings.quietHours,
                    onAddReleaseAlert = { title, scheduledAtMs -> viewModel.addReleaseAlert(title, scheduledAtMs) },
                    onRemoveReleaseAlert = { id -> viewModel.removeReleaseAlert(id) },
                    onSnoozeReleaseAlert = { id, preset -> viewModel.snoozeReleaseAlert(id, preset) },
                    onDismissReleaseAlert = { id -> viewModel.dismissReleaseAlert(id) },
                    onResetAlertFilters = { viewModel.resetReleaseAlertFilters() },
                    onUpdateQuietHours = { cfg -> viewModel.setQuietHours(cfg) },
                    onSaveFeedback = { id, title, mediaType, kind, genres ->
                        viewModel.saveDecisionFeedback(id, title, mediaType, kind, genres)
                    },
                    onRemoveFeedback = { key -> viewModel.removeDecisionFeedback(key) },
                    onClearFeedback = { viewModel.clearDecisionFeedback() },
                    onBack = { navController.popBackStack() },
                    onOpenMedia = { id -> navController.navigate("detail/$id") },
                    onExportTaste = { tasteExportLauncher.launch("mlocker-taste.mltaste.json") },
                    onPickFriendTaste = { tasteImportLauncher.launch(arrayOf("application/json", "*/*")) },
                    onClearComparison = { viewModel.clearTasteComparison() },
                )
            }
            composable(
                route = "detail/{id}",
                arguments = listOf(navArgument("id") { type = NavType.StringType }),
            ) { entry ->
                val mediaId = entry.arguments?.getString("id") ?: return@composable
                val item by viewModel.mediaByIdFlow(mediaId).collectAsState(initial = null)
                val sources by viewModel.sourcesForMediaFlow(mediaId).collectAsState(initial = emptyList())
                val sessions by viewModel.sessionsForMediaFlow(mediaId).collectAsState(initial = emptyList())
                val providerRefs by viewModel.providerRefsForMediaFlow(mediaId).collectAsState(initial = emptyList())
                val units by viewModel.unitsForMediaFlow(mediaId).collectAsState(initial = emptyList())
                val mediaEvents by viewModel.eventsForMediaFlow(mediaId).collectAsState(initial = emptyList())
                DetailScreen(
                    item = item,
                    sources = sources,
                    sessions = sessions,
                    activeSession = activeSession,
                    onBack = { navController.popBackStack() },
                    onSave = { updated -> viewModel.updateMedia(updated) },
                    onDelete = { id -> viewModel.deleteMedia(id) { navController.popBackStack() } },
                    onAddSource = { mid, name, url, st -> viewModel.addSource(mid, name, url, st) },
                    onDeleteSource = { sid -> viewModel.deleteSource(sid) },
                    onLaunchUrl = { ctx, url -> viewModel.launchExternalUrlSafe(ctx, url) },
                    onOpenReader = { mid, srcId, url ->
                        val enc = Uri.encode(url)
                        navController.navigate("reader/$mid/$srcId?url=$enc")
                    },
                    onLaunchTrackedCustomTab = { ctx, mid, title, srcId, url ->
                        ensureNotificationPerm()
                        viewModel.launchTrackedCustomTab(ctx, mid, title, srcId, url)
                    },
                    onStartSession = { mid, srcId -> viewModel.startSession(mid, srcId) },
                    onPauseResumeSession = { sid, pause -> viewModel.pauseOrResumeSession(sid, pause) },
                    onStopSession = { sid, discard -> viewModel.stopSession(sid, discard) },
                    onLogManualSession = { mid, mins, notes, prog -> viewModel.logManualSession(mid, mins, notes, prog) },
                    onDeleteSession = { sid -> viewModel.deleteSession(sid) },
                    providerRefs = providerRefs,
                    units = units,
                    mediaEvents = mediaEvents,
                    onGenerateUnits = { kind, count, start, parentSeason, labels ->
                        viewModel.generateBatchUnits(mediaId, kind, count, start, parentSeason, labels)
                    },
                    onRecordMediaEvent = { type, unitId, cycle, rating, note ->
                        viewModel.recordMediaEvent(mediaId, type, unitId, cycle, rating, note)
                    },
                    onDeleteMediaEvent = { eventId -> viewModel.deleteMediaEvent(mediaId, eventId) },
                    onStartRepeatCycle = { verb -> viewModel.startNewRepeatCycle(mediaId, verb) },
                    onAddProviderRef = { provider, extId -> viewModel.addProviderRef(mediaId, provider, extId) },
                    onDeleteProviderRef = { refId -> viewModel.deleteProviderRef(refId) },
                )
            }
            composable(
                route = "reader/{mediaId}/{sourceId}?url={url}",
                arguments = listOf(
                    navArgument("mediaId") { type = NavType.StringType },
                    navArgument("sourceId") { type = NavType.StringType },
                    navArgument("url") {
                        type = NavType.StringType
                        nullable = true
                        defaultValue = null
                    },
                ),
            ) { entry ->
                val mediaId = entry.arguments?.getString("mediaId") ?: return@composable
                val sourceId = entry.arguments?.getString("sourceId") ?: "shared"
                val encodedUrl = entry.arguments?.getString("url")
                val item by viewModel.mediaByIdFlow(mediaId).collectAsState(initial = null)
                val sources by viewModel.sourcesForMediaFlow(mediaId).collectAsState(initial = emptyList())
                val source = remember(sources, sourceId) { sources.firstOrNull { it.id == sourceId } }
                val targetUrl = encodedUrl?.let { Uri.decode(it) } ?: source?.url.orEmpty()

                DisposableEffect(Unit) {
                    viewModel.setReaderOwnsSession(true)
                    onDispose { viewModel.setReaderOwnsSession(false) }
                }

                ReaderScreen(
                    item = item,
                    source = source,
                    initialUrl = targetUrl,
                    trackingSettings = trackingSettings,
                    onHeartbeat = { sid, focused -> viewModel.heartbeatSession(sid, focused) },
                    onStartReaderSession = { mid, sid -> viewModel.startReaderSession(mid, sid) },
                    onStopReaderSession = { sid, discard ->
                        viewModel.setReaderOwnsSession(false)
                        viewModel.stopSession(sid, discard)
                    },
                    onIncrementProgress = { mid -> viewModel.quickIncrement(mid) },
                    onUpdateSourceUrl = { sid, newUrl -> viewModel.updateSourceUrl(sid, newUrl) },
                    onSwitchToCustomTab = { mid, title, sid, curUrl ->
                        ensureNotificationPerm()
                        viewModel.launchTrackedCustomTab(context, mid, title, sid, curUrl)
                    },
                    onClose = { navController.popBackStack() },
                )
            }
            composable("settings") {
                SettingsScreen(
                    syncState = syncState,
                    pendingCount = pendingCount,
                    trackingSettings = trackingSettings,
                    serviceStatus = serviceStatus,
                    allMedia = allMedia,
                    onBack = { navController.popBackStack() },
                    onPairFromQr = { raw -> viewModel.pairFromQr(raw) },
                    onPairManual = { addrs, pin, code -> viewModel.pairManual(addrs, pin, code) },
                    onSyncNow = { viewModel.syncNow() },
                    onPickSyncFolder = { folderPicker.launch(null) },
                    onClearSyncFolder = { viewModel.setSyncFolderUri(null) },
                    onSetCustomLanHost = { host -> viewModel.updateCustomLanHost(host) },
                    onDisconnect = { viewModel.disconnectAccount() },
                    onExportZip = { exportLauncher.launch("mlocker-export.zip") },
                    onImportZip = {
                        importLauncher.launch(
                            arrayOf("application/zip", "application/json", "text/csv", "text/plain", "*/*")
                        )
                    },
                    importPreview = importPreview,
                    onApplyImport = { strategy, res -> viewModel.confirmBackupImport(strategy, res) },
                    onDismissImportPreview = { viewModel.clearImportPreview() },
                    duplicateGroups = duplicateGroups,
                    onScanDuplicates = { viewModel.scanDuplicates() },
                    onMergeDuplicates = { primaryId, dupIds -> viewModel.mergeDuplicateGroup(primaryId, dupIds) },
                    onRefreshMetadata = { mode, fields -> viewModel.refreshLibraryMetadata(mode, fields) },
                    onSetIdleCutoff = { secs -> viewModel.setIdleCutoffSeconds(secs) },
                    onSetKeepScreenOn = { enabled -> viewModel.setKeepScreenOnInReader(enabled) },
                    onSetBlockOffDomain = { enabled -> viewModel.setBlockOffDomainRedirects(enabled) },
                    onSetAchievementsEnabled = { enabled -> viewModel.setAchievementsEnabled(enabled) },
                    onSetThemePalette = { id -> viewModel.setThemePaletteId(id) },
                    onSaveCustomTheme = { spec -> viewModel.setCustomTheme(spec) },
                    onDeleteCustomTheme = { id -> viewModel.deleteCustomTheme(id) },
                    onUpdateAppearance = { fn -> viewModel.updateAppearance(fn) },
                    onPickBackgroundImage = { uri, name -> viewModel.setBackgroundImage(uri, name) },
                    onClearBackgroundImage = { viewModel.clearBackgroundImage() },
                    onResetAppearance = { viewModel.resetAppearance() },
                    onUpsertApprovedApp = { link -> viewModel.upsertApprovedApp(link) },
                    onRemoveApprovedApp = { pkg -> viewModel.removeApprovedApp(pkg) },
                    onStartAppUsageTracking = { mid, title, pkg, label ->
                        ensureNotificationPerm()
                        viewModel.startAppUsageTracking(context, mid, title, pkg, label)
                    },
                    onStopForegroundTracking = { viewModel.stopForegroundTracking(context) },
                    onSetAppMode = { mode -> viewModel.setAppMode(mode) },
                    onUpdateLocalProfile = { name, user -> viewModel.updateLocalProfile(name, user) },
                    onSetLocalPin = { pin ->
                        viewModel.setLocalPin(pin).also { ok ->
                            if (ok) pinUnlocked = true
                        }
                    },
                    onClearLocalPin = { viewModel.clearLocalPin() },
                )
            }
        }
    }
    }

    if (mediaLoaded && !trackingSettings.setupCompleted && allMedia.isEmpty() && !syncState.paired && !trackingSettings.onboardingDismissed) {
        FirstRunModeSetupDialog(
            onChooseStandalone = { name, user, pin ->
                viewModel.completeStandaloneSetup(name, user, pin)
                pinUnlocked = true
            },
            onChooseCompanion = {
                viewModel.completeCompanionSetup()
                navController.navigate("settings")
            },
        )
    }

    // Option 4: Share-to-MLocker URL handler dialog
    pendingSharedUrl?.let { sharedUrl ->
        val domain = remember(sharedUrl) { DomainValidators.extractNormalizedDomain(sharedUrl) }
        val mediaById = remember(allMedia) { allMedia.associateBy { it.id } }
        val matchedSources = remember(allSources, domain, mediaById, sharedUrl) {
            allSources.filter {
                val media = mediaById[it.userMediaId]
                media != null &&
                    ReaderTrackingRules.isTrackableMediaStatus(media.status) &&
                    ReaderTrackingRules.isSameRegisteredDomain(sharedUrl, it.normalizedDomain)
            }
        }
        val trackableMedia = remember(allMedia) {
            allMedia.filter { ReaderTrackingRules.isTrackableMediaStatus(it.status) }
        }
        var shareFilter by remember(sharedUrl) { mutableStateOf("") }
        var showQuickAdd by remember(sharedUrl, matchedSources) { mutableStateOf(matchedSources.isEmpty()) }
        var qaTitle by remember(sharedUrl, pendingShareSubject, pendingShareRawText) {
            mutableStateOf(ReaderTrackingRules.guessSharedTitle(pendingShareRawText, pendingShareSubject, domain))
        }
        var qaType by remember(sharedUrl, qaTitle) {
            mutableStateOf(ReaderTrackingRules.guessSharedMediaType(sharedUrl, qaTitle))
        }
        var qaStatus by remember(sharedUrl) { mutableStateOf(MediaStatus.IN_PROGRESS) }
        val filteredExisting = remember(trackableMedia, shareFilter) {
            val q = shareFilter.trim().lowercase()
            if (q.isEmpty()) trackableMedia.take(20)
            else trackableMedia.filter { it.title.lowercase().contains(q) }.take(20)
        }

        AlertDialog(
            onDismissRequest = { viewModel.clearPendingSharedUrl() },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Share to MLocker", color = MLockerColors.TextMain) },
            text = {
                Column(
                    modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        ReaderTrackingRules.formatDisplayUrl(sharedUrl),
                        color = MLockerColors.Accent,
                        fontFamily = MonoFamily,
                        fontSize = 11.sp,
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(
                            selected = !showQuickAdd,
                            onClick = { showQuickAdd = false },
                            label = { Text("Link Existing", fontSize = 11.sp) },
                        )
                        FilterChip(
                            selected = showQuickAdd,
                            onClick = { showQuickAdd = true },
                            label = { Text("Quick-Add New", fontSize = 11.sp) },
                        )
                    }

                    if (matchedSources.isNotEmpty() && !showQuickAdd) {
                        Text("Matched saved source:", color = MLockerColors.TextSecondary, fontSize = 11.sp)
                        matchedSources.take(3).forEach { src ->
                            val media = mediaById[src.userMediaId] ?: return@forEach
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Button(
                                    onClick = {
                                        viewModel.clearPendingSharedUrl()
                                        val enc = Uri.encode(sharedUrl)
                                        navController.navigate("reader/${src.userMediaId}/${src.id}?url=$enc")
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Track · ${media.title}", color = MLockerColors.AccentContrast, fontSize = 11.sp, maxLines = 1)
                                }
                                OutlinedButton(
                                    onClick = { viewModel.quickIncrement(media.id) },
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                ) {
                                    Text("+1", color = MLockerColors.Accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }

                    if (showQuickAdd) {
                        OutlinedTextField(
                            value = qaTitle,
                            onValueChange = { qaTitle = it },
                            label = { Text("Title") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            for (t in MediaType.entries) {
                                FilterChip(
                                    selected = qaType == t,
                                    onClick = { qaType = t },
                                    label = { Text(t.label, fontSize = 10.sp) },
                                )
                            }
                        }
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            for (st in listOf(MediaStatus.IN_PROGRESS, MediaStatus.PLAN_TO_CONSUME, MediaStatus.COMPLETED)) {
                                FilterChip(
                                    selected = qaStatus == st,
                                    onClick = { qaStatus = st },
                                    label = { Text(st.label, fontSize = 10.sp) },
                                )
                            }
                        }
                        Button(
                            onClick = {
                                viewModel.quickAddFromShare(qaTitle, qaType, qaStatus, sharedUrl) { mediaId, openReader ->
                                    if (openReader) {
                                        val enc = Uri.encode(sharedUrl)
                                        navController.navigate("reader/$mediaId/shared?url=$enc")
                                    } else {
                                        navController.navigate("detail/$mediaId")
                                    }
                                }
                            },
                            enabled = qaTitle.trim().isNotEmpty(),
                            colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                if (qaStatus == MediaStatus.COMPLETED) "Save Completed & Open" else "Add, Link & Track",
                                color = MLockerColors.AccentContrast,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    } else {
                        OutlinedTextField(
                            value = shareFilter,
                            onValueChange = { shareFilter = it },
                            label = { Text("Filter library titles") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        LazyColumn(modifier = Modifier.heightIn(max = 180.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            items(filteredExisting, key = { it.id }) { m ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable {
                                            viewModel.addSource(m.id, domain.ifEmpty { "Shared Link" }, sharedUrl, SourceType.READER)
                                            viewModel.clearPendingSharedUrl()
                                            val enc = Uri.encode(sharedUrl)
                                            navController.navigate("reader/${m.id}/shared?url=$enc")
                                        }
                                        .padding(vertical = 6.dp, horizontal = 4.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(m.title, color = MLockerColors.TextMain, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                    Text("Attach", color = MLockerColors.Accent, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { viewModel.clearPendingSharedUrl() }) {
                    Text("Dismiss", color = MLockerColors.TextSecondary)
                }
            },
        )
    }

    availableUpdate?.let { rel ->
        AlertDialog(
            onDismissRequest = { if (!updatingApk) availableUpdate = null },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Update Available: ${rel.tagName}", color = MLockerColors.TextMain) },
            text = {
                Text(
                    "A newer version of MLocker for Android is ready to download and install from GitHub Releases.",
                    color = MLockerColors.TextSecondary,
                    fontSize = 13.sp,
                )
            },
            confirmButton = {
                Button(
                    enabled = !updatingApk,
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                    onClick = {
                        updatingApk = true
                        appScope.launch {
                            AndroidUpdateChecker.downloadAndInstall(context, rel)
                            updatingApk = false
                            availableUpdate = null
                        }
                    },
                ) {
                    Text(if (updatingApk) "Downloading…" else "Download & Install", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(enabled = !updatingApk, onClick = { availableUpdate = null }) {
                    Text("Later", color = MLockerColors.TextSecondary)
                }
            },
        )
    }
}
