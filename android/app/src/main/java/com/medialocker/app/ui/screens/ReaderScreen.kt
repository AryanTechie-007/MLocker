package com.medialocker.app.ui.screens

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.medialocker.app.core.domain.DomainValidators
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.ReaderIdleTracker
import com.medialocker.app.core.domain.ReaderTrackingRules
import com.medialocker.app.core.domain.SessionAccounting
import com.medialocker.app.data.db.MediaSourceEntity
import com.medialocker.app.data.db.UserMediaEntity
import com.medialocker.app.data.tracking.AppUsageHelper
import com.medialocker.app.data.tracking.TrackingSettingsState
import com.medialocker.app.ui.theme.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

/**
 * Option 1: Hardened In-App WebView Reader with observed-active-time tracking.
 *
 * Security & privacy guarantees:
 * - Only http:/https: URLs allowed; file:, content:, javascript:, data:, intent: blocked.
 * - allowFileAccess = false, allowContentAccess = false, mixedContentMode = NEVER_ALLOW.
 * - Popups/multi-window disabled (blocks common spammy manga-site popups).
 * - Zero DOM scraping, cookie reading, or form inspection. Only host matching against
 *   the saved source's normalizedDomain and touch/scroll timestamps for idle cutoff.
 */
@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
@Composable
fun ReaderScreen(
    item: UserMediaEntity?,
    source: MediaSourceEntity?,
    initialUrl: String,
    trackingSettings: TrackingSettingsState,
    onHeartbeat: (sessionId: String, isFocused: Boolean) -> Unit,
    onStartReaderSession: suspend (mediaId: String, sourceId: String?) -> String?,
    onStopReaderSession: (sessionId: String, discard: Boolean) -> Unit,
    onIncrementProgress: (mediaId: String) -> Unit,
    onUpdateSourceUrl: (sourceId: String, newUrl: String) -> Unit,
    onSwitchToCustomTab: (mediaId: String, mediaTitle: String, sourceId: String?, currentUrl: String) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    if (item == null || !ReaderTrackingRules.isAllowedReaderUrl(initialUrl)) {
        Box(
            Modifier.fillMaxSize().background(MLockerColors.BgMain),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Invalid or unsafe reader link.", color = MLockerColors.TextSecondary)
                Button(onClick = onClose, colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent)) {
                    Text("Go Back", color = MLockerColors.AccentContrast)
                }
            }
        }
        return
    }

    val expectedDomain = remember(source?.normalizedDomain, initialUrl) {
        source?.normalizedDomain?.takeIf { it.isNotBlank() }
            ?: DomainValidators.extractNormalizedDomain(initialUrl)
    }

    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var currentUrl by remember(initialUrl) { mutableStateOf(initialUrl.trim()) }
    var canGoBack by remember { mutableStateOf(false) }
    var canGoForward by remember { mutableStateOf(false) }
    var pageLoading by remember { mutableStateOf(true) }
    var toolbarCollapsed by remember { mutableStateOf(false) }

    var sessionId by remember { mutableStateOf<String?>(null) }
    var observedSeconds by remember { mutableIntStateOf(0) }
    var chaptersAddedThisSession by remember { mutableIntStateOf(0) }
    var userPaused by remember { mutableStateOf(false) }
    var appInForeground by remember { mutableStateOf(true) }
    var isIdle by remember { mutableStateOf(false) }
    var showExitDialog by remember { mutableStateOf(false) }
    var blockedNotice by remember { mutableStateOf<String?>(null) }

    val idleTracker = remember {
        ReaderIdleTracker(System.currentTimeMillis(), trackingSettings.readerIdleCutoffSeconds)
    }
    LaunchedEffect(trackingSettings.readerIdleCutoffSeconds) {
        idleTracker.idleCutoffSeconds = trackingSettings.readerIdleCutoffSeconds
    }

    val onRegisteredDomain = remember(currentUrl, expectedDomain) {
        ReaderTrackingRules.isSameRegisteredDomain(currentUrl, expectedDomain)
    }

    val isCompletedTitle = !ReaderTrackingRules.isTrackableMediaStatus(item.status) && item.status == "completed"

    // Start dedicated session when entering ReaderScreen (never for completed titles)
    LaunchedEffect(item.id, source?.id, isCompletedTitle) {
        if (!isCompletedTitle && sessionId == null) {
            sessionId = onStartReaderSession(item.id, source?.id)
        }
    }

    // Keep screen awake while actively reading if enabled
    DisposableEffect(trackingSettings.keepScreenOnInReader, userPaused) {
        val window = (context as? Activity)?.window
        if (trackingSettings.keepScreenOnInReader && !userPaused) {
            window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        onDispose {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    // Pause automatically when app backgrounds / screen locks
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> {
                    appInForeground = true
                    idleTracker.recordInteraction(System.currentTimeMillis())
                    isIdle = false
                }
                Lifecycle.Event.ON_PAUSE, Lifecycle.Event.ON_STOP -> {
                    appInForeground = false
                }
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    // Observe idle status every second & send 15s heartbeats matching SessionAccounting
    LaunchedEffect(sessionId, userPaused, appInForeground, onRegisteredDomain, trackingSettings.readerIdleCutoffSeconds) {
        val sid = sessionId ?: return@LaunchedEffect
        var secondsSincePulse = 0
        while (isActive) {
            delay(1000L)
            val now = System.currentTimeMillis()
            val screenOn = AppUsageHelper.isScreenInteractive(context)
            val idleNow = idleTracker.isIdle(now)
            isIdle = idleNow

            val activeNow = ReaderTrackingRules.shouldCreditReaderPulse(
                appInForeground = appInForeground,
                isScreenInteractive = screenOn,
                onRegisteredDomain = onRegisteredDomain,
                userPaused = userPaused,
                nowMs = now,
                lastInteractionMs = idleTracker.lastInteractionMs,
                idleCutoffSeconds = trackingSettings.readerIdleCutoffSeconds,
            )
            if (activeNow) {
                observedSeconds += 1
            }
            secondsSincePulse += 1
            if (secondsSincePulse >= SessionAccounting.NOMINAL_HEARTBEAT_SECONDS) {
                secondsSincePulse = 0
                onHeartbeat(sid, activeNow)
            }
        }
    }

    // Cleanup WebView safely on exit
    DisposableEffect(Unit) {
        onDispose {
            webViewRef?.apply {
                stopLoading()
                destroy()
            }
            webViewRef = null
        }
    }

    BackHandler {
        val wv = webViewRef
        if (wv != null && wv.canGoBack()) {
            wv.goBack()
        } else {
            showExitDialog = true
        }
    }

    val statusText = when {
        isCompletedTitle -> "Completed · not tracking"
        userPaused -> "Paused"
        !onRegisteredDomain -> "Paused · off site"
        isIdle -> "Idle · paused"
        else -> "Reading"
    }
    val statusColor = when {
        isCompletedTitle -> MLockerColors.TextMuted
        userPaused || !onRegisteredDomain || isIdle -> MLockerColors.StatusOnHold
        else -> MLockerColors.Accent
    }

    val mediaType = MediaType.fromWire(item.mediaType)
    val unitLabel = when (mediaType) {
        MediaType.MANGA, MediaType.NOVEL -> "Ch"
        MediaType.TV, MediaType.ANIME -> "Ep"
        else -> "Unit"
    }

    Column(modifier = Modifier.fillMaxSize().background(MLockerColors.BgMain).statusBarsPadding()) {
        // Collapsible minimal reader toolbar
        Surface(color = MLockerColors.BgNav) {
            if (toolbarCollapsed) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "${formatDuration(observedSeconds)} · $statusText",
                        color = statusColor,
                        fontFamily = MonoFamily,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        TextButton(onClick = {
                            onIncrementProgress(item.id)
                            chaptersAddedThisSession += 1
                        }) {
                            Text("+1 $unitLabel", color = MLockerColors.Accent, fontSize = 11.sp)
                        }
                        IconButton(onClick = { toolbarCollapsed = false }, modifier = Modifier.size(30.dp)) {
                            Icon(Icons.Default.ExpandMore, contentDescription = "Show toolbar", tint = MLockerColors.TextSecondary, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            } else {
                Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        IconButton(onClick = { showExitDialog = true }, modifier = Modifier.size(36.dp)) {
                            Icon(Icons.Default.Close, contentDescription = "Save and close", tint = MLockerColors.TextMain, modifier = Modifier.size(20.dp))
                        }
                        Column(modifier = Modifier.weight(1f).padding(horizontal = 4.dp)) {
                            Text(
                                item.title,
                                color = MLockerColors.TextMain,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                "${formatDuration(observedSeconds)} · $statusText · ${ReaderTrackingRules.formatDisplayUrl(currentUrl)}",
                                color = statusColor,
                                fontSize = 10.sp,
                                fontFamily = MonoFamily,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        IconButton(onClick = { userPaused = !userPaused }, modifier = Modifier.size(34.dp)) {
                            Icon(
                                if (userPaused) Icons.Default.PlayArrow else Icons.Default.Pause,
                                contentDescription = if (userPaused) "Resume" else "Pause",
                                tint = MLockerColors.Accent,
                                modifier = Modifier.size(19.dp),
                            )
                        }
                        TextButton(
                            onClick = {
                                onIncrementProgress(item.id)
                                chaptersAddedThisSession += 1
                            },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                        ) {
                            Text("+1 $unitLabel", color = MLockerColors.Accent, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row {
                            IconButton(
                                enabled = canGoBack,
                                onClick = { webViewRef?.goBack() },
                                modifier = Modifier.size(32.dp),
                            ) {
                                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = if (canGoBack) MLockerColors.TextMain else MLockerColors.TextMuted, modifier = Modifier.size(17.dp))
                            }
                            IconButton(
                                enabled = canGoForward,
                                onClick = { webViewRef?.goForward() },
                                modifier = Modifier.size(32.dp),
                            ) {
                                Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = "Forward", tint = if (canGoForward) MLockerColors.TextMain else MLockerColors.TextMuted, modifier = Modifier.size(17.dp))
                            }
                            IconButton(onClick = { webViewRef?.reload() }, modifier = Modifier.size(32.dp)) {
                                Icon(Icons.Default.Refresh, contentDescription = "Reload", tint = MLockerColors.TextSecondary, modifier = Modifier.size(17.dp))
                            }
                        }
                        Row {
                            TextButton(
                                onClick = {
                                    sessionId?.let { onStopReaderSession(it, true) }
                                    sessionId = null
                                    onSwitchToCustomTab(item.id, item.title, source?.id, currentUrl)
                                    onClose()
                                },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                            ) {
                                Icon(Icons.Default.OpenInBrowser, contentDescription = null, tint = MLockerColors.TextSecondary, modifier = Modifier.size(14.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Browser", color = MLockerColors.TextSecondary, fontSize = 11.sp)
                            }
                            IconButton(onClick = { toolbarCollapsed = true }, modifier = Modifier.size(32.dp)) {
                                Icon(Icons.Default.ExpandLess, contentDescription = "Collapse toolbar", tint = MLockerColors.TextMuted, modifier = Modifier.size(17.dp))
                            }
                        }
                    }
                }
            }
        }

        if (pageLoading) {
            LinearProgressIndicator(
                color = MLockerColors.Accent,
                trackColor = MLockerColors.BgElevated,
                modifier = Modifier.fillMaxWidth().height(2.dp),
            )
        }

        blockedNotice?.let { msg ->
            Surface(color = MLockerColors.BgElevated, modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(msg, color = MLockerColors.StatusOnHold, fontSize = 11.sp, modifier = Modifier.weight(1f))
                    TextButton(onClick = { blockedNotice = null }) { Text("OK", fontSize = 11.sp) }
                }
            }
        }

        // Hardened Android WebView
        AndroidView(
            modifier = Modifier.fillMaxWidth().weight(1f),
            factory = { ctx ->
                WebView(ctx).apply {
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                    )
                    settings.apply {
                        javaScriptEnabled = true
                        domStorageEnabled = true
                        allowFileAccess = false
                        allowContentAccess = false
                        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                        setSupportMultipleWindows(false)
                        javaScriptCanOpenWindowsAutomatically = false
                        safeBrowsingEnabled = true
                        loadWithOverviewMode = true
                        useWideViewPort = true
                        builtInZoomControls = true
                        displayZoomControls = false
                    }

                    setOnTouchListener { _, event ->
                        if (event.action == MotionEvent.ACTION_DOWN || event.action == MotionEvent.ACTION_MOVE) {
                            idleTracker.recordInteraction(System.currentTimeMillis())
                        }
                        false
                    }
                    setOnScrollChangeListener { _, _, _, _, _ ->
                        idleTracker.recordInteraction(System.currentTimeMillis())
                    }

                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                            val target = request?.url?.toString() ?: return true
                            if (!ReaderTrackingRules.isAllowedReaderUrl(target)) {
                                blockedNotice = "Blocked non-web redirect"
                                return true
                            }
                            if (trackingSettings.blockOffDomainRedirects &&
                                request.isForMainFrame &&
                                !ReaderTrackingRules.isSameRegisteredDomain(target, expectedDomain)
                            ) {
                                blockedNotice = "Blocked redirect off $expectedDomain"
                                return true
                            }
                            return false
                        }

                        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                            pageLoading = true
                            if (!url.isNullOrBlank() && ReaderTrackingRules.isAllowedReaderUrl(url)) {
                                currentUrl = url
                            }
                            canGoBack = view?.canGoBack() == true
                            canGoForward = view?.canGoForward() == true
                        }

                        override fun onPageFinished(view: WebView?, url: String?) {
                            pageLoading = false
                            if (!url.isNullOrBlank() && ReaderTrackingRules.isAllowedReaderUrl(url)) {
                                currentUrl = url
                            }
                            canGoBack = view?.canGoBack() == true
                            canGoForward = view?.canGoForward() == true
                        }

                        override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                            if (!url.isNullOrBlank() && ReaderTrackingRules.isAllowedReaderUrl(url)) {
                                currentUrl = url
                            }
                            canGoBack = view?.canGoBack() == true
                            canGoForward = view?.canGoForward() == true
                        }
                    }

                    webViewRef = this
                    loadUrl(initialUrl.trim())
                }
            },
        )
    }

    if (showExitDialog) {
        val urlChangedOnDomain = source != null &&
            currentUrl != source.url &&
            ReaderTrackingRules.isSameRegisteredDomain(currentUrl, expectedDomain)
        var updateSourceBookmark by remember { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = { showExitDialog = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Finish Reading Session?", color = MLockerColors.TextMain) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "${formatDuration(observedSeconds)} observed active time" +
                            if (chaptersAddedThisSession > 0) " · +$chaptersAddedThisSession $unitLabel logged" else "",
                        color = MLockerColors.TextSecondary,
                        fontSize = 13.sp,
                    )
                    if (urlChangedOnDomain) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Checkbox(
                                checked = updateSourceBookmark,
                                onCheckedChange = { updateSourceBookmark = it },
                            )
                            Text(
                                "Update saved link to ${ReaderTrackingRules.formatDisplayUrl(currentUrl)}",
                                color = MLockerColors.TextMain,
                                fontSize = 12.sp,
                            )
                        }
                    }
                    if (chaptersAddedThisSession == 0) {
                        TextButton(
                            onClick = {
                                onIncrementProgress(item.id)
                                chaptersAddedThisSession += 1
                            },
                            contentPadding = PaddingValues(0.dp),
                        ) {
                            Text("+1 $unitLabel before closing", color = MLockerColors.Accent, fontSize = 12.sp)
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (updateSourceBookmark && source != null) {
                            onUpdateSourceUrl(source.id, currentUrl)
                        }
                        sessionId?.let { onStopReaderSession(it, false) }
                        showExitDialog = false
                        onClose()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Text("Save & Close", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                Row {
                    TextButton(
                        onClick = {
                            sessionId?.let { onStopReaderSession(it, true) }
                            showExitDialog = false
                            onClose()
                        },
                    ) {
                        Text("Discard", color = MLockerColors.StatusDropped)
                    }
                    TextButton(onClick = { showExitDialog = false }) {
                        Text("Keep Reading", color = MLockerColors.TextSecondary)
                    }
                }
            },
        )
    }
}
