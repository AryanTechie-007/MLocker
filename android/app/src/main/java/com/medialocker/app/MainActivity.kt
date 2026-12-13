package com.medialocker.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavType
import androidx.navigation.compose.*
import androidx.navigation.navArgument
import com.medialocker.app.data.sync.SyncBadgeState
import com.medialocker.app.ui.MainViewModel
import com.medialocker.app.ui.screens.*
import com.medialocker.app.ui.theme.MLockerColors
import com.medialocker.app.ui.theme.MLockerTheme

private enum class BottomTab(val route: String, val label: String, val icon: ImageVector) {
    HOME("home", "Home", Icons.Default.Dashboard),
    LIBRARY("library", "Library", Icons.Default.VideoLibrary),
    SEARCH("search", "Search", Icons.Default.Search),
    LISTS("collections", "Lists", Icons.Default.FolderSpecial),
    STATS("stats", "Stats", Icons.Default.BarChart),
}

class MainActivity : ComponentActivity() {
    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MLockerTheme {
                MLockerMobileApp(viewModel)
            }
        }
    }

    override fun onStart() {
        super.onStart()
        (application as MLockerApp).syncCoordinator.startForegroundServices()
    }

    override fun onStop() {
        super.onStop()
        (application as MLockerApp).syncCoordinator.stopForegroundServices()
    }
}

@Composable
private fun MLockerMobileApp(viewModel: MainViewModel) {
    val context = LocalContext.current
    val navController = rememberNavController()
    val snackbarHostState = remember { SnackbarHostState() }

    val allMedia by viewModel.allMedia.collectAsState()
    val collections by viewModel.collections.collectAsState()
    val collectionItems by viewModel.allCollectionItems.collectAsState()
    val sealedSessions by viewModel.sealedSessions.collectAsState()
    val activeSession by viewModel.activeSession.collectAsState()
    val syncState by viewModel.syncState.collectAsState()
    val pendingCount by viewModel.pendingSyncCount.collectAsState()
    val searchResults by viewModel.searchResults.collectAsState()
    val searching by viewModel.searching.collectAsState()
    val toastMsg by viewModel.toastMessage.collectAsState()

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

    val navBackStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = navBackStackEntry?.destination?.route
    val showChrome = currentRoute in BottomTab.entries.map { it.route }

    Scaffold(
        containerColor = MLockerColors.BgMain,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            if (showChrome) {
                Surface(color = MLockerColors.BgNav, tonalElevation = 0.dp) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .statusBarsPadding()
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Image(
                                painter = painterResource(id = R.drawable.ic_mlocker_mark),
                                contentDescription = "MLocker",
                                modifier = Modifier.size(22.dp),
                            )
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
                        IconButton(onClick = { navController.navigate("settings") }) {
                            Icon(Icons.Default.Settings, contentDescription = "Settings", tint = MLockerColors.TextSecondary)
                        }
                    }
                }
            }
        },
        bottomBar = {
            if (showChrome) {
                NavigationBar(containerColor = MLockerColors.BgNav) {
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
                    sealedSessions = sealedSessions,
                    activeSession = activeSession,
                    syncState = syncState,
                    pendingCount = pendingCount,
                    onOpenMedia = { id -> navController.navigate("detail/$id") },
                    onQuickIncrement = { id -> viewModel.quickIncrement(id) },
                    onToggleFavorite = { id -> viewModel.toggleFavorite(id) },
                    onSyncNow = { viewModel.syncNow() },
                    onOpenSettings = { navController.navigate("settings") },
                    onGoToSearch = { navController.navigate(BottomTab.SEARCH.route) },
                    onStopSession = { sid -> viewModel.stopSession(sid) },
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
                )
            }
            composable(BottomTab.STATS.route) {
                StatsScreen(
                    allMedia = allMedia,
                    sealedSessions = sealedSessions,
                    onOpenMedia = { id -> navController.navigate("detail/$id") },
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
                    onStartSession = { mid, srcId -> viewModel.startSession(mid, srcId) },
                    onPauseResumeSession = { sid, pause -> viewModel.pauseOrResumeSession(sid, pause) },
                    onStopSession = { sid, discard -> viewModel.stopSession(sid, discard) },
                    onLogManualSession = { mid, mins, notes, prog -> viewModel.logManualSession(mid, mins, notes, prog) },
                    onDeleteSession = { sid -> viewModel.deleteSession(sid) },
                )
            }
            composable("settings") {
                SettingsScreen(
                    syncState = syncState,
                    pendingCount = pendingCount,
                    onBack = { navController.popBackStack() },
                    onPairFromQr = { raw -> viewModel.pairFromQr(raw) },
                    onPairManual = { addrs, pin, code -> viewModel.pairManual(addrs, pin, code) },
                    onSyncNow = { viewModel.syncNow() },
                    onPickSyncFolder = { folderPicker.launch(null) },
                    onClearSyncFolder = { viewModel.setSyncFolderUri(null) },
                    onSetCustomLanHost = { host -> viewModel.updateCustomLanHost(host) },
                    onDisconnect = { viewModel.disconnectAccount() },
                    onExportZip = { exportLauncher.launch("mlocker-export.zip") },
                    onImportZip = { importLauncher.launch(arrayOf("application/zip", "*/*")) },
                )
            }
        }
    }
}
