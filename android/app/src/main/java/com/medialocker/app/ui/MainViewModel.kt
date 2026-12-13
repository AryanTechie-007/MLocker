package com.medialocker.app.ui

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.medialocker.app.MLockerApp
import com.medialocker.app.core.domain.DomainValidators
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.SessionAccounting
import com.medialocker.app.core.domain.SourceType
import com.medialocker.app.data.db.*
import com.medialocker.app.data.search.MediaSearchResult
import com.medialocker.app.data.sync.SyncUiState
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as MLockerApp
    private val repository = app.repository
    val syncCoordinator = app.syncCoordinator

    val allMedia: StateFlow<List<UserMediaEntity>> = repository.observeAllMedia()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val allSources: StateFlow<List<MediaSourceEntity>> = repository.observeAllSources()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val collections: StateFlow<List<CollectionEntity>> = repository.observeAllCollections()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val allCollectionItems: StateFlow<List<CollectionItemEntity>> = repository.observeAllCollectionItems()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val sealedSessions: StateFlow<List<ActivitySessionEntity>> = repository.observeSealedSessions()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val activeSession: StateFlow<ActivitySessionEntity?> = repository.observeActiveSession()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    val pendingSyncCount: StateFlow<Int> = repository.observePendingLanCount()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 0)

    val syncState: StateFlow<SyncUiState> = syncCoordinator.uiState

    private val _searchResults = MutableStateFlow<List<MediaSearchResult>>(emptyList())
    val searchResults: StateFlow<List<MediaSearchResult>> = _searchResults.asStateFlow()

    private val _searching = MutableStateFlow(false)
    val searching: StateFlow<Boolean> = _searching.asStateFlow()

    private val _toastMessage = MutableStateFlow<String?>(null)
    val toastMessage: StateFlow<String?> = _toastMessage.asStateFlow()

    private var heartbeatJob: Job? = null

    init {
        viewModelScope.launch {
            activeSession.collect { session ->
                if (session != null && session.status == "active") {
                    startHeartbeatLoop(session.id)
                } else {
                    heartbeatJob?.cancel()
                    heartbeatJob = null
                }
            }
        }
    }

    private fun startHeartbeatLoop(sessionId: String) {
        heartbeatJob?.cancel()
        heartbeatJob = viewModelScope.launch {
            while (isActive) {
                delay(SessionAccounting.NOMINAL_HEARTBEAT_SECONDS * 1000L)
                repository.heartbeatSession(sessionId, isFocused = true)
            }
        }
    }

    fun clearToast() {
        _toastMessage.value = null
    }

    private fun showToast(msg: String) {
        _toastMessage.value = msg
    }

    fun mediaByIdFlow(id: String): Flow<UserMediaEntity?> = repository.observeMediaById(id)
    fun sourcesForMediaFlow(mediaId: String): Flow<List<MediaSourceEntity>> =
        repository.observeSourcesForMedia(mediaId)
    fun sessionsForMediaFlow(mediaId: String): Flow<List<ActivitySessionEntity>> =
        repository.observeSessionsForMedia(mediaId)

    fun quickIncrement(mediaId: String) {
        viewModelScope.launch { repository.quickIncrementProgress(mediaId) }
    }

    fun toggleFavorite(mediaId: String) {
        viewModelScope.launch { repository.toggleFavorite(mediaId) }
    }

    fun updateMedia(item: UserMediaEntity) {
        viewModelScope.launch {
            repository.updateMedia(item)
            showToast("Saved changes")
        }
    }

    fun deleteMedia(mediaId: String, onDone: () -> Unit = {}) {
        viewModelScope.launch {
            repository.deleteMedia(mediaId)
            showToast("Removed from library")
            onDone()
        }
    }

    fun addManualMedia(
        mediaType: MediaType,
        title: String,
        status: MediaStatus,
        year: Int?,
        totalUnits: Int?,
    ) {
        viewModelScope.launch {
            runCatching {
                repository.addOrUpdateMedia(
                    mediaType = mediaType,
                    title = title,
                    externalSource = "manual",
                    year = year,
                    status = status,
                    totalEpisodes = if (mediaType == MediaType.TV || mediaType == MediaType.ANIME) totalUnits else null,
                    totalChapters = if (mediaType == MediaType.MANGA || mediaType == MediaType.NOVEL) totalUnits else null,
                )
            }.onSuccess {
                showToast("Added \"${it.title}\"")
            }.onFailure {
                showToast(it.message ?: "Could not add title")
            }
        }
    }

    fun addSearchResult(result: MediaSearchResult) {
        viewModelScope.launch {
            runCatching {
                repository.addOrUpdateMedia(
                    mediaType = result.mediaType,
                    title = result.title,
                    externalId = result.externalId,
                    externalSource = result.externalSource,
                    posterUrl = result.posterUrl,
                    year = result.year,
                    genres = result.genres,
                    overview = result.overview,
                    totalEpisodes = result.totalEpisodes,
                    totalChapters = result.totalChapters,
                )
            }.onSuccess {
                showToast("Added \"${result.title}\" to library")
            }.onFailure {
                showToast(it.message ?: "Failed to add item")
            }
        }
    }

    fun runSearch(query: String, category: MediaType?) {
        viewModelScope.launch {
            _searching.value = true
            try {
                _searchResults.value = app.searchService.search(query, category)
            } finally {
                _searching.value = false
            }
        }
    }

    fun addSource(mediaId: String, name: String, url: String, type: SourceType) {
        viewModelScope.launch {
            runCatching { repository.addSource(mediaId, name, url, type) }
                .onSuccess { showToast("Source saved") }
                .onFailure { showToast(it.message ?: "Invalid URL") }
        }
    }

    fun deleteSource(sourceId: String) {
        viewModelScope.launch {
            repository.deleteSource(sourceId)
            showToast("Source removed")
        }
    }

    fun launchExternalUrlSafe(context: Context, rawUrl: String) {
        if (!DomainValidators.isValidSourceUrl(rawUrl)) {
            showToast("Blocked unsafe URL scheme")
            return
        }
        val uri = Uri.parse(rawUrl.trim())
        runCatching {
            CustomTabsIntent.Builder().build().launchUrl(context, uri)
        }.onFailure {
            runCatching {
                context.startActivity(Intent(Intent.ACTION_VIEW, uri))
            }.onFailure {
                showToast("No browser app available to open link")
            }
        }
    }

    fun createCollection(name: String, description: String?) {
        viewModelScope.launch {
            runCatching { repository.createCollection(name, description) }
                .onSuccess { showToast("Collection created") }
                .onFailure { showToast(it.message ?: "Could not create collection") }
        }
    }

    fun deleteCollection(collectionId: String) {
        viewModelScope.launch {
            repository.deleteCollection(collectionId)
            showToast("Collection deleted")
        }
    }

    fun addItemToCollection(collectionId: String, mediaId: String) {
        viewModelScope.launch {
            repository.addItemToCollection(collectionId, mediaId)
            showToast("Added to collection")
        }
    }

    fun removeItemFromCollection(collectionId: String, mediaId: String) {
        viewModelScope.launch { repository.removeItemFromCollection(collectionId, mediaId) }
    }

    fun startSession(mediaId: String, sourceId: String? = null) {
        viewModelScope.launch { repository.startSession(mediaId, sourceId) }
    }

    fun pauseOrResumeSession(sessionId: String, pause: Boolean) {
        viewModelScope.launch { repository.pauseOrResumeSession(sessionId, pause) }
    }

    fun stopSession(sessionId: String, discard: Boolean = false) {
        viewModelScope.launch {
            repository.stopSession(sessionId, discard)
            showToast(if (discard) "Session discarded" else "Session saved")
        }
    }

    fun logManualSession(mediaId: String, minutes: Int, notes: String?, progressEnd: Int?) {
        viewModelScope.launch {
            repository.logManualSession(mediaId, minutes, notes, progressEnd)
            showToast("Session logged")
        }
    }

    fun deleteSession(sessionId: String) {
        viewModelScope.launch {
            repository.deleteSession(sessionId)
            showToast("Session deleted")
        }
    }

    fun pairFromQr(rawUri: String, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            runCatching { syncCoordinator.pairFromQr(rawUri) }
                .onSuccess {
                    showToast("Paired to ${it.accountEmail}")
                    onSuccess()
                }
                .onFailure {
                    showToast(it.message ?: "QR pairing failed")
                }
        }
    }

    fun pairManual(addrsText: String, pin: String, code: String, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            val addrs = addrsText.split(",").map { it.trim() }.filter { it.isNotEmpty() }
            runCatching { syncCoordinator.pairManual(addrs, pin.trim(), code.trim()) }
                .onSuccess {
                    showToast("Paired to ${it.accountEmail}")
                    onSuccess()
                }
                .onFailure {
                    showToast(it.message ?: "Pairing failed")
                }
        }
    }

    fun syncNow() {
        viewModelScope.launch {
            val synced = syncCoordinator.syncNow()
            if (synced) showToast("Synced with Desktop / Folder")
        }
    }

    fun setSyncFolderUri(uriString: String?) {
        syncCoordinator.setSyncFolderUri(uriString)
        showToast(if (uriString != null) "Sync folder connected" else "Sync folder cleared")
    }

    fun updateCustomLanHost(hostPort: String) {
        syncCoordinator.updateCustomLanHost(hostPort)
        showToast("LAN host updated")
    }

    fun disconnectAccount() {
        syncCoordinator.disconnectAccount()
        showToast("Disconnected from Desktop")
    }

    fun exportBackup(uri: Uri) {
        viewModelScope.launch {
            runCatching { app.backupManager.exportToUri(uri) }
                .onSuccess { showToast("Exported ${it.mediaItems} titles") }
                .onFailure { showToast(it.message ?: "Export failed") }
        }
    }

    fun importBackup(uri: Uri) {
        viewModelScope.launch {
            runCatching { app.backupManager.importFromUri(uri) }
                .onSuccess { showToast("Imported $it new title(s)") }
                .onFailure { showToast(it.message ?: "Import failed") }
        }
    }
}
