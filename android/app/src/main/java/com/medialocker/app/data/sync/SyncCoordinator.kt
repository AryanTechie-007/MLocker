package com.medialocker.app.data.sync

import android.content.Context
import android.os.Build
import androidx.work.*
import com.medialocker.app.core.crypto.PairedAccountState
import com.medialocker.app.core.crypto.SyncCredentialStore
import com.medialocker.app.core.domain.PairingQrPayload
import com.medialocker.app.core.network.LanDiscoveryManager
import com.medialocker.app.core.network.LanSyncException
import com.medialocker.app.core.network.PinnedLanClient
import com.medialocker.app.data.db.MediaRepository
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.TimeUnit
import kotlin.math.abs

enum class SyncBadgeState {
    UNPAIRED,
    SYNCING,
    LAN_LIVE,
    FOLDER_READY,
    OFFLINE_PENDING,
    ATTENTION_REQUIRED,
}

data class SyncUiState(
    val badge: SyncBadgeState = SyncBadgeState.UNPAIRED,
    val paired: Boolean = false,
    val accountEmail: String? = null,
    val desktopName: String? = null,
    val activeLanHost: String? = null,
    val lanAddrs: List<String> = emptyList(),
    val folderConfigured: Boolean = false,
    val lastSyncAtMs: Long? = null,
    val lastTransport: String? = null,
    val lastError: String? = null,
    val clockSkewSeconds: Long? = null,
)

class SyncCoordinator(
    private val context: Context,
    private val credentialStore: SyncCredentialStore,
    private val repository: MediaRepository,
    private val discoveryManager: LanDiscoveryManager,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val syncMutex = Mutex()
    private val folderDriver = FolderSyncDriver(context, repository)

    private val _uiState = MutableStateFlow(buildUiState(credentialStore.getPairedAccount(), activeLan = null, syncing = false))
    val uiState: StateFlow<SyncUiState> = _uiState.asStateFlow()

    private var sseJob: Job? = null
    private var sseActiveCall: okhttp3.Call? = null

    fun refreshState() {
        _uiState.value = buildUiState(credentialStore.getPairedAccount(), _uiState.value.activeLanHost, syncing = false)
    }

    fun startForegroundServices() {
        discoveryManager.start()
        schedulePeriodicBackgroundSync()
        startLanEventStream()
        scope.launch { syncNow() }
    }

    fun stopForegroundServices() {
        stopLanEventStream()
        discoveryManager.stop()
    }

    fun scheduleImmediateSyncSoon() {
        scope.launch {
            syncNow()
        }
        val req = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "mlocker_sync_soon",
            ExistingWorkPolicy.REPLACE,
            req,
        )
    }

    private fun schedulePeriodicBackgroundSync() {
        val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            "mlocker_periodic_sync",
            ExistingPeriodicWorkPolicy.KEEP,
            req,
        )
    }

    suspend fun pairFromQr(qrUri: String, deviceName: String = Build.MODEL ?: "Android"): PairedAccountState {
        val parsed = PairingQrPayload.parse(qrUri)
            ?: throw IllegalArgumentException("Invalid MLocker QR code. Scan the QR code shown in Desktop Settings.")
        return pairManual(
            addrs = parsed.addrs,
            tlsPin = parsed.pin,
            code = parsed.code,
            desktopName = parsed.desktopName,
            deviceName = deviceName,
        )
    }

    suspend fun pairManual(
        addrs: List<String>,
        tlsPin: String,
        code: String,
        desktopName: String = "MLocker Desktop",
        deviceName: String = Build.MODEL ?: "Android",
    ): PairedAccountState {
        val (connectedAddr, resp) = PinnedLanClient.pair(addrs, tlsPin, code, deviceName)
        val mergedAddrs = (listOf(connectedAddr) + addrs).distinct()
        val existingFolder = credentialStore.getPairedAccount()?.folderTreeUri

        val state = PairedAccountState(
            token = resp.token,
            deviceId = resp.device.id,
            deviceName = resp.device.name,
            syncNamespaceId = resp.syncNamespaceId,
            desktopDeviceId = resp.desktopDeviceId,
            folderKeyBase64 = resp.folderKeyBase64,
            tlsPin = tlsPin,
            accountEmail = resp.account.email ?: resp.account.name ?: "Local Account",
            desktopName = desktopName,
            lanAddrs = mergedAddrs,
            folderTreeUri = existingFolder,
            lanCursor = 0,
            exportedOutboxSeq = 0L,
            outgoingFolderSeq = 0,
            peerFolderCursors = emptyMap(),
            lastSyncAtMs = System.currentTimeMillis(),
            lastSyncTransport = "lan",
            lastError = null,
        )
        credentialStore.savePairedAccount(state)
        // Ensure any items created offline before pairing are queued for initial sync
        repository.markAllOutboxUnpushed()
        refreshState()
        startLanEventStream()
        syncNow()
        return state
    }

    fun setSyncFolderUri(uriString: String?) {
        credentialStore.updateSyncProgress(
            folderTreeUri = uriString,
            clearFolderTreeUri = uriString == null,
            clearError = true,
        )
        refreshState()
        if (uriString != null) {
            scope.launch { syncNow() }
        }
    }

    fun updateCustomLanHost(hostPort: String) {
        val clean = hostPort.trim()
        val account = credentialStore.getPairedAccount() ?: return
        if (clean.isEmpty()) return
        val next = (listOf(clean) + account.lanAddrs).distinct()
        credentialStore.updateSyncProgress(lanAddrs = next, clearError = true)
        refreshState()
        startLanEventStream()
        scope.launch { syncNow() }
    }

    fun disconnectAccount() {
        stopLanEventStream()
        credentialStore.clearPairedAccount()
        WorkManager.getInstance(context).cancelUniqueWork("mlocker_periodic_sync")
        _uiState.value = SyncUiState(badge = SyncBadgeState.UNPAIRED, paired = false)
    }

    /**
     * Runs a complete 1+2 sync cycle (LAN P2P if reachable, plus Syncthing Folder
     * delta sync if configured). Serialized via mutex to prevent races.
     */
    suspend fun syncNow(): Boolean = syncMutex.withLock {
        var account = credentialStore.getPairedAccount() ?: return false
        _uiState.value = buildUiState(account, _uiState.value.activeLanHost, syncing = true)

        var lanHost: String? = null
        var transportUsed: String? = null
        var clockSkewSec: Long? = null
        var errorMsg: String? = null

        // --- Option 1: Direct LAN TLS Sync ---
        val candidateAddrs = buildCandidateAddresses(account)
        if (candidateAddrs.isNotEmpty()) {
            val reachable = PinnedLanClient.findReachableHost(candidateAddrs, account.tlsPin)
            if (reachable != null) {
                lanHost = reachable
                try {
                    // 1. Push pending local outbox changes + v2 history bundle
                    var historySent = false
                    for (round in 0 until 100) {
                        val pending = repository.getPendingLanOutbox(200)
                        if (pending.isEmpty() && historySent) break
                        val wire = if (pending.isNotEmpty()) repository.buildOutgoingWireChanges(pending) else emptyList()
                        val bundle = if (!historySent) repository.buildHistoryBundle() else null
                        historySent = true
                        val hasHistory = bundle != null && (bundle.providerRefs.isNotEmpty() || bundle.units.isNotEmpty() || bundle.events.isNotEmpty())
                        if (wire.isNotEmpty() || hasHistory) {
                            val pushRes = PinnedLanClient.push(reachable, account.tlsPin, account.token, wire, if (hasHistory) bundle else null)
                            repository.applyLanRemaps(pushRes.results)
                            clockSkewSec = checkClockSkew(pushRes.serverTimeMs)
                        }
                        if (pending.isNotEmpty()) {
                            repository.markLanOutboxPushedUpTo(pending.last().seq)
                        } else {
                            break
                        }
                    }

                    // 2. Pull remote Desktop changes since lanCursor (protocol=2 includes historyBundle on final page)
                    var cursor = account.lanCursor
                    for (round in 0 until 200) {
                        val page = PinnedLanClient.pull(reachable, account.tlsPin, account.token, cursor, protocol = 2)
                        clockSkewSec = checkClockSkew(page.serverTimeMs)
                        if (page.changes.isNotEmpty()) {
                            repository.applyIncomingChanges(page.changes, account.desktopDeviceId)
                        }
                        page.historyBundle?.let { bundle ->
                            repository.applyHistoryBundle(bundle)
                        }
                        cursor = page.cursor
                        credentialStore.updateSyncProgress(
                            lanCursor = cursor,
                            lanAddrs = (listOf(reachable) + account.lanAddrs).distinct(),
                            lastSyncAtMs = System.currentTimeMillis(),
                            lastSyncTransport = "lan",
                            clearError = true,
                        )
                        if (!page.more) break
                    }

                    account = credentialStore.getPairedAccount() ?: account
                    transportUsed = "lan"
                } catch (e: LanSyncException) {
                    errorMsg = e.message
                    credentialStore.updateSyncProgress(lastError = errorMsg)
                    if (e.isUnauthorized) {
                        _uiState.value = buildUiState(credentialStore.getPairedAccount(), null, syncing = false, clockSkewSec)
                        return false
                    }
                } catch (e: Exception) {
                    errorMsg = e.message ?: "LAN sync failed"
                }
            }
        }

        // --- Option 2: Syncthing Encrypted Folder Sync ---
        if (!account.folderTreeUri.isNullOrBlank()) {
            try {
                val (folderRes, updatedAccount) = folderDriver.sync(account)
                credentialStore.updateSyncProgress(
                    exportedOutboxSeq = updatedAccount.exportedOutboxSeq,
                    outgoingFolderSeq = updatedAccount.outgoingFolderSeq,
                    peerFolderCursors = updatedAccount.peerFolderCursors,
                    lastSyncAtMs = System.currentTimeMillis(),
                    lastSyncTransport = transportUsed ?: "folder",
                    clearError = errorMsg == null,
                )
                account = credentialStore.getPairedAccount() ?: updatedAccount
                if (transportUsed == null && (folderRes.importedChanges > 0 || folderRes.exportedChanges > 0 || errorMsg == null)) {
                    transportUsed = "folder"
                }
            } catch (e: Exception) {
                errorMsg = e.message ?: "Folder sync failed"
                credentialStore.updateSyncProgress(lastError = errorMsg)
            }
        }

        val finalAccount = credentialStore.getPairedAccount()
        _uiState.value = buildUiState(finalAccount, lanHost, syncing = false, clockSkewSec)
        return transportUsed != null
    }

    private fun startLanEventStream() {
        stopLanEventStream()
        val account = credentialStore.getPairedAccount() ?: return
        sseJob = scope.launch {
            var backoffMs = 2000L
            while (isActive) {
                val curAccount = credentialStore.getPairedAccount() ?: break
                val addrs = buildCandidateAddresses(curAccount)
                val reachable = PinnedLanClient.findReachableHost(addrs, curAccount.tlsPin)
                if (reachable == null) {
                    _uiState.value = buildUiState(curAccount, null, syncing = false, _uiState.value.clockSkewSeconds)
                    delay(backoffMs.coerceAtMost(20_000L))
                    backoffMs = (backoffMs * 2).coerceAtMost(20_000L)
                    continue
                }

                backoffMs = 2000L
                _uiState.value = buildUiState(curAccount, reachable, syncing = false, _uiState.value.clockSkewSeconds)
                try {
                    PinnedLanClient.listenEvents(
                        addr = reachable,
                        tlsPin = curAccount.tlsPin,
                        token = curAccount.token,
                        cursor = curAccount.lanCursor,
                        onChanges = {
                            scope.launch { syncNow() }
                        },
                        onCallCreated = { call ->
                            sseActiveCall = call
                        },
                        shouldStop = { !isActive },
                    )
                } catch (e: LanSyncException) {
                    if (e.isUnauthorized) {
                        credentialStore.updateSyncProgress(lastError = e.message)
                        _uiState.value = buildUiState(credentialStore.getPairedAccount(), null, syncing = false)
                        break
                    }
                } catch (_: Exception) {
                    // Reconnect cleanly after brief delay
                }
                delay(2000L)
            }
        }
    }

    private fun stopLanEventStream() {
        sseJob?.cancel()
        sseJob = null
        runCatching { sseActiveCall?.cancel() }
        sseActiveCall = null
    }

    private fun buildCandidateAddresses(account: PairedAccountState): List<String> {
        val discoveredForNs = discoveryManager.discovered.value
            .filter { it.namespaceId == null || it.namespaceId == account.syncNamespaceId }
            .map { it.hostPort }
        return (discoveredForNs + account.lanAddrs).distinct()
    }

    private fun checkClockSkew(serverTimeMs: Long): Long? {
        if (serverTimeMs <= 0L) return null
        val diffSec = abs(System.currentTimeMillis() - serverTimeMs) / 1000L
        return if (diffSec > 30L) diffSec else null
    }

    private fun buildUiState(
        account: PairedAccountState?,
        activeLan: String?,
        syncing: Boolean,
        clockSkew: Long? = null,
    ): SyncUiState {
        if (account == null) {
            return SyncUiState(badge = SyncBadgeState.UNPAIRED, paired = false)
        }
        val badge = when {
            syncing -> SyncBadgeState.SYNCING
            !account.lastError.isNullOrBlank() && activeLan == null -> SyncBadgeState.ATTENTION_REQUIRED
            activeLan != null -> SyncBadgeState.LAN_LIVE
            !account.folderTreeUri.isNullOrBlank() -> SyncBadgeState.FOLDER_READY
            else -> SyncBadgeState.OFFLINE_PENDING
        }
        return SyncUiState(
            badge = badge,
            paired = true,
            accountEmail = account.accountEmail,
            desktopName = account.desktopName,
            activeLanHost = activeLan,
            lanAddrs = account.lanAddrs,
            folderConfigured = !account.folderTreeUri.isNullOrBlank(),
            lastSyncAtMs = account.lastSyncAtMs,
            lastTransport = account.lastSyncTransport,
            lastError = account.lastError,
            clockSkewSeconds = clockSkew,
        )
    }
}

class SyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext as? com.medialocker.app.MLockerApp ?: return Result.success()
        app.syncCoordinator.syncNow()
        return Result.success()
    }
}
