package com.medialocker.app.data.tracking

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.medialocker.app.MLockerApp
import com.medialocker.app.MainActivity
import com.medialocker.app.R
import com.medialocker.app.core.domain.ReaderTrackingRules
import com.medialocker.app.core.domain.SessionAccounting
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class ServiceTrackingMode(val wire: String, val label: String) {
    CUSTOM_TAB("custom_tab", "Browser Stopwatch"),
    APP_USAGE("app_usage", "App Usage"),
}

data class ServiceSessionStatus(
    val running: Boolean = false,
    val sessionId: String? = null,
    val mediaId: String? = null,
    val mediaTitle: String = "",
    val mode: ServiceTrackingMode = ServiceTrackingMode.CUSTOM_TAB,
    val paused: Boolean = false,
    val activeSeconds: Int = 0,
    val waitingForTargetApp: Boolean = false,
    val targetPackageLabel: String? = null,
)

/**
 * Foreground Service powering:
 * - Option 2: Tracked Chrome Custom Tabs stopwatch (Pause / +1 Ch / Stop notification)
 * - Option 3: Opt-in UsageStatsManager tracking for approved native manga/book apps
 */
class TrackedSessionService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var tickJob: Job? = null
    private var screenReceiverRegistered = false

    private var currentSessionId: String? = null
    private var currentMediaId: String? = null
    private var currentTitle: String = ""
    private var currentMode: ServiceTrackingMode = ServiceTrackingMode.CUSTOM_TAB
    private var targetPackages: Set<String> = emptySet()
    private var targetPackageLabel: String? = null
    private var userPaused: Boolean = false
    private var tabHidden: Boolean = false
    private var screenInteractive: Boolean = true
    private var currentActiveSeconds: Int = 0

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> screenInteractive = false
                Intent.ACTION_SCREEN_ON -> screenInteractive = true
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannel()
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
        }
        registerReceiver(screenReceiver, filter)
        screenReceiverRegistered = true
        screenInteractive = AppUsageHelper.isScreenInteractive(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_START
        when (action) {
            ACTION_START -> {
                val sessionId = intent?.getStringExtra(EXTRA_SESSION_ID) ?: return START_NOT_STICKY
                val mediaId = intent.getStringExtra(EXTRA_MEDIA_ID) ?: return START_NOT_STICKY
                val title = intent.getStringExtra(EXTRA_MEDIA_TITLE).orEmpty().ifBlank { "MLocker Session" }
                val modeWire = intent.getStringExtra(EXTRA_MODE)
                val mode = ServiceTrackingMode.entries.firstOrNull { it.wire == modeWire }
                    ?: ServiceTrackingMode.CUSTOM_TAB
                val packages = intent.getStringArrayListExtra(EXTRA_PACKAGES)?.toSet().orEmpty()
                val pkgLabel = intent.getStringExtra(EXTRA_PACKAGE_LABEL)

                currentSessionId = sessionId
                currentMediaId = mediaId
                currentTitle = title
                currentMode = mode
                targetPackages = packages
                targetPackageLabel = pkgLabel
                userPaused = false
                tabHidden = false
                currentActiveSeconds = 0
                screenInteractive = AppUsageHelper.isScreenInteractive(this)

                promoteToForeground(buildNotification(paused = false, waiting = mode == ServiceTrackingMode.APP_USAGE))
                publishStatus(waiting = mode == ServiceTrackingMode.APP_USAGE)
                startLoop()
            }
            ACTION_TOGGLE_PAUSE -> {
                val sid = currentSessionId ?: return START_NOT_STICKY
                userPaused = !userPaused
                serviceScope.launch {
                    (application as MLockerApp).repository.pauseOrResumeSession(sid, userPaused)
                }
                refreshNotification(waiting = false)
                publishStatus(waiting = false)
            }
            ACTION_TAB_STATE -> {
                tabHidden = intent?.getBooleanExtra(EXTRA_TAB_HIDDEN, false) == true
                refreshNotification(waiting = tabHidden)
                publishStatus(waiting = tabHidden)
            }
            ACTION_INCREMENT_PROGRESS -> {
                val mid = currentMediaId ?: return START_NOT_STICKY
                serviceScope.launch {
                    (application as MLockerApp).repository.quickIncrementProgress(mid)
                }
            }
            ACTION_STOP -> {
                stopTrackingAndSave()
            }
        }
        return START_NOT_STICKY
    }

    private fun startLoop() {
        tickJob?.cancel()
        val app = application as MLockerApp
        tickJob = serviceScope.launch {
            val existing = currentSessionId?.let { app.repository.getSessionOnce(it) }
            if (existing != null) {
                currentActiveSeconds = existing.activeSeconds
            }
            while (isActive && currentSessionId != null) {
                delay(SessionAccounting.NOMINAL_HEARTBEAT_SECONDS * 1000L)
                val sid = currentSessionId ?: break
                val shouldCredit: Boolean
                val waiting: Boolean

                if (currentMode == ServiceTrackingMode.CUSTOM_TAB) {
                    shouldCredit = !userPaused && !tabHidden && screenInteractive
                    waiting = tabHidden
                } else {
                    val fgPkg = AppUsageHelper.getCurrentForegroundPackage(this@TrackedSessionService)
                    val matched = ReaderTrackingRules.isApprovedPackageActive(
                        foregroundPackage = fgPkg,
                        approvedPackages = targetPackages,
                        isScreenInteractive = screenInteractive,
                        userPaused = userPaused,
                    )
                    shouldCredit = matched
                    waiting = !userPaused && !matched
                }

                if (shouldCredit) {
                    val updated = app.repository.heartbeatSession(sid, isFocused = true)
                    if (updated != null) currentActiveSeconds = updated.activeSeconds
                } else {
                    app.repository.heartbeatSession(sid, isFocused = false)
                }
                refreshNotification(waiting = waiting)
                publishStatus(waiting = waiting)
            }
        }
    }

    private fun stopTrackingAndSave() {
        tickJob?.cancel()
        tickJob = null
        val sid = currentSessionId
        currentSessionId = null
        _status.value = ServiceSessionStatus(running = false)
        if (sid != null) {
            serviceScope.launch {
                (application as MLockerApp).repository.stopSession(sid, discard = false)
                stopForegroundCompat()
                stopSelf()
            }
        } else {
            stopForegroundCompat()
            stopSelf()
        }
    }

    private fun publishStatus(waiting: Boolean) {
        _status.value = ServiceSessionStatus(
            running = currentSessionId != null,
            sessionId = currentSessionId,
            mediaId = currentMediaId,
            mediaTitle = currentTitle,
            mode = currentMode,
            paused = userPaused,
            activeSeconds = currentActiveSeconds,
            waitingForTargetApp = waiting,
            targetPackageLabel = targetPackageLabel,
        )
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Active Reading & Media Sessions",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Controls for user-started Custom Tab and App Usage tracking sessions."
                setShowBadge(false)
            }
            nm.createNotificationChannel(channel)
        }
    }

    private fun promoteToForeground(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun stopForegroundCompat() {
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    private fun refreshNotification(waiting: Boolean) {
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(NOTIFICATION_ID, buildNotification(paused = userPaused, waiting = waiting))
    }

    private fun buildNotification(paused: Boolean, waiting: Boolean): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val pauseIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, TrackedSessionService::class.java).setAction(ACTION_TOGGLE_PAUSE),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val incIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, TrackedSessionService::class.java).setAction(ACTION_INCREMENT_PROGRESS),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            3,
            Intent(this, TrackedSessionService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val mins = currentActiveSeconds / 60
        val secs = currentActiveSeconds % 60
        val clock = "%d:%02d".format(mins, secs)
        val statusText = when {
            paused -> "Paused · $clock observed"
            waiting && currentMode == ServiceTrackingMode.APP_USAGE ->
                "Waiting for ${targetPackageLabel ?: "reader app"} · $clock"
            waiting -> "Tab hidden · $clock observed"
            currentMode == ServiceTrackingMode.CUSTOM_TAB -> "Stopwatch · $clock observed"
            else -> "App usage · $clock observed"
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_mlocker_mark)
            .setContentTitle(currentTitle)
            .setContentText(statusText)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openIntent)
            .addAction(0, if (paused) "Resume" else "Pause", pauseIntent)
            .addAction(0, "+1", incIntent)
            .addAction(0, "Save & Stop", stopIntent)
            .build()
    }

    override fun onDestroy() {
        tickJob?.cancel()
        if (screenReceiverRegistered) {
            runCatching { unregisterReceiver(screenReceiver) }
            screenReceiverRegistered = false
        }
        _status.value = ServiceSessionStatus(running = false)
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        const val CHANNEL_ID = "mlocker_active_session"
        const val NOTIFICATION_ID = 47840

        const val ACTION_START = "com.medialocker.app.TRACK_START"
        const val ACTION_TOGGLE_PAUSE = "com.medialocker.app.TRACK_TOGGLE_PAUSE"
        const val ACTION_TAB_STATE = "com.medialocker.app.TRACK_TAB_STATE"
        const val ACTION_INCREMENT_PROGRESS = "com.medialocker.app.TRACK_INC"
        const val ACTION_STOP = "com.medialocker.app.TRACK_STOP"

        const val EXTRA_SESSION_ID = "session_id"
        const val EXTRA_MEDIA_ID = "media_id"
        const val EXTRA_MEDIA_TITLE = "media_title"
        const val EXTRA_MODE = "mode"
        const val EXTRA_PACKAGES = "packages"
        const val EXTRA_PACKAGE_LABEL = "package_label"
        const val EXTRA_TAB_HIDDEN = "tab_hidden"

        private val _status = MutableStateFlow(ServiceSessionStatus())
        val status: StateFlow<ServiceSessionStatus> = _status.asStateFlow()

        fun start(
            context: Context,
            sessionId: String,
            mediaId: String,
            mediaTitle: String,
            mode: ServiceTrackingMode,
            approvedPackages: List<String> = emptyList(),
            packageLabel: String? = null,
        ) {
            val intent = Intent(context, TrackedSessionService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_SESSION_ID, sessionId)
                putExtra(EXTRA_MEDIA_ID, mediaId)
                putExtra(EXTRA_MEDIA_TITLE, mediaTitle)
                putExtra(EXTRA_MODE, mode.wire)
                putStringArrayListExtra(EXTRA_PACKAGES, ArrayList(approvedPackages))
                if (!packageLabel.isNullOrBlank()) putExtra(EXTRA_PACKAGE_LABEL, packageLabel)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun notifyTabHidden(context: Context, hidden: Boolean) {
            if (!_status.value.running || _status.value.mode != ServiceTrackingMode.CUSTOM_TAB) return
            val intent = Intent(context, TrackedSessionService::class.java).apply {
                action = ACTION_TAB_STATE
                putExtra(EXTRA_TAB_HIDDEN, hidden)
            }
            runCatching { context.startService(intent) }
        }

        fun stop(context: Context) {
            val intent = Intent(context, TrackedSessionService::class.java).apply {
                action = ACTION_STOP
            }
            runCatching { context.startService(intent) }
        }
    }
}
