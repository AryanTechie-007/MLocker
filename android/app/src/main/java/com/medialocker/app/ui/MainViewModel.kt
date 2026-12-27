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
import com.medialocker.app.core.domain.DuplicateMatchGroup
import com.medialocker.app.core.domain.EcosystemEngine
import com.medialocker.app.core.domain.MetadataRefresh
import com.medialocker.app.core.domain.RefreshableMetadataSnapshot
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.ReaderTrackingRules
import com.medialocker.app.core.domain.SessionAccounting
import com.medialocker.app.core.domain.SourceType
import com.medialocker.app.core.domain.TasteCompatibilityResult
import com.medialocker.app.core.domain.TasteProfileResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import com.medialocker.app.data.db.*
import com.medialocker.app.data.backup.ImportPreviewResult
import com.medialocker.app.data.search.MediaSearchResult
import com.medialocker.app.data.sync.SyncUiState
import com.medialocker.app.data.tracking.AppearancePrefs
import com.medialocker.app.data.tracking.CustomThemeSpec
import com.medialocker.app.data.tracking.ApprovedAppLink
import com.medialocker.app.data.tracking.CustomTabsTracker
import com.medialocker.app.data.tracking.ServiceSessionStatus
import com.medialocker.app.data.tracking.ServiceTrackingMode
import com.medialocker.app.data.tracking.TrackedSessionService
import com.medialocker.app.data.tracking.TrackingSettingsState
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as MLockerApp
    private val repository = app.repository
    val syncCoordinator = app.syncCoordinator

    private val _mediaLoaded = MutableStateFlow(false)
    val mediaLoaded: StateFlow<Boolean> = _mediaLoaded.asStateFlow()

    val allMedia: StateFlow<List<UserMediaEntity>> = repository.observeAllMedia()
        .onEach { _mediaLoaded.value = true }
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
    val trackingSettings: StateFlow<TrackingSettingsState> = app.trackingPrefs.state
    val serviceSessionStatus: StateFlow<ServiceSessionStatus> = TrackedSessionService.status

    private val _searchResults = MutableStateFlow<List<MediaSearchResult>>(emptyList())
    val searchResults: StateFlow<List<MediaSearchResult>> = _searchResults.asStateFlow()

    private val _searching = MutableStateFlow(false)
    val searching: StateFlow<Boolean> = _searching.asStateFlow()

    private val _toastMessage = MutableStateFlow<String?>(null)
    val toastMessage: StateFlow<String?> = _toastMessage.asStateFlow()

    private val _pendingSharedUrl = MutableStateFlow<String?>(null)
    val pendingSharedUrl: StateFlow<String?> = _pendingSharedUrl.asStateFlow()

    private val _pendingShareSubject = MutableStateFlow<String?>(null)
    val pendingShareSubject: StateFlow<String?> = _pendingShareSubject.asStateFlow()

    private val _pendingShareRawText = MutableStateFlow<String?>(null)
    val pendingShareRawText: StateFlow<String?> = _pendingShareRawText.asStateFlow()

    private val _tasteComparison = MutableStateFlow<TasteCompatibilityResult?>(null)
    val tasteComparison: StateFlow<TasteCompatibilityResult?> = _tasteComparison.asStateFlow()

    private val _importPreview = MutableStateFlow<ImportPreviewResult?>(null)
    val importPreview: StateFlow<ImportPreviewResult?> = _importPreview.asStateFlow()

    private val _duplicateGroups = MutableStateFlow<List<DuplicateMatchGroup>>(emptyList())
    val duplicateGroups: StateFlow<List<DuplicateMatchGroup>> = _duplicateGroups.asStateFlow()

    private val _appInForeground = MutableStateFlow(true)
    private var readerOwnsSession: Boolean = false

    private var heartbeatJob: Job? = null

    init {
        viewModelScope.launch {
            combine(activeSession, _appInForeground, serviceSessionStatus) { session, inFg, svc ->
                Triple(session, inFg, svc.running)
            }.collect { (session, inFg, svcRunning) ->
                if (session != null && session.status == "active" && !svcRunning && !readerOwnsSession && inFg) {
                    startHeartbeatLoop(session.id)
                } else {
                    heartbeatJob?.cancel()
                    heartbeatJob = null
                }
            }
        }
    }

    fun setAppForeground(inForeground: Boolean) {
        _appInForeground.value = inForeground
    }

    fun setReaderOwnsSession(active: Boolean) {
        readerOwnsSession = active
        if (active) {
            heartbeatJob?.cancel()
            heartbeatJob = null
        }
    }

    fun handleIncomingShareText(rawText: String?, subject: String? = null) {
        val extracted = ReaderTrackingRules.extractSharedHttpUrl(rawText)
        if (extracted != null) {
            _pendingShareRawText.value = rawText
            _pendingShareSubject.value = subject
            _pendingSharedUrl.value = extracted
        } else if (!rawText.isNullOrBlank()) {
            showToast("Shared text did not contain a valid http/https link")
        }
    }

    fun clearPendingSharedUrl() {
        _pendingSharedUrl.value = null
        _pendingShareSubject.value = null
        _pendingShareRawText.value = null
    }

    fun quickAddFromShare(
        title: String,
        mediaType: MediaType,
        status: MediaStatus,
        url: String,
        onDone: (mediaId: String, openReader: Boolean) -> Unit,
    ) {
        val cleanTitle = title.trim()
        if (cleanTitle.isEmpty()) {
            showToast("Enter a title first")
            return
        }
        viewModelScope.launch {
            runCatching {
                val norm = DomainValidators.normalizeTitle(cleanTitle)
                val existing = allMedia.value.firstOrNull {
                    it.mediaType == mediaType.wire && DomainValidators.normalizeTitle(it.title) == norm
                }
                val item = existing ?: repository.addOrUpdateMedia(
                    mediaType = mediaType,
                    title = cleanTitle,
                    externalSource = "manual",
                    status = status,
                )
                val domain = DomainValidators.extractNormalizedDomain(url)
                if (DomainValidators.isValidSourceUrl(url)) {
                    val srcType = when (mediaType) {
                        MediaType.MANGA, MediaType.NOVEL -> SourceType.READER
                        MediaType.GAME -> SourceType.GAME
                        else -> SourceType.STREAM
                    }
                    repository.addSource(item.id, domain.ifEmpty { "Shared Link" }, url, srcType)
                }
                Triple(item, existing == null, ReaderTrackingRules.isTrackableMediaStatus(item.status))
            }.onSuccess { (item, created, trackable) ->
                showToast(if (created) "Added \"${item.title}\" & linked URL" else "Linked URL to \"${item.title}\"")
                clearPendingSharedUrl()
                onDone(item.id, trackable)
            }.onFailure {
                showToast(it.message ?: "Could not save shared title")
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
        viewModelScope.launch {
            runCatching { repository.startSession(mediaId, sourceId) }
                .onFailure { showToast(it.message ?: "Completed titles are not tracked.") }
        }
    }

    suspend fun startReaderSession(mediaId: String, sourceId: String? = null): String? {
        readerOwnsSession = true
        heartbeatJob?.cancel()
        heartbeatJob = null
        if (serviceSessionStatus.value.running) {
            TrackedSessionService.stop(getApplication())
        }
        return runCatching { repository.startSession(mediaId, sourceId).id }
            .onFailure { showToast(it.message ?: "Completed titles are not tracked.") }
            .getOrNull()
    }

    fun heartbeatSession(sessionId: String, isFocused: Boolean) {
        viewModelScope.launch { repository.heartbeatSession(sessionId, isFocused = isFocused) }
    }

    fun updateSourceUrl(sourceId: String, newUrl: String) {
        viewModelScope.launch {
            runCatching { repository.updateSourceUrl(sourceId, newUrl) }
                .onSuccess { showToast("Saved link updated") }
                .onFailure { showToast(it.message ?: "Could not update link") }
        }
    }

    fun launchTrackedCustomTab(
        context: Context,
        mediaId: String,
        mediaTitle: String,
        sourceId: String?,
        rawUrl: String,
    ) {
        if (!DomainValidators.isValidSourceUrl(rawUrl)) {
            showToast("Blocked unsafe URL scheme")
            return
        }
        viewModelScope.launch {
            val session = runCatching { repository.startSession(mediaId, sourceId) }
                .onFailure { showToast(it.message ?: "Completed titles are not tracked.") }
                .getOrNull() ?: return@launch
            TrackedSessionService.start(
                context = context,
                sessionId = session.id,
                mediaId = mediaId,
                mediaTitle = mediaTitle,
                mode = ServiceTrackingMode.CUSTOM_TAB,
            )
            val launched = CustomTabsTracker.launchTrackedCustomTab(context, rawUrl)
            if (!launched) {
                showToast("No browser app available to open link")
                TrackedSessionService.stop(context)
            }
        }
    }

    fun startAppUsageTracking(
        context: Context,
        mediaId: String,
        mediaTitle: String,
        packageName: String,
        packageLabel: String,
    ) {
        viewModelScope.launch {
            val session = runCatching { repository.startSession(mediaId, null) }
                .onFailure { showToast(it.message ?: "Completed titles are not tracked.") }
                .getOrNull() ?: return@launch
            TrackedSessionService.start(
                context = context,
                sessionId = session.id,
                mediaId = mediaId,
                mediaTitle = mediaTitle,
                mode = ServiceTrackingMode.APP_USAGE,
                approvedPackages = listOf(packageName),
                packageLabel = packageLabel,
            )
            showToast("Tracking $packageLabel for \"$mediaTitle\"")
        }
    }

    fun stopForegroundTracking(context: Context) {
        TrackedSessionService.stop(context)
        CustomTabsTracker.unbind(context)
    }

    fun setIdleCutoffSeconds(seconds: Int) = app.trackingPrefs.setIdleCutoffSeconds(seconds)
    fun setKeepScreenOnInReader(enabled: Boolean) = app.trackingPrefs.setKeepScreenOn(enabled)
    fun setBlockOffDomainRedirects(enabled: Boolean) = app.trackingPrefs.setBlockOffDomainRedirects(enabled)
    fun setAchievementsEnabled(enabled: Boolean) = app.trackingPrefs.setAchievementsEnabled(enabled)
    fun setThemePaletteId(id: String) = app.trackingPrefs.setThemePaletteId(id)
    fun setCustomTheme(spec: CustomThemeSpec) = app.trackingPrefs.setCustomTheme(spec)
    fun deleteCustomTheme(id: String) = app.trackingPrefs.deleteCustomTheme(id)
    fun updateAppearance(transform: (AppearancePrefs) -> AppearancePrefs) = app.trackingPrefs.updateAppearance(transform)
    fun setBackgroundImage(uri: Uri, displayName: String?) {
        viewModelScope.launch {
            runCatching { app.trackingPrefs.saveBackgroundImage(uri, displayName) }
                .onSuccess { showToast("Background updated — Glassmorphism & readable text enabled") }
                .onFailure { showToast(it.message ?: "Could not load background media") }
        }
    }
    fun clearBackgroundImage() {
        app.trackingPrefs.clearBackgroundImage()
        showToast("Background media removed")
    }
    fun resetAppearance() {
        app.trackingPrefs.resetAppearance()
        showToast("Background & glass reset to defaults")
    }
    fun upsertApprovedApp(link: ApprovedAppLink) = app.trackingPrefs.upsertApprovedApp(link)
    fun removeApprovedApp(packageName: String) = app.trackingPrefs.removeApprovedApp(packageName)

    // --- v4.1 Decision Engine Feedback ---
    fun saveDecisionFeedback(
        id: String?,
        title: String,
        mediaType: String,
        kind: String,
        genres: List<String>,
        snoozeDays: Int = 7,
    ) {
        app.trackingPrefs.upsertDecisionFeedback(id, title, mediaType, kind, genres, snoozeDays)
        val msg = when (kind) {
            "more_like_this" -> "Boosting similar titles"
            "not_in_mood" -> "Snoozed for $snoozeDays days"
            "watched_elsewhere" -> "Marked as already seen"
            "not_interested" -> "Hidden from What Next?"
            "want_shorter" -> "Preferring shorter picks"
            else -> "Preference saved"
        }
        showToast(msg)
    }

    fun removeDecisionFeedback(key: String) {
        app.trackingPrefs.removeDecisionFeedback(key)
        showToast("Preference updated")
    }

    fun clearDecisionFeedback() {
        app.trackingPrefs.clearDecisionFeedback()
        showToast("Recommendation feedback reset")
    }

    fun addReleaseAlert(title: String, scheduledAtMs: Long, notes: String? = null) {
        app.trackingPrefs.addReleaseAlert(title, scheduledAtMs, notes)
        showToast("Release alert saved")
    }

    fun removeReleaseAlert(id: String) {
        app.trackingPrefs.removeReleaseAlert(id)
        showToast("Release alert removed")
    }

    fun snoozeReleaseAlert(id: String, preset: String) {
        app.trackingPrefs.snoozeReleaseAlert(id, preset)
        showToast("Snoozed alert for $preset")
    }

    fun dismissReleaseAlert(id: String) {
        app.trackingPrefs.dismissReleaseAlert(id)
        showToast("Alert dismissed")
    }

    fun resetReleaseAlertFilters() {
        app.trackingPrefs.resetReleaseAlertFilters()
        showToast("Snoozed and dismissed alerts restored")
    }

    fun setQuietHours(config: com.medialocker.app.core.domain.QuietHoursConfig) {
        app.trackingPrefs.setQuietHours(config)
    }

    fun dismissOnboarding() {
        app.trackingPrefs.setOnboardingDismissed(true)
    }

    fun addFranchise(name: String) {
        app.trackingPrefs.addFranchise(name)
        showToast("Franchise map created")
    }

    fun deleteFranchise(id: String) {
        app.trackingPrefs.deleteFranchise(id)
        showToast("Franchise removed")
    }

    fun addFranchiseEntry(franchiseId: String, title: String, relationType: String) {
        app.trackingPrefs.addFranchiseEntry(franchiseId, title, relationType)
        showToast("Added franchise entry")
    }

    fun addSmartRule(rule: com.medialocker.app.core.domain.SavedSmartCollectionRule) {
        app.trackingPrefs.addSmartRule(rule)
        showToast("Smart rule saved")
    }

    fun deleteSmartRule(id: String) {
        app.trackingPrefs.deleteSmartRule(id)
        showToast("Smart rule removed")
    }

    fun completeStandaloneSetup(displayName: String, username: String, pin: String?) {
        app.trackingPrefs.completeStandaloneSetup(displayName, username, pin)
        showToast("Welcome, ${displayName.trim().ifEmpty { "Archive Owner" }}!")
    }

    fun completeCompanionSetup() {
        app.trackingPrefs.completeCompanionSetup()
    }

    fun setAppMode(mode: String) {
        app.trackingPrefs.setAppMode(mode)
        showToast(if (mode == "standalone") "Switched to Standalone Phone App" else "Switched to Desktop Companion Mode")
    }

    fun updateLocalProfile(displayName: String, username: String) {
        app.trackingPrefs.updateLocalProfile(displayName, username)
        showToast("Local profile updated")
    }

    fun setLocalPin(pin: String): Boolean {
        val ok = app.trackingPrefs.setLocalPin(pin)
        showToast(if (ok) "Local App Lock PIN saved" else "PIN must be 4–8 digits")
        return ok
    }

    fun clearLocalPin() {
        app.trackingPrefs.clearLocalPin()
        showToast("Local App Lock PIN removed")
    }

    fun verifyLocalPin(pin: String): Boolean = app.trackingPrefs.verifyLocalPin(pin)

    // --- v4.0 Title-Unit-Event History Flows & Actions ---
    fun providerRefsForMediaFlow(mediaId: String): Flow<List<MediaProviderRefEntity>> =
        repository.observeProviderRefsForMedia(mediaId)

    fun unitsForMediaFlow(mediaId: String): Flow<List<MediaUnitEntity>> =
        repository.observeUnitsForMedia(mediaId)

    fun eventsForMediaFlow(mediaId: String): Flow<List<MediaEventEntity>> =
        repository.observeEventsForMedia(mediaId)

    fun generateBatchUnits(
        mediaId: String,
        kind: String,
        count: Int,
        startNumber: Int = 1,
        parentSeasonNumber: Int? = null,
        labels: List<String>? = null,
    ) {
        viewModelScope.launch {
            runCatching {
                repository.generateBatchUnits(
                    mediaId = mediaId,
                    kind = kind,
                    count = count,
                    startNumber = startNumber,
                    parentSeasonNumber = parentSeasonNumber,
                    labels = labels,
                )
            }.onSuccess {
                showToast("Updated units")
            }.onFailure {
                showToast(it.message ?: "Failed to create units")
            }
        }
    }

    fun recordMediaEvent(
        mediaId: String,
        type: String,
        unitId: String? = null,
        cycle: Int = 1,
        rating: Double? = null,
        note: String? = null,
    ) {
        viewModelScope.launch {
            runCatching {
                repository.recordMediaEvent(
                    mediaId = mediaId,
                    type = type,
                    unitId = unitId,
                    cycle = cycle,
                    rating = rating,
                    note = note,
                )
            }.onFailure {
                showToast(it.message ?: "Failed to record event")
            }
        }
    }

    fun deleteMediaEvent(mediaId: String, eventId: String) {
        viewModelScope.launch {
            runCatching { repository.tombstoneMediaEvent(mediaId, eventId) }
                .onSuccess { showToast("Event removed") }
                .onFailure { showToast(it.message ?: "Failed to remove event") }
        }
    }

    fun startNewRepeatCycle(mediaId: String, verb: String) {
        viewModelScope.launch {
            runCatching { repository.startNewRepeatCycle(mediaId, "Started $verb") }
                .onSuccess { cycle ->
                    if (cycle != null) showToast("$verb cycle $cycle started — history preserved")
                }
                .onFailure { showToast(it.message ?: "Failed to start repeat cycle") }
        }
    }

    fun addProviderRef(mediaId: String, provider: String, externalId: String) {
        viewModelScope.launch {
            runCatching { repository.addProviderRef(mediaId, provider, externalId) }
                .onSuccess { showToast("Provider reference linked") }
                .onFailure { showToast(it.message ?: "Failed to link provider") }
        }
    }

    fun deleteProviderRef(refId: String) {
        viewModelScope.launch {
            runCatching { repository.deleteProviderRef(refId) }
        }
    }

    // --- v4.6 Duplicate Detection & Merge ---
    fun scanDuplicates() {
        viewModelScope.launch {
            runCatching { repository.findDuplicateGroups() }
                .onSuccess { groups ->
                    _duplicateGroups.value = groups
                    showToast(if (groups.isEmpty()) "No duplicate titles found" else "Found ${groups.size} duplicate group(s)")
                }
                .onFailure { showToast(it.message ?: "Could not scan duplicates") }
        }
    }

    fun mergeDuplicateGroup(primaryId: String, duplicateIds: List<String>) {
        viewModelScope.launch {
            runCatching {
                var merged = 0
                for (dupId in duplicateIds) {
                    if (repository.mergeDuplicates(primaryId, dupId)) merged++
                }
                merged
            }.onSuccess { count ->
                showToast("Merged $count duplicate title(s)")
                _duplicateGroups.value = repository.findDuplicateGroups()
            }.onFailure {
                showToast(it.message ?: "Merge failed")
            }
        }
    }

    // --- v4.7 Metadata Refresh Manager ---
    fun refreshLibraryMetadata(mode: String, fields: List<String>) {
        viewModelScope.launch {
            val targets = allMedia.value.take(25)
            var updated = 0
            val jsonCodec = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }
            for (item in targets) {
                val mType = MediaType.fromWire(item.mediaType)
                val candidates = runCatching { app.searchService.search(item.title, mType) }.getOrDefault(emptyList())
                val normTarget = DomainValidators.normalizeTitle(item.title)
                val match = candidates.firstOrNull { DomainValidators.normalizeTitle(it.title) == normTarget } ?: continue
                val existingGenres = EcosystemEngine.parseList(item.genres)
                val res = MetadataRefresh.computePatch(
                    existing = RefreshableMetadataSnapshot(item.posterUrl, item.year, existingGenres, item.overview),
                    incoming = RefreshableMetadataSnapshot(match.posterUrl, match.year, match.genres, match.overview),
                    mode = mode,
                    fields = fields,
                )
                if (res.updatedFields.isEmpty()) continue
                repository.updateMedia(
                    item.copy(
                        posterUrl = res.patch.posterUrl,
                        year = res.patch.year,
                        genres = if (res.updatedFields.contains("genres")) {
                            jsonCodec.encodeToString(kotlinx.serialization.builtins.ListSerializer(kotlinx.serialization.serializer<String>()), res.patch.genres)
                        } else item.genres,
                        overview = res.patch.overview,
                    )
                )
                updated++
            }
            showToast("Refreshed $updated of ${targets.size} checked title(s)")
        }
    }

    fun clearTasteComparison() {
        _tasteComparison.value = null
    }

    fun exportTasteJson(uri: Uri, displayName: String, items: List<UserMediaEntity>) {
        viewModelScope.launch {
            runCatching {
                val profile = EcosystemEngine.buildTasteProfile(items)
                val payload = EcosystemEngine.exportPortableTaste(displayName, items, profile)
                withContext(Dispatchers.IO) {
                    app.contentResolver.openOutputStream(uri)?.use { out ->
                        out.write(payload.toByteArray(Charsets.UTF_8))
                    } ?: error("Could not open file for writing")
                }
            }.onSuccess {
                showToast("Exported .mltaste.json profile")
            }.onFailure {
                showToast(it.message ?: "Failed to export taste profile")
            }
        }
    }

    fun importAndCompareTaste(uri: Uri, localItems: List<UserMediaEntity>, localProfile: TasteProfileResult) {
        viewModelScope.launch {
            runCatching {
                val raw = withContext(Dispatchers.IO) {
                    val maxBytes = 2 * 1024 * 1024
                    app.contentResolver.openInputStream(uri)?.use { input ->
                        val out = java.io.ByteArrayOutputStream()
                        val buf = ByteArray(8192)
                        var total = 0
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            total += n
                            if (total > maxBytes) error("File exceeds 2 MB limit")
                            out.write(buf, 0, n)
                        }
                        String(out.toByteArray(), Charsets.UTF_8)
                    } ?: error("Could not read selected file")
                }
                EcosystemEngine.compareTasteJson(localItems, localProfile, raw)
                    ?: error("Not a valid .mltaste.json file")
            }.onSuccess { cmp ->
                _tasteComparison.value = cmp
                showToast("Compared with ${cmp.friendName}: ${cmp.scorePercent}%")
            }.onFailure {
                showToast(it.message ?: "Failed to compare friend taste file")
            }
        }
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

    fun previewBackupImport(uri: Uri) {
        viewModelScope.launch {
            runCatching { app.backupManager.previewFromUri(uri) }
                .onSuccess { _importPreview.value = it }
                .onFailure { showToast(it.message ?: "Could not preview backup archive") }
        }
    }

    fun clearImportPreview() {
        _importPreview.value = null
    }

    fun confirmBackupImport(defaultConflict: String, resolutions: Map<String, String>) {
        val pending = _importPreview.value ?: return
        _importPreview.value = null
        viewModelScope.launch {
            runCatching { app.backupManager.importFromUri(pending.sourceUri, defaultConflict, resolutions) }
                .onSuccess { res ->
                    val parts = buildList {
                        if (res.added > 0) add("${res.added} added")
                        if (res.updated > 0) add("${res.updated} updated")
                        if (res.skipped > 0) add("${res.skipped} skipped")
                    }
                    showToast(if (parts.isEmpty()) "Everything was already up to date" else "Import: ${parts.joinToString(", ")}")
                }
                .onFailure { showToast(it.message ?: "Import failed") }
        }
    }

    fun importBackup(uri: Uri) {
        previewBackupImport(uri)
    }
}
