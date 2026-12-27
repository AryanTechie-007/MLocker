package com.medialocker.app.data.db

import androidx.room.withTransaction
import com.medialocker.app.core.domain.*
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlin.math.max

class MediaRepository(
    private val db: MLockerDatabase,
    private val onLocalChange: () -> Unit = {},
) {
    private val dao = db.dao()
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    fun observeAllMedia(): Flow<List<UserMediaEntity>> = dao.observeAllMedia()
    fun observeMediaById(id: String): Flow<UserMediaEntity?> = dao.observeMediaById(id)
    fun observeSourcesForMedia(mediaId: String): Flow<List<MediaSourceEntity>> =
        dao.observeSourcesForMedia(mediaId)
    fun observeAllSources(): Flow<List<MediaSourceEntity>> = dao.observeAllSources()
    fun observeAllCollections(): Flow<List<CollectionEntity>> = dao.observeAllCollections()
    fun observeCollectionItems(collectionId: String): Flow<List<CollectionItemEntity>> =
        dao.observeCollectionItems(collectionId)
    fun observeAllCollectionItems(): Flow<List<CollectionItemEntity>> =
        dao.observeAllCollectionItems()
    fun observeSessionsForMedia(mediaId: String): Flow<List<ActivitySessionEntity>> =
        dao.observeSessionsForMedia(mediaId)
    fun observeSealedSessions(): Flow<List<ActivitySessionEntity>> = dao.observeSealedSessions()
    fun observeActiveSession(): Flow<ActivitySessionEntity?> = dao.observeActiveSession()
    fun observePendingLanCount(): Flow<Int> = dao.observePendingLanCount()

    private suspend fun recordOutbox(
        entity: SyncEntity,
        entityId: String,
        op: String,
        versionTs: Long,
    ) {
        if (op == "upsert") {
            dao.deleteTombstone(entity.wire, entityId)
        } else {
            dao.upsertTombstone(
                SyncTombstoneEntity(
                    entity = entity.wire,
                    entityId = entityId,
                    deletedAtMs = versionTs,
                    originDeviceId = null,
                )
            )
        }
        dao.insertOutbox(
            SyncOutboxEntity(
                entity = entity.wire,
                entityId = entityId,
                op = op,
                versionTs = versionTs,
                originDeviceId = null,
                changedAtIso = SyncConflictRules.epochMsToIso(versionTs),
                pushedToLan = false,
            )
        )
    }

    // -----------------------------------------------------------------------
    // Local User Mutations
    // -----------------------------------------------------------------------

    suspend fun addOrUpdateMedia(
        mediaType: MediaType,
        title: String,
        externalId: String? = null,
        externalSource: String? = "manual",
        posterUrl: String? = null,
        year: Int? = null,
        genres: List<String> = emptyList(),
        overview: String? = null,
        status: MediaStatus = MediaStatus.PLAN_TO_CONSUME,
        rating: Double? = null,
        review: String? = null,
        isFavorite: Boolean = false,
        totalEpisodes: Int? = null,
        watchedEpisodes: Int? = 0,
        totalChapters: Int? = null,
        readChapters: Int? = 0,
        hoursPlayed: Double? = 0.0,
        tags: List<String> = emptyList(),
    ): UserMediaEntity {
        val cleanTitle = title.trim().take(500)
        require(cleanTitle.isNotEmpty()) { "Title is required" }
        val safePoster = posterUrl?.takeIf { DomainValidators.isValidSourceUrl(it) }
        val now = System.currentTimeMillis()
        val extIdClean = externalId?.trim()?.takeIf { it.isNotEmpty() }

        val saved = db.withTransaction {
            val existing = if (extIdClean != null) {
                dao.getMediaByExternal(mediaType.wire, extIdClean)
            } else null

            val item = if (existing != null) {
                existing.copy(
                    status = status.wire,
                    rating = rating ?: existing.rating,
                    review = review ?: existing.review,
                    isFavorite = isFavorite || existing.isFavorite,
                    watchedEpisodes = watchedEpisodes ?: existing.watchedEpisodes,
                    readChapters = readChapters ?: existing.readChapters,
                    hoursPlayed = hoursPlayed ?: existing.hoursPlayed,
                    updatedAtMs = now,
                    lastOriginDeviceId = null,
                )
            } else {
                UserMediaEntity(
                    id = DomainValidators.newId("med"),
                    mediaType = mediaType.wire,
                    externalId = extIdClean,
                    externalSource = externalSource ?: "manual",
                    title = cleanTitle,
                    posterUrl = safePoster,
                    year = year,
                    genres = if (genres.isNotEmpty()) json.encodeToString(genres) else null,
                    overview = overview?.take(10000),
                    status = status.wire,
                    rating = rating?.coerceIn(0.0, 10.0),
                    review = review?.take(10000),
                    isFavorite = isFavorite,
                    totalEpisodes = totalEpisodes?.coerceIn(0, 100000),
                    watchedEpisodes = (watchedEpisodes ?: 0).coerceIn(0, 100000),
                    totalChapters = totalChapters?.coerceIn(0, 100000),
                    readChapters = (readChapters ?: 0).coerceIn(0, 100000),
                    hoursPlayed = (hoursPlayed ?: 0.0).coerceIn(0.0, 100000.0),
                    tags = if (tags.isNotEmpty()) json.encodeToString(tags) else null,
                    createdAtMs = now,
                    updatedAtMs = now,
                    lastOriginDeviceId = null,
                )
            }
            dao.upsertMedia(item)
            recordOutbox(SyncEntity.USER_MEDIA, item.id, "upsert", now)
            item
        }
        onLocalChange()
        return saved
    }

    suspend fun updateMedia(updated: UserMediaEntity) {
        val now = System.currentTimeMillis()
        val stamped = updated.copy(
            title = updated.title.trim().take(500),
            posterUrl = updated.posterUrl?.takeIf { DomainValidators.isValidSourceUrl(it) },
            rating = updated.rating?.coerceIn(0.0, 10.0),
            watchedEpisodes = updated.watchedEpisodes?.coerceIn(0, 100000),
            totalEpisodes = updated.totalEpisodes?.coerceIn(0, 100000),
            readChapters = updated.readChapters?.coerceIn(0, 100000),
            totalChapters = updated.totalChapters?.coerceIn(0, 100000),
            hoursPlayed = updated.hoursPlayed?.coerceIn(0.0, 100000.0),
            updatedAtMs = max(now, updated.updatedAtMs + 1),
            lastOriginDeviceId = null,
        )
        db.withTransaction {
            dao.upsertMedia(stamped)
            recordOutbox(SyncEntity.USER_MEDIA, stamped.id, "upsert", stamped.updatedAtMs)
            if (stamped.status == MediaStatus.COMPLETED.wire) {
                val openForItem = dao.getActiveOrPausedSessions().filter { it.userMediaId == stamped.id }
                for (old in openForItem) {
                    val sealed = old.copy(
                        status = "completed",
                        closeReason = "user_stop",
                        endedAtMs = old.lastHeartbeatAtMs ?: now,
                        updatedAtMs = now,
                        lastOriginDeviceId = null,
                    )
                    dao.upsertSession(sealed)
                    recordOutbox(SyncEntity.ACTIVITY_SESSION, sealed.id, "upsert", now)
                }
            }
        }
        onLocalChange()
    }

    suspend fun quickIncrementProgress(mediaId: String) {
        db.withTransaction {
            val item = dao.getMediaById(mediaId) ?: return@withTransaction
            val now = max(System.currentTimeMillis(), item.updatedAtMs + 1)
            val next = when (MediaType.fromWire(item.mediaType)) {
                MediaType.MANGA, MediaType.NOVEL -> {
                    val cur = item.readChapters ?: 0
                    val cap = item.totalChapters
                    val bumped = if (cap != null && cap > 0) minOf(cap, cur + 1) else cur + 1
                    val newStatus = if (cap != null && cap > 0 && bumped >= cap) {
                        MediaStatus.COMPLETED.wire
                    } else if (item.status == MediaStatus.PLAN_TO_CONSUME.wire) {
                        MediaStatus.IN_PROGRESS.wire
                    } else item.status
                    item.copy(readChapters = bumped, status = newStatus, updatedAtMs = now, lastOriginDeviceId = null)
                }
                MediaType.GAME -> {
                    val cur = item.hoursPlayed ?: 0.0
                    val newStatus = if (item.status == MediaStatus.PLAN_TO_CONSUME.wire) {
                        MediaStatus.IN_PROGRESS.wire
                    } else item.status
                    item.copy(hoursPlayed = cur + 1.0, status = newStatus, updatedAtMs = now, lastOriginDeviceId = null)
                }
                MediaType.MOVIE -> {
                    val newStatus = if (item.status == MediaStatus.COMPLETED.wire) {
                        MediaStatus.IN_PROGRESS.wire
                    } else MediaStatus.COMPLETED.wire
                    item.copy(status = newStatus, updatedAtMs = now, lastOriginDeviceId = null)
                }
                MediaType.TV, MediaType.ANIME -> {
                    val cur = item.watchedEpisodes ?: 0
                    val cap = item.totalEpisodes
                    val bumped = if (cap != null && cap > 0) minOf(cap, cur + 1) else cur + 1
                    val newStatus = if (cap != null && cap > 0 && bumped >= cap) {
                        MediaStatus.COMPLETED.wire
                    } else if (item.status == MediaStatus.PLAN_TO_CONSUME.wire) {
                        MediaStatus.IN_PROGRESS.wire
                    } else item.status
                    item.copy(watchedEpisodes = bumped, status = newStatus, updatedAtMs = now, lastOriginDeviceId = null)
                }
            }
            dao.upsertMedia(next)
            recordOutbox(SyncEntity.USER_MEDIA, next.id, "upsert", now)
            if (next.status == MediaStatus.COMPLETED.wire) {
                val openForItem = dao.getActiveOrPausedSessions().filter { it.userMediaId == next.id }
                for (old in openForItem) {
                    val sealed = old.copy(
                        status = "completed",
                        closeReason = "user_stop",
                        endedAtMs = old.lastHeartbeatAtMs ?: now,
                        updatedAtMs = now,
                        lastOriginDeviceId = null,
                    )
                    dao.upsertSession(sealed)
                    recordOutbox(SyncEntity.ACTIVITY_SESSION, sealed.id, "upsert", now)
                }
            }
        }
        onLocalChange()
    }

    suspend fun toggleFavorite(mediaId: String) {
        db.withTransaction {
            val item = dao.getMediaById(mediaId) ?: return@withTransaction
            val now = max(System.currentTimeMillis(), item.updatedAtMs + 1)
            val next = item.copy(isFavorite = !item.isFavorite, updatedAtMs = now, lastOriginDeviceId = null)
            dao.upsertMedia(next)
            recordOutbox(SyncEntity.USER_MEDIA, next.id, "upsert", now)
        }
        onLocalChange()
    }

    suspend fun deleteMedia(mediaId: String) {
        db.withTransaction {
            val item = dao.getMediaById(mediaId) ?: return@withTransaction
            val now = max(System.currentTimeMillis(), item.updatedAtMs + 1)
            val sources = dao.getSourcesForMedia(mediaId)
            val collItems = dao.getCollectionItemsForMedia(mediaId)
            val sessions = dao.getSealedSessionsForMedia(mediaId)
            dao.deleteMediaById(mediaId)
            for (s in sessions) recordOutbox(SyncEntity.ACTIVITY_SESSION, s.id, "delete", now)
            for (ci in collItems) recordOutbox(SyncEntity.COLLECTION_ITEM, ci.id, "delete", now)
            for (src in sources) recordOutbox(SyncEntity.MEDIA_SOURCE, src.id, "delete", now)
            recordOutbox(SyncEntity.USER_MEDIA, mediaId, "delete", now)
        }
        onLocalChange()
    }

    // -----------------------------------------------------------------------
    // External Sources
    // -----------------------------------------------------------------------

    suspend fun addSource(
        mediaId: String,
        name: String,
        url: String,
        sourceType: SourceType = SourceType.WEB,
    ): MediaSourceEntity {
        val trimmedUrl = url.trim()
        require(DomainValidators.isValidSourceUrl(trimmedUrl)) {
            "Only valid http:// and https:// URLs are allowed"
        }
        val cleanName = name.trim().take(100)
        require(cleanName.isNotEmpty()) { "Source name is required" }
        val now = System.currentTimeMillis()
        val domain = DomainValidators.extractNormalizedDomain(trimmedUrl)

        val saved = db.withTransaction {
            val existing = dao.getSourceByMediaAndUrl(mediaId, trimmedUrl)
            if (existing != null) return@withTransaction existing
            val src = MediaSourceEntity(
                id = DomainValidators.newId("src"),
                userMediaId = mediaId,
                name = cleanName,
                url = trimmedUrl,
                normalizedDomain = domain,
                sourceType = sourceType.wire,
                createdAtMs = now,
                updatedAtMs = now,
                lastOriginDeviceId = null,
            )
            dao.upsertSource(src)
            recordOutbox(SyncEntity.MEDIA_SOURCE, src.id, "upsert", now)
            src
        }
        onLocalChange()
        return saved
    }

    suspend fun getSessionOnce(sessionId: String): ActivitySessionEntity? =
        dao.getSessionById(sessionId)

    suspend fun updateSourceUrl(sourceId: String, newUrl: String) {
        val trimmedUrl = newUrl.trim()
        require(DomainValidators.isValidSourceUrl(trimmedUrl)) {
            "Only valid http:// and https:// URLs are allowed"
        }
        val changed = db.withTransaction {
            val existing = dao.getSourceById(sourceId) ?: return@withTransaction false
            val now = max(System.currentTimeMillis(), existing.updatedAtMs + 1)
            val updated = existing.copy(
                url = trimmedUrl,
                normalizedDomain = DomainValidators.extractNormalizedDomain(trimmedUrl),
                updatedAtMs = now,
                lastOriginDeviceId = null,
            )
            dao.upsertSource(updated)
            recordOutbox(SyncEntity.MEDIA_SOURCE, updated.id, "upsert", now)
            true
        }
        if (changed) onLocalChange()
    }

    suspend fun recoverOrphanedSessions() {
        val recovered = db.withTransaction {
            val open = dao.getActiveOrPausedSessions()
            if (open.isEmpty()) return@withTransaction false
            val now = System.currentTimeMillis()
            for (old in open) {
                val sealed = old.copy(
                    status = "recovered",
                    closeReason = "crash_recovery",
                    endedAtMs = old.lastHeartbeatAtMs ?: now,
                    updatedAtMs = now,
                    lastOriginDeviceId = null,
                )
                dao.upsertSession(sealed)
                recordOutbox(SyncEntity.ACTIVITY_SESSION, sealed.id, "upsert", now)
            }
            true
        }
        if (recovered) onLocalChange()
    }

    suspend fun deleteSource(sourceId: String) {
        db.withTransaction {
            val existing = dao.getSourceById(sourceId) ?: return@withTransaction
            val now = max(System.currentTimeMillis(), existing.updatedAtMs + 1)
            dao.deleteSourceById(sourceId)
            recordOutbox(SyncEntity.MEDIA_SOURCE, sourceId, "delete", now)
        }
        onLocalChange()
    }

    // -----------------------------------------------------------------------
    // Collections
    // -----------------------------------------------------------------------

    suspend fun createCollection(name: String, description: String? = null): CollectionEntity {
        val cleanName = name.trim().take(150)
        require(cleanName.isNotEmpty()) { "Collection name is required" }
        val now = System.currentTimeMillis()
        val created = db.withTransaction {
            val c = CollectionEntity(
                id = DomainValidators.newId("col"),
                name = cleanName,
                description = description?.trim()?.take(1000)?.ifEmpty { null },
                createdAtMs = now,
                updatedAtMs = now,
            )
            dao.upsertCollection(c)
            recordOutbox(SyncEntity.COLLECTION, c.id, "upsert", now)
            c
        }
        onLocalChange()
        return created
    }

    suspend fun deleteCollection(collectionId: String) {
        db.withTransaction {
            val existing = dao.getCollectionById(collectionId) ?: return@withTransaction
            val now = max(System.currentTimeMillis(), existing.updatedAtMs + 1)
            val items = dao.getCollectionItemsForCollection(collectionId)
            dao.deleteCollectionById(collectionId)
            for (ci in items) recordOutbox(SyncEntity.COLLECTION_ITEM, ci.id, "delete", now)
            recordOutbox(SyncEntity.COLLECTION, collectionId, "delete", now)
        }
        onLocalChange()
    }

    suspend fun addItemToCollection(collectionId: String, mediaId: String) {
        db.withTransaction {
            if (dao.getCollectionItemByPair(collectionId, mediaId) != null) return@withTransaction
            val count = dao.countItemsInCollection(collectionId)
            val now = System.currentTimeMillis()
            val item = CollectionItemEntity(
                id = DomainValidators.newId("cit"),
                collectionId = collectionId,
                userMediaId = mediaId,
                orderIndex = count,
                createdAtMs = now,
            )
            dao.upsertCollectionItem(item)
            recordOutbox(SyncEntity.COLLECTION_ITEM, item.id, "upsert", now)
        }
        onLocalChange()
    }

    suspend fun removeItemFromCollection(collectionId: String, mediaId: String) {
        db.withTransaction {
            val existing = dao.getCollectionItemByPair(collectionId, mediaId) ?: return@withTransaction
            val now = max(System.currentTimeMillis(), existing.createdAtMs + 1)
            dao.deleteCollectionItemById(existing.id)
            recordOutbox(SyncEntity.COLLECTION_ITEM, existing.id, "delete", now)
        }
        onLocalChange()
    }

    // -----------------------------------------------------------------------
    // Sessions (Mobile Tracking & Manual Logging)
    // -----------------------------------------------------------------------

    suspend fun startSession(mediaId: String, sourceId: String? = null): ActivitySessionEntity {
        val now = System.currentTimeMillis()
        return db.withTransaction {
            val media = dao.getMediaById(mediaId)
            if (media?.status == MediaStatus.COMPLETED.wire) {
                throw IllegalStateException("Completed titles are not tracked.")
            }
            // Seal any lingering active/paused session cleanly before starting a new one
            val open = dao.getActiveOrPausedSessions()
            for (old in open) {
                val sealed = old.copy(
                    status = "completed",
                    closeReason = "user_stop",
                    endedAtMs = old.lastHeartbeatAtMs ?: now,
                    updatedAtMs = now,
                    lastOriginDeviceId = null,
                )
                dao.upsertSession(sealed)
                recordOutbox(SyncEntity.ACTIVITY_SESSION, sealed.id, "upsert", now)
            }
            val session = ActivitySessionEntity(
                id = DomainValidators.newId("ses"),
                userMediaId = mediaId,
                sourceId = sourceId,
                startedAtMs = now,
                lastHeartbeatAtMs = now,
                activeSeconds = 0,
                lastSequenceNumber = 0,
                sourceType = "mobile",
                isManual = false,
                status = "active",
                createdAtMs = now,
                updatedAtMs = now,
            )
            dao.upsertSession(session)
            session
        }
    }

    suspend fun heartbeatSession(sessionId: String, isFocused: Boolean = true): ActivitySessionEntity? {
        return db.withTransaction {
            val current = dao.getSessionById(sessionId) ?: return@withTransaction null
            if (current.status != "active") return@withTransaction current
            val now = System.currentTimeMillis()
            val media = dao.getMediaById(current.userMediaId)
            if (media?.status == MediaStatus.COMPLETED.wire) {
                val sealed = current.copy(
                    status = "completed",
                    closeReason = "user_stop",
                    endedAtMs = current.lastHeartbeatAtMs ?: now,
                    updatedAtMs = now,
                    lastOriginDeviceId = null,
                )
                dao.upsertSession(sealed)
                recordOutbox(SyncEntity.ACTIVITY_SESSION, sealed.id, "upsert", now)
                return@withTransaction sealed
            }
            val newSeconds = SessionAccounting.creditPulse(
                currentActiveSeconds = current.activeSeconds,
                lastHeartbeatMs = current.lastHeartbeatAtMs,
                nowMs = now,
                clientDeltaSeconds = SessionAccounting.NOMINAL_HEARTBEAT_SECONDS,
                isFocused = isFocused,
            )
            val updated = current.copy(
                activeSeconds = newSeconds,
                lastHeartbeatAtMs = now,
                lastSequenceNumber = current.lastSequenceNumber + 1,
                updatedAtMs = now,
            )
            dao.upsertSession(updated)
            updated
        }
    }

    suspend fun pauseOrResumeSession(sessionId: String, pause: Boolean) {
        db.withTransaction {
            val current = dao.getSessionById(sessionId) ?: return@withTransaction
            val now = System.currentTimeMillis()
            val targetStatus = if (pause) "paused" else "active"
            dao.upsertSession(
                current.copy(
                    status = targetStatus,
                    lastHeartbeatAtMs = now,
                    updatedAtMs = now,
                )
            )
        }
    }

    suspend fun stopSession(sessionId: String, discard: Boolean = false, notes: String? = null) {
        val sealedChanged = db.withTransaction {
            val current = dao.getSessionById(sessionId) ?: return@withTransaction false
            if (discard) {
                dao.deleteSessionById(sessionId)
                return@withTransaction false
            }
            val now = System.currentTimeMillis()
            val sealed = current.copy(
                status = "completed",
                closeReason = "user_stop",
                endedAtMs = now,
                notes = notes?.trim()?.take(2000)?.ifEmpty { null } ?: current.notes,
                updatedAtMs = now,
                lastOriginDeviceId = null,
            )
            dao.upsertSession(sealed)
            recordOutbox(SyncEntity.ACTIVITY_SESSION, sealed.id, "upsert", now)
            true
        }
        if (sealedChanged) onLocalChange()
    }

    suspend fun logManualSession(
        mediaId: String,
        durationMinutes: Int,
        notes: String? = null,
        progressEnd: Int? = null,
    ) {
        val activeSeconds = (durationMinutes * 60).coerceIn(60, 86400)
        val now = System.currentTimeMillis()
        val startMs = now - activeSeconds * 1000L
        db.withTransaction {
            val session = ActivitySessionEntity(
                id = DomainValidators.newId("ses"),
                userMediaId = mediaId,
                startedAtMs = startMs,
                endedAtMs = now,
                lastHeartbeatAtMs = now,
                activeSeconds = activeSeconds,
                sourceType = "manual",
                isManual = true,
                status = "completed",
                closeReason = "manual_entry",
                notes = notes?.trim()?.take(2000)?.ifEmpty { null },
                progressEnd = progressEnd,
                createdAtMs = now,
                updatedAtMs = now,
            )
            dao.upsertSession(session)
            recordOutbox(SyncEntity.ACTIVITY_SESSION, session.id, "upsert", now)
        }
        onLocalChange()
    }

    suspend fun deleteSession(sessionId: String) {
        db.withTransaction {
            val existing = dao.getSessionById(sessionId) ?: return@withTransaction
            val now = max(System.currentTimeMillis(), existing.updatedAtMs + 1)
            dao.deleteSessionById(sessionId)
            if (existing.status !in listOf("active", "paused")) {
                recordOutbox(SyncEntity.ACTIVITY_SESSION, sessionId, "delete", now)
            }
        }
        onLocalChange()
    }

    // -----------------------------------------------------------------------
    // Outgoing Wire Serialization & Incoming Sync Apply
    // -----------------------------------------------------------------------

    suspend fun buildOutgoingWireChanges(entries: List<SyncOutboxEntity>): List<WireChange> {
        val coalesced = SyncConflictRules.coalesceChanges(
            entries.map {
                WireChange(
                    entity = it.entity,
                    entityId = it.entityId,
                    op = it.op,
                    versionTs = it.versionTs,
                    originDeviceId = it.originDeviceId,
                    changedAt = it.changedAtIso,
                )
            }
        )
        val out = mutableListOf<WireChange>()
        for (c in coalesced) {
            if (c.op == "delete") {
                out.add(c)
                continue
            }
            val dataEl: JsonElement? = when (SyncEntity.fromWire(c.entity)) {
                SyncEntity.USER_MEDIA -> dao.getMediaById(c.entityId)?.let { m ->
                    json.encodeToJsonElement(
                        UserMediaWire(
                            mediaType = m.mediaType,
                            externalId = m.externalId,
                            externalSource = m.externalSource,
                            title = m.title,
                            posterUrl = m.posterUrl,
                            year = m.year,
                            genres = m.genres,
                            overview = m.overview,
                            status = m.status,
                            rating = m.rating,
                            review = m.review,
                            isFavorite = m.isFavorite,
                            totalEpisodes = m.totalEpisodes,
                            watchedEpisodes = m.watchedEpisodes,
                            totalChapters = m.totalChapters,
                            readChapters = m.readChapters,
                            hoursPlayed = m.hoursPlayed,
                            startDate = m.startDateMs?.let { SyncConflictRules.epochMsToIso(it) },
                            endDate = m.endDateMs?.let { SyncConflictRules.epochMsToIso(it) },
                            tags = m.tags,
                            createdAt = SyncConflictRules.epochMsToIso(m.createdAtMs),
                            updatedAt = SyncConflictRules.epochMsToIso(m.updatedAtMs),
                        )
                    )
                }
                SyncEntity.MEDIA_SOURCE -> dao.getSourceById(c.entityId)?.let { s ->
                    json.encodeToJsonElement(
                        MediaSourceWire(
                            userMediaId = s.userMediaId,
                            name = s.name,
                            url = s.url,
                            normalizedDomain = s.normalizedDomain,
                            sourceType = s.sourceType,
                            createdAt = SyncConflictRules.epochMsToIso(s.createdAtMs),
                            updatedAt = SyncConflictRules.epochMsToIso(s.updatedAtMs),
                        )
                    )
                }
                SyncEntity.COLLECTION -> dao.getCollectionById(c.entityId)?.let { col ->
                    json.encodeToJsonElement(
                        CollectionWire(
                            name = col.name,
                            description = col.description,
                            coverUrl = col.coverUrl,
                            createdAt = SyncConflictRules.epochMsToIso(col.createdAtMs),
                            updatedAt = SyncConflictRules.epochMsToIso(col.updatedAtMs),
                        )
                    )
                }
                SyncEntity.COLLECTION_ITEM -> dao.getCollectionItemById(c.entityId)?.let { ci ->
                    json.encodeToJsonElement(
                        CollectionItemWire(
                            collectionId = ci.collectionId,
                            userMediaId = ci.userMediaId,
                            order = ci.orderIndex,
                            createdAt = SyncConflictRules.epochMsToIso(ci.createdAtMs),
                        )
                    )
                }
                SyncEntity.ACTIVITY_SESSION -> dao.getSessionById(c.entityId)
                    ?.takeIf { it.status !in listOf("active", "paused") }
                    ?.let { ses ->
                        json.encodeToJsonElement(
                            ActivitySessionWire(
                                userMediaId = ses.userMediaId,
                                sourceId = ses.sourceId,
                                startedAt = SyncConflictRules.epochMsToIso(ses.startedAtMs),
                                endedAt = ses.endedAtMs?.let { SyncConflictRules.epochMsToIso(it) },
                                lastHeartbeatAt = ses.lastHeartbeatAtMs?.let { SyncConflictRules.epochMsToIso(it) },
                                activeSeconds = ses.activeSeconds,
                                lastSequenceNumber = ses.lastSequenceNumber,
                                lastClientNonce = ses.lastClientNonce,
                                sourceType = ses.sourceType,
                                isManual = ses.isManual,
                                status = ses.status,
                                closeReason = ses.closeReason,
                                notes = ses.notes,
                                progressStart = ses.progressStart,
                                progressEnd = ses.progressEnd,
                                createdAt = SyncConflictRules.epochMsToIso(ses.createdAtMs),
                                updatedAt = SyncConflictRules.epochMsToIso(ses.updatedAtMs),
                            )
                        )
                    }
                null -> null
            }
            if (dataEl != null) {
                out.add(c.copy(data = dataEl))
            } else if (c.entity != SyncEntity.ACTIVITY_SESSION.wire) {
                out.add(c.copy(op = "delete", data = null))
            }
        }
        return out
    }

    suspend fun getPendingLanOutbox(limit: Int = 200): List<SyncOutboxEntity> =
        dao.getPendingLanOutbox(limit)

    suspend fun markLanOutboxPushedUpTo(maxSeq: Long) = dao.markLanOutboxPushedUpTo(maxSeq)

    suspend fun markAllOutboxUnpushed() = dao.markAllOutboxUnpushed()

    suspend fun getUnexportedFolderOutbox(afterSeq: Long, limit: Int = 500): List<SyncOutboxEntity> =
        dao.getUnexportedFolderOutbox(afterSeq, limit)

    suspend fun applyRemaps(remaps: List<Pair<String, String>>) {
        if (remaps.isEmpty()) return
        db.withTransaction {
            for ((entityWire, remapPair) in remaps) {
                // Handled directly inside applyIncomingChanges via deterministic canonical comparison
            }
        }
    }

    suspend fun applyLanRemaps(results: List<PushResultItem>) {
        val remaps = results.filter { it.status == "remap" && !it.remapTo.isNullOrBlank() && it.remapTo != it.entityId }
        if (remaps.isEmpty()) return
        db.withTransaction {
            for (r in remaps) {
                val toId = r.remapTo!!
                when (SyncEntity.fromWire(r.entity)) {
                    SyncEntity.USER_MEDIA -> {
                        if (dao.getMediaById(r.entityId) != null && dao.getMediaById(toId) == null) {
                            dao.rekeyMediaId(r.entityId, toId)
                        }
                    }
                    SyncEntity.COLLECTION_ITEM -> {
                        if (dao.getCollectionItemById(r.entityId) != null && dao.getCollectionItemById(toId) == null) {
                            dao.rekeyCollectionItemId(r.entityId, toId)
                        }
                    }
                    SyncEntity.MEDIA_SOURCE -> {
                        if (dao.getSourceById(r.entityId) != null && dao.getSourceById(toId) == null) {
                            dao.rekeySourceId(r.entityId, toId)
                        }
                    }
                    else -> Unit
                }
                dao.upsertAlias(
                    SyncIdAliasEntity(
                        entity = r.entity,
                        aliasId = r.entityId,
                        canonicalId = toId,
                        createdAtMs = System.currentTimeMillis(),
                    )
                )
            }
        }
    }

    private suspend fun resolveAlias(entity: String, id: String): String {
        var cur = id
        repeat(5) {
            val found = dao.getAlias(entity, cur) ?: return cur
            if (found.canonicalId == cur) return cur
            cur = found.canonicalId
        }
        return cur
    }

    /**
     * Applies incoming peer changes (LAN or Syncthing .mlsync) inside transactions,
     * with two-pass parent-child retry, tombstones, LWW, and deterministic canonical ID deduplication.
     */
    suspend fun applyIncomingChanges(changes: List<WireChange>, fallbackOriginDeviceId: String): Int {
        val ordered = SyncConflictRules.coalesceChanges(changes)
        var applied = 0
        val deferred = mutableListOf<WireChange>()

        for (change in ordered) {
            val outcome = db.withTransaction {
                applySingleChange(change, fallbackOriginDeviceId)
            }
            when (outcome) {
                ApplyOutcome.APPLIED -> applied++
                ApplyOutcome.MISSING_PARENT -> deferred.add(change)
                ApplyOutcome.IGNORED -> Unit
            }
        }

        for (change in deferred) {
            val outcome = db.withTransaction {
                applySingleChange(change, fallbackOriginDeviceId)
            }
            if (outcome == ApplyOutcome.APPLIED) applied++
        }
        return applied
    }

    private enum class ApplyOutcome { APPLIED, IGNORED, MISSING_PARENT }

    private suspend fun applySingleChange(
        change: WireChange,
        fallbackOriginDeviceId: String,
    ): ApplyOutcome {
        val syncEntity = SyncEntity.fromWire(change.entity) ?: return ApplyOutcome.IGNORED
        if (!DomainValidators.isSafeId(change.entityId)) return ApplyOutcome.IGNORED

        val origin = change.originDeviceId ?: fallbackOriginDeviceId
        val targetId = resolveAlias(syncEntity.wire, change.entityId)
        val tombstone = dao.getTombstone(syncEntity.wire, targetId)

        if (change.op == "delete") {
            val delMs = change.versionTs
            if (tombstone != null && !SyncConflictRules.incomingWins(
                    VersionStamp(tombstone.deletedAtMs, tombstone.originDeviceId),
                    VersionStamp(delMs, origin),
                )
            ) {
                return ApplyOutcome.IGNORED
            }
            val currentStamp: VersionStamp? = when (syncEntity) {
                SyncEntity.USER_MEDIA -> dao.getMediaById(targetId)?.let { VersionStamp(it.updatedAtMs, it.lastOriginDeviceId) }
                SyncEntity.MEDIA_SOURCE -> dao.getSourceById(targetId)?.let { VersionStamp(it.updatedAtMs, it.lastOriginDeviceId) }
                SyncEntity.COLLECTION -> dao.getCollectionById(targetId)?.let { VersionStamp(it.updatedAtMs, it.lastOriginDeviceId) }
                SyncEntity.COLLECTION_ITEM -> dao.getCollectionItemById(targetId)?.let { VersionStamp(it.createdAtMs, it.lastOriginDeviceId) }
                SyncEntity.ACTIVITY_SESSION -> dao.getSessionById(targetId)?.let { VersionStamp(it.updatedAtMs, it.lastOriginDeviceId) }
            }
            if (currentStamp != null && !SyncConflictRules.incomingWins(currentStamp, VersionStamp(delMs, origin))) {
                return ApplyOutcome.IGNORED
            }
            when (syncEntity) {
                SyncEntity.USER_MEDIA -> dao.deleteMediaById(targetId)
                SyncEntity.MEDIA_SOURCE -> dao.deleteSourceById(targetId)
                SyncEntity.COLLECTION -> dao.deleteCollectionById(targetId)
                SyncEntity.COLLECTION_ITEM -> dao.deleteCollectionItemById(targetId)
                SyncEntity.ACTIVITY_SESSION -> dao.deleteSessionById(targetId)
            }
            dao.upsertTombstone(
                SyncTombstoneEntity(
                    entity = syncEntity.wire,
                    entityId = targetId,
                    deletedAtMs = delMs,
                    originDeviceId = origin,
                )
            )
            return ApplyOutcome.APPLIED
        }

        val dataEl = change.data ?: return ApplyOutcome.IGNORED
        return when (syncEntity) {
            SyncEntity.USER_MEDIA -> applyUserMediaUpsert(targetId, origin, dataEl, tombstone)
            SyncEntity.COLLECTION -> applyCollectionUpsert(targetId, origin, dataEl, tombstone)
            SyncEntity.MEDIA_SOURCE -> applySourceUpsert(targetId, origin, dataEl, tombstone)
            SyncEntity.COLLECTION_ITEM -> applyCollectionItemUpsert(targetId, origin, dataEl, tombstone)
            SyncEntity.ACTIVITY_SESSION -> applySessionUpsert(targetId, origin, dataEl, tombstone)
        }
    }

    private suspend fun applyUserMediaUpsert(
        targetId: String,
        origin: String,
        dataEl: JsonElement,
        tombstone: SyncTombstoneEntity?,
    ): ApplyOutcome {
        val wire = runCatching { json.decodeFromJsonElement<UserMediaWire>(dataEl) }.getOrNull()
            ?: return ApplyOutcome.IGNORED
        val inMs = SyncConflictRules.parseIsoToEpochMs(wire.updatedAt)
        if (tombstone != null && !SyncConflictRules.incomingWins(
                VersionStamp(tombstone.deletedAtMs, tombstone.originDeviceId),
                VersionStamp(inMs, origin),
            )
        ) {
            return ApplyOutcome.IGNORED
        }

        val mediaType = MediaType.fromWire(wire.mediaType).wire
        val status = MediaStatus.fromWire(wire.status).wire
        val safePoster = wire.posterUrl?.takeIf { DomainValidators.isValidSourceUrl(it) }
        val createdMs = SyncConflictRules.parseIsoToEpochMs(wire.createdAt, inMs)

        val candidate = UserMediaEntity(
            id = targetId,
            mediaType = mediaType,
            externalId = wire.externalId,
            externalSource = wire.externalSource,
            title = wire.title.trim().take(500).ifEmpty { return ApplyOutcome.IGNORED },
            posterUrl = safePoster,
            year = wire.year,
            genres = wire.genres,
            overview = wire.overview,
            status = status,
            rating = wire.rating?.coerceIn(0.0, 10.0),
            review = wire.review,
            isFavorite = wire.isFavorite,
            totalEpisodes = wire.totalEpisodes,
            watchedEpisodes = wire.watchedEpisodes,
            totalChapters = wire.totalChapters,
            readChapters = wire.readChapters,
            hoursPlayed = wire.hoursPlayed,
            startDateMs = wire.startDate?.let { SyncConflictRules.parseIsoToEpochMs(it) },
            endDateMs = wire.endDate?.let { SyncConflictRules.parseIsoToEpochMs(it) },
            tags = wire.tags,
            createdAtMs = createdMs,
            updatedAtMs = inMs,
            lastOriginDeviceId = origin,
        )

        val existing = dao.getMediaById(targetId)
        if (existing != null) {
            if (!SyncConflictRules.incomingWins(
                    VersionStamp(existing.updatedAtMs, existing.lastOriginDeviceId),
                    VersionStamp(inMs, origin),
                )
            ) {
                return ApplyOutcome.IGNORED
            }
            dao.upsertMedia(candidate)
            dao.deleteTombstone(SyncEntity.USER_MEDIA.wire, targetId)
            return ApplyOutcome.APPLIED
        }

        if (!wire.externalId.isNullOrBlank()) {
            val natural = dao.getMediaByExternal(mediaType, wire.externalId)
            if (natural != null) {
                val incomingBeats = SyncConflictRules.shouldCanonicalBeatLocal(
                    localCreatedAtMs = natural.createdAtMs,
                    localId = natural.id,
                    incomingCreatedAtMs = createdMs,
                    incomingId = targetId,
                )
                if (!incomingBeats) {
                    dao.upsertAlias(
                        SyncIdAliasEntity(SyncEntity.USER_MEDIA.wire, targetId, natural.id, System.currentTimeMillis())
                    )
                    if (SyncConflictRules.incomingWins(
                            VersionStamp(natural.updatedAtMs, natural.lastOriginDeviceId),
                            VersionStamp(inMs, origin),
                        )
                    ) {
                        dao.upsertMedia(candidate.copy(id = natural.id, createdAtMs = natural.createdAtMs))
                    }
                    return ApplyOutcome.APPLIED
                }
                dao.rekeyMediaId(natural.id, targetId)
                dao.upsertAlias(
                    SyncIdAliasEntity(SyncEntity.USER_MEDIA.wire, natural.id, targetId, System.currentTimeMillis())
                )
                if (SyncConflictRules.incomingWins(
                        VersionStamp(natural.updatedAtMs, natural.lastOriginDeviceId),
                        VersionStamp(inMs, origin),
                    )
                ) {
                    dao.upsertMedia(candidate)
                }
                return ApplyOutcome.APPLIED
            }
        }

        dao.upsertMedia(candidate)
        dao.deleteTombstone(SyncEntity.USER_MEDIA.wire, targetId)
        return ApplyOutcome.APPLIED
    }

    private suspend fun applyCollectionUpsert(
        targetId: String,
        origin: String,
        dataEl: JsonElement,
        tombstone: SyncTombstoneEntity?,
    ): ApplyOutcome {
        val wire = runCatching { json.decodeFromJsonElement<CollectionWire>(dataEl) }.getOrNull()
            ?: return ApplyOutcome.IGNORED
        val inMs = SyncConflictRules.parseIsoToEpochMs(wire.updatedAt)
        if (tombstone != null && !SyncConflictRules.incomingWins(
                VersionStamp(tombstone.deletedAtMs, tombstone.originDeviceId),
                VersionStamp(inMs, origin),
            )
        ) {
            return ApplyOutcome.IGNORED
        }
        val existing = dao.getCollectionById(targetId)
        if (existing != null && !SyncConflictRules.incomingWins(
                VersionStamp(existing.updatedAtMs, existing.lastOriginDeviceId),
                VersionStamp(inMs, origin),
            )
        ) {
            return ApplyOutcome.IGNORED
        }
        val createdMs = SyncConflictRules.parseIsoToEpochMs(wire.createdAt, inMs)
        dao.upsertCollection(
            CollectionEntity(
                id = targetId,
                name = wire.name.trim().take(150).ifEmpty { return ApplyOutcome.IGNORED },
                description = wire.description,
                coverUrl = wire.coverUrl?.takeIf { DomainValidators.isValidSourceUrl(it) },
                createdAtMs = existing?.createdAtMs ?: createdMs,
                updatedAtMs = inMs,
                lastOriginDeviceId = origin,
            )
        )
        dao.deleteTombstone(SyncEntity.COLLECTION.wire, targetId)
        return ApplyOutcome.APPLIED
    }

    private suspend fun applySourceUpsert(
        targetId: String,
        origin: String,
        dataEl: JsonElement,
        tombstone: SyncTombstoneEntity?,
    ): ApplyOutcome {
        val wire = runCatching { json.decodeFromJsonElement<MediaSourceWire>(dataEl) }.getOrNull()
            ?: return ApplyOutcome.IGNORED
        if (!DomainValidators.isValidSourceUrl(wire.url)) return ApplyOutcome.IGNORED
        val parentMediaId = resolveAlias(SyncEntity.USER_MEDIA.wire, wire.userMediaId)
        dao.getMediaById(parentMediaId) ?: return ApplyOutcome.MISSING_PARENT

        val inMs = SyncConflictRules.parseIsoToEpochMs(wire.updatedAt)
        if (tombstone != null && !SyncConflictRules.incomingWins(
                VersionStamp(tombstone.deletedAtMs, tombstone.originDeviceId),
                VersionStamp(inMs, origin),
            )
        ) {
            return ApplyOutcome.IGNORED
        }
        val createdMs = SyncConflictRules.parseIsoToEpochMs(wire.createdAt, inMs)
        val candidate = MediaSourceEntity(
            id = targetId,
            userMediaId = parentMediaId,
            name = wire.name.trim().take(200).ifEmpty { return ApplyOutcome.IGNORED },
            url = wire.url.trim(),
            normalizedDomain = wire.normalizedDomain.ifBlank { DomainValidators.extractNormalizedDomain(wire.url) },
            sourceType = SourceType.fromWire(wire.sourceType).wire,
            createdAtMs = createdMs,
            updatedAtMs = inMs,
            lastOriginDeviceId = origin,
        )

        val existing = dao.getSourceById(targetId)
        if (existing != null) {
            if (!SyncConflictRules.incomingWins(
                    VersionStamp(existing.updatedAtMs, existing.lastOriginDeviceId),
                    VersionStamp(inMs, origin),
                )
            ) {
                return ApplyOutcome.IGNORED
            }
            dao.upsertSource(candidate)
            dao.deleteTombstone(SyncEntity.MEDIA_SOURCE.wire, targetId)
            return ApplyOutcome.APPLIED
        }

        val natural = dao.getSourceByMediaAndUrl(parentMediaId, candidate.url)
        if (natural != null) {
            val incomingBeats = SyncConflictRules.shouldCanonicalBeatLocal(
                natural.createdAtMs,
                natural.id,
                createdMs,
                targetId,
            )
            if (!incomingBeats) {
                dao.upsertAlias(SyncIdAliasEntity(SyncEntity.MEDIA_SOURCE.wire, targetId, natural.id, System.currentTimeMillis()))
                return ApplyOutcome.APPLIED
            }
            dao.rekeySourceId(natural.id, targetId)
            dao.upsertAlias(SyncIdAliasEntity(SyncEntity.MEDIA_SOURCE.wire, natural.id, targetId, System.currentTimeMillis()))
        }

        dao.upsertSource(candidate)
        dao.deleteTombstone(SyncEntity.MEDIA_SOURCE.wire, targetId)
        return ApplyOutcome.APPLIED
    }

    private suspend fun applyCollectionItemUpsert(
        targetId: String,
        origin: String,
        dataEl: JsonElement,
        tombstone: SyncTombstoneEntity?,
    ): ApplyOutcome {
        val wire = runCatching { json.decodeFromJsonElement<CollectionItemWire>(dataEl) }.getOrNull()
            ?: return ApplyOutcome.IGNORED
        val colId = resolveAlias(SyncEntity.COLLECTION.wire, wire.collectionId)
        val medId = resolveAlias(SyncEntity.USER_MEDIA.wire, wire.userMediaId)
        dao.getCollectionById(colId) ?: return ApplyOutcome.MISSING_PARENT
        dao.getMediaById(medId) ?: return ApplyOutcome.MISSING_PARENT

        val inMs = SyncConflictRules.parseIsoToEpochMs(wire.createdAt)
        if (tombstone != null && !SyncConflictRules.incomingWins(
                VersionStamp(tombstone.deletedAtMs, tombstone.originDeviceId),
                VersionStamp(inMs, origin),
            )
        ) {
            return ApplyOutcome.IGNORED
        }

        val existing = dao.getCollectionItemById(targetId)
        if (existing != null) {
            if (!SyncConflictRules.incomingWins(
                    VersionStamp(existing.createdAtMs, existing.lastOriginDeviceId),
                    VersionStamp(inMs, origin),
                )
            ) {
                return ApplyOutcome.IGNORED
            }
            dao.upsertCollectionItem(existing.copy(collectionId = colId, userMediaId = medId, orderIndex = wire.order, lastOriginDeviceId = origin))
            dao.deleteTombstone(SyncEntity.COLLECTION_ITEM.wire, targetId)
            return ApplyOutcome.APPLIED
        }

        val natural = dao.getCollectionItemByPair(colId, medId)
        if (natural != null) {
            val incomingBeats = SyncConflictRules.shouldCanonicalBeatLocal(
                natural.createdAtMs,
                natural.id,
                inMs,
                targetId,
            )
            if (!incomingBeats) {
                dao.upsertAlias(SyncIdAliasEntity(SyncEntity.COLLECTION_ITEM.wire, targetId, natural.id, System.currentTimeMillis()))
                return ApplyOutcome.APPLIED
            }
            dao.rekeyCollectionItemId(natural.id, targetId)
            dao.upsertAlias(SyncIdAliasEntity(SyncEntity.COLLECTION_ITEM.wire, natural.id, targetId, System.currentTimeMillis()))
        }

        dao.upsertCollectionItem(
            CollectionItemEntity(
                id = targetId,
                collectionId = colId,
                userMediaId = medId,
                orderIndex = wire.order,
                createdAtMs = inMs,
                lastOriginDeviceId = origin,
            )
        )
        dao.deleteTombstone(SyncEntity.COLLECTION_ITEM.wire, targetId)
        return ApplyOutcome.APPLIED
    }

    private suspend fun applySessionUpsert(
        targetId: String,
        origin: String,
        dataEl: JsonElement,
        tombstone: SyncTombstoneEntity?,
    ): ApplyOutcome {
        val wire = runCatching { json.decodeFromJsonElement<ActivitySessionWire>(dataEl) }.getOrNull()
            ?: return ApplyOutcome.IGNORED
        if (wire.status !in listOf("completed", "recovered", "abandoned")) {
            return ApplyOutcome.IGNORED
        }
        val mediaId = resolveAlias(SyncEntity.USER_MEDIA.wire, wire.userMediaId)
        dao.getMediaById(mediaId) ?: return ApplyOutcome.MISSING_PARENT

        val resolvedSourceId = wire.sourceId
            ?.let { resolveAlias(SyncEntity.MEDIA_SOURCE.wire, it) }
            ?.takeIf { dao.getSourceById(it)?.userMediaId == mediaId }

        val inMs = SyncConflictRules.parseIsoToEpochMs(wire.updatedAt)
        if (tombstone != null && !SyncConflictRules.incomingWins(
                VersionStamp(tombstone.deletedAtMs, tombstone.originDeviceId),
                VersionStamp(inMs, origin),
            )
        ) {
            return ApplyOutcome.IGNORED
        }

        val existing = dao.getSessionById(targetId)
        if (existing != null && !SyncConflictRules.incomingWins(
                VersionStamp(existing.updatedAtMs, existing.lastOriginDeviceId),
                VersionStamp(inMs, origin),
            )
        ) {
            return ApplyOutcome.IGNORED
        }

        val startedMs = SyncConflictRules.parseIsoToEpochMs(wire.startedAt, inMs)
        val createdMs = SyncConflictRules.parseIsoToEpochMs(wire.createdAt, startedMs)

        dao.upsertSession(
            ActivitySessionEntity(
                id = targetId,
                userMediaId = mediaId,
                sourceId = resolvedSourceId,
                startedAtMs = startedMs,
                endedAtMs = wire.endedAt?.let { SyncConflictRules.parseIsoToEpochMs(it) },
                lastHeartbeatAtMs = wire.lastHeartbeatAt?.let { SyncConflictRules.parseIsoToEpochMs(it) },
                activeSeconds = wire.activeSeconds.coerceIn(0, 86400),
                lastSequenceNumber = wire.lastSequenceNumber.coerceAtLeast(0),
                lastClientNonce = wire.lastClientNonce,
                sourceType = wire.sourceType,
                isManual = wire.isManual,
                status = wire.status,
                closeReason = wire.closeReason,
                notes = wire.notes,
                progressStart = wire.progressStart,
                progressEnd = wire.progressEnd,
                createdAtMs = existing?.createdAtMs ?: createdMs,
                updatedAtMs = inMs,
                lastOriginDeviceId = origin,
            )
        )
        dao.deleteTombstone(SyncEntity.ACTIVITY_SESSION.wire, targetId)
        return ApplyOutcome.APPLIED
    }

    // -----------------------------------------------------------------------
    // v4.0 Title-Unit-Event History (MediaProviderRef, MediaUnit, MediaEvent)
    // -----------------------------------------------------------------------

    fun observeProviderRefsForMedia(mediaId: String): Flow<List<MediaProviderRefEntity>> =
        dao.observeProviderRefsForMedia(mediaId)

    fun observeUnitsForMedia(mediaId: String): Flow<List<MediaUnitEntity>> =
        dao.observeUnitsForMedia(mediaId)

    fun observeEventsForMedia(mediaId: String): Flow<List<MediaEventEntity>> =
        dao.observeEventsForMedia(mediaId)

    suspend fun recomputeTitleCounters(mediaId: String): TitleHistorySummary? {
        val media = dao.getMediaById(mediaId) ?: return null
        val units = dao.getUnitsForMedia(mediaId).map {
            MediaUnitSpec(
                id = it.id,
                titleId = it.userMediaId,
                kind = it.kind,
                number = it.number,
                parentUnitId = it.parentUnitId,
                name = it.name,
                releaseDateMs = it.releaseDateMs,
                durationMinutes = it.durationMinutes,
            )
        }
        val events = dao.getAllEventsForMedia(mediaId).map {
            MediaEventSpec(
                id = it.id,
                titleId = it.userMediaId,
                unitId = it.unitId,
                type = it.type,
                cycle = it.cycle,
                rating = it.rating,
                progressValue = it.progressValue,
                note = it.note,
                occurredAtMs = it.occurredAtMs,
                originDeviceId = it.originDeviceId,
                deletedAtMs = it.deletedAtMs,
            )
        }
        val summary = MediaHistoryEngine.deriveTitleHistorySummary(units, events)
        val projected = MediaHistoryEngine.deriveProgressCounters(media.mediaType, units, events)
        val maxRestartRepeat = events
            .filter { it.deletedAtMs == null && it.type == "restarted" }
            .maxOfOrNull { (it.cycle - 1).coerceAtLeast(0) } ?: 0
        val effectiveRepeat = max(summary.repeatCount, maxRestartRepeat)
        val hasTrackableUnits = summary.trackableUnitCount > 0

        dao.upsertMedia(
            media.copy(
                watchedEpisodes = if (hasTrackableUnits && projected.watchedEpisodes != null) {
                    projected.watchedEpisodes
                } else {
                    media.watchedEpisodes
                },
                totalEpisodes = if (hasTrackableUnits && projected.totalEpisodes != null) {
                    max(media.totalEpisodes ?: 0, projected.totalEpisodes)
                } else {
                    media.totalEpisodes
                },
                readChapters = if (hasTrackableUnits && projected.readChapters != null) {
                    projected.readChapters
                } else {
                    media.readChapters
                },
                totalChapters = if (hasTrackableUnits && projected.totalChapters != null) {
                    max(media.totalChapters ?: 0, projected.totalChapters)
                } else {
                    media.totalChapters
                },
                repeatCount = effectiveRepeat,
                lastActivityAtMs = summary.lastActivityAtMs ?: media.lastActivityAtMs,
            )
        )
        return summary.copy(repeatCount = effectiveRepeat)
    }

    suspend fun generateBatchUnits(
        mediaId: String,
        kind: String,
        count: Int,
        startNumber: Int = 1,
        parentSeasonNumber: Int? = null,
        namePrefix: String? = null,
        labels: List<String>? = null,
    ) {
        val media = dao.getMediaById(mediaId) ?: return
        val safeCount = count.coerceIn(1, 200)
        val now = System.currentTimeMillis()
        db.withTransaction {
            val parentId = if (parentSeasonNumber != null && (kind == "episode" || kind == "chapter")) {
                val parentKind = if (kind == "episode") "season" else "volume"
                val parentKey = MediaHistoryEngine.makeDefaultUnitKey(media.mediaType, parentKind, parentSeasonNumber)
                val existingParent = dao.getUnitByKey(mediaId, parentKey)
                val p = existingParent?.copy(deletedAtMs = null, updatedAtMs = now)
                    ?: MediaUnitEntity(
                        id = DomainValidators.newId("unit"),
                        userMediaId = mediaId,
                        unitKey = parentKey,
                        kind = parentKind,
                        number = parentSeasonNumber,
                        name = if (parentKind == "season") "Season $parentSeasonNumber" else "Volume $parentSeasonNumber",
                        createdAtMs = now,
                        updatedAtMs = now,
                    )
                dao.upsertUnit(p)
                p.id
            } else {
                null
            }

            for (i in 0 until safeCount) {
                val num = startNumber + i
                val unitKey = MediaHistoryEngine.makeDefaultUnitKey(media.mediaType, kind, num, parentSeasonNumber)
                val label = labels?.getOrNull(i)?.trim()?.takeIf { it.isNotEmpty() }
                val defaultName = label ?: if (!namePrefix.isNullOrBlank()) {
                    "${namePrefix.trim()} $num"
                } else {
                    when (kind) {
                        "episode" -> "Episode $num"
                        "chapter" -> "Chapter $num"
                        "volume" -> "Volume $num"
                        "season" -> "Season $num"
                        "milestone" -> "Milestone $num"
                        "part" -> "Part $num"
                        else -> "Feature"
                    }
                }
                val existing = dao.getUnitByKey(mediaId, unitKey)
                val unit = existing?.copy(
                    deletedAtMs = null,
                    name = label ?: existing.name ?: defaultName,
                    parentUnitId = parentId ?: existing.parentUnitId,
                    updatedAtMs = now,
                ) ?: MediaUnitEntity(
                    id = DomainValidators.newId("unit"),
                    userMediaId = mediaId,
                    unitKey = unitKey,
                    kind = kind,
                    number = num,
                    parentUnitId = parentId,
                    name = defaultName,
                    createdAtMs = now,
                    updatedAtMs = now,
                )
                dao.upsertUnit(unit)
            }
            recomputeTitleCounters(mediaId)
        }
    }

    suspend fun recordMediaEvent(
        mediaId: String,
        type: String,
        unitId: String? = null,
        cycle: Int = 1,
        rating: Double? = null,
        progressValue: Double? = null,
        note: String? = null,
    ): MediaEventEntity? {
        dao.getMediaById(mediaId) ?: return null
        val now = System.currentTimeMillis()
        val entity = MediaEventEntity(
            id = DomainValidators.newId("mev"),
            userMediaId = mediaId,
            unitId = unitId,
            type = type,
            cycle = cycle.coerceAtLeast(1),
            rating = rating?.coerceIn(0.0, 10.0),
            progressValue = progressValue,
            note = note?.trim()?.takeIf { it.isNotEmpty() },
            occurredAtMs = now,
            originDeviceId = "android",
            createdAtMs = now,
        )
        db.withTransaction {
            dao.upsertMediaEvent(entity)
            recomputeTitleCounters(mediaId)
        }
        return entity
    }

    suspend fun tombstoneMediaEvent(mediaId: String, eventId: String) {
        val now = System.currentTimeMillis()
        db.withTransaction {
            dao.tombstoneMediaEventById(eventId, now)
            recomputeTitleCounters(mediaId)
        }
    }

    suspend fun startNewRepeatCycle(mediaId: String, note: String? = null): Int? {
        val media = dao.getMediaById(mediaId) ?: return null
        val summary = recomputeTitleCounters(mediaId) ?: return null
        val nextCycle = max(summary.latestCycle, max(summary.repeatCount, media.repeatCount) + 1) + 1
        recordMediaEvent(
            mediaId = mediaId,
            type = "restarted",
            cycle = nextCycle,
            note = note?.trim()?.takeIf { it.isNotEmpty() } ?: "Started cycle $nextCycle",
        )
        return nextCycle
    }

    suspend fun addProviderRef(
        mediaId: String,
        provider: String,
        externalId: String,
        url: String? = null,
        isPrimary: Boolean = false,
    ) {
        dao.getMediaById(mediaId) ?: return
        val cleanProvider = provider.trim().lowercase()
        val cleanExtId = externalId.trim()
        if (cleanProvider.isEmpty() || cleanExtId.isEmpty()) return
        val now = System.currentTimeMillis()
        val safeUrl = url?.trim()?.takeIf { DomainValidators.isValidSourceUrl(it) }
        db.withTransaction {
            val existing = dao.getProviderRefByKey(cleanProvider, cleanExtId)
            val entity = existing?.copy(
                userMediaId = mediaId,
                url = safeUrl ?: existing.url,
                isPrimary = isPrimary || existing.isPrimary,
                updatedAtMs = now,
            ) ?: MediaProviderRefEntity(
                id = DomainValidators.newId("pref"),
                userMediaId = mediaId,
                provider = cleanProvider,
                externalId = cleanExtId,
                url = safeUrl,
                isPrimary = isPrimary,
                createdAtMs = now,
                updatedAtMs = now,
            )
            dao.upsertProviderRef(entity)
        }
    }

    suspend fun deleteProviderRef(refId: String) {
        dao.deleteProviderRefById(refId)
    }

    // --- v4.6 Duplicate Detection & Safe Cross-Provider Merge ---
    suspend fun findDuplicateGroups(): List<DuplicateMatchGroup> {
        val all = dao.getAllMediaOnce()
        val refsByMedia = dao.getAllProviderRefsOnce().groupBy { it.userMediaId }
        val candidates = all.map { m ->
            DuplicateCandidate(
                id = m.id,
                mediaType = m.mediaType,
                title = m.title,
                year = m.year,
                status = m.status,
                rating = m.rating,
                externalSource = m.externalSource,
                externalId = m.externalId,
                providerRefs = refsByMedia[m.id].orEmpty().map { DuplicateProviderRefKey(it.provider, it.externalId) },
            )
        }
        return DuplicateMatcher.findDuplicateGroups(candidates)
    }

    suspend fun mergeDuplicates(primaryId: String, duplicateId: String): Boolean {
        if (primaryId == duplicateId) return false
        val primary = dao.getMediaById(primaryId) ?: return false
        val dup = dao.getMediaById(duplicateId) ?: return false
        val now = System.currentTimeMillis()
        val statusRank = mapOf(
            "completed" to 5,
            "in_progress" to 4,
            "on_hold" to 3,
            "plan_to_consume" to 2,
            "dropped" to 1,
        )
        val bestStatus = if ((statusRank[primary.status] ?: 0) >= (statusRank[dup.status] ?: 0)) primary.status else dup.status
        val pRev = primary.review?.trim().orEmpty()
        val dRev = dup.review?.trim().orEmpty()
        val mergedReview = when {
            pRev.isNotEmpty() && dRev.isNotEmpty() && pRev != dRev -> "$pRev\n\n---\n\n$dRev"
            pRev.isNotEmpty() -> pRev
            dRev.isNotEmpty() -> dRev
            else -> null
        }

        fun unionJsonList(a: String?, b: String?): String? {
            val out = linkedMapOf<String, String>()
            for (raw in listOf(a, b)) {
                if (raw.isNullOrBlank()) continue
                val items = runCatching { json.decodeFromString<List<String>>(raw) }
                    .getOrElse { raw.split(",") }
                for (s in items) {
                    val clean = s.trim()
                    if (clean.isNotEmpty()) out.putIfAbsent(clean.lowercase(), clean)
                }
            }
            return if (out.isEmpty()) null else json.encodeToString(out.values.toList())
        }

        db.withTransaction {
            // Reassign sources
            for (src in dao.getSourcesForMedia(duplicateId)) {
                if (dao.getSourceByMediaAndUrl(primaryId, src.url) == null) {
                    dao.upsertSource(src.copy(userMediaId = primaryId, updatedAtMs = now))
                } else {
                    dao.deleteSourceById(src.id)
                }
            }
            // Reassign collections
            for (ci in dao.getCollectionItemsForMedia(duplicateId)) {
                if (dao.getCollectionItemByPair(ci.collectionId, primaryId) == null) {
                    dao.upsertCollectionItem(ci.copy(userMediaId = primaryId))
                } else {
                    dao.deleteCollectionItemById(ci.id)
                }
            }
            // Reassign sessions
            for (sess in dao.getAllSessionsForMediaOnce(duplicateId)) {
                dao.upsertSession(sess.copy(userMediaId = primaryId, updatedAtMs = now))
            }
            // Reassign provider refs
            val primaryRefKeys = dao.getProviderRefsForMedia(primaryId).map { "${it.provider}:${it.externalId}" }.toSet()
            for (ref in dao.getProviderRefsForMedia(duplicateId)) {
                if ("${ref.provider}:${ref.externalId}" !in primaryRefKeys) {
                    dao.upsertProviderRef(ref.copy(userMediaId = primaryId, updatedAtMs = now))
                } else {
                    dao.deleteProviderRefById(ref.id)
                }
            }
            // Reassign units & events (two-pass so child parentUnitId resolves cleanly)
            val primaryUnitByKey = dao.getAllUnitsForMediaOnce(primaryId).associateBy { it.unitKey }
            val dupUnits = dao.getAllUnitsForMediaOnce(duplicateId)
            val unitMap = mutableMapOf<String, String>()
            val unitsToMove = mutableListOf<MediaUnitEntity>()
            for (u in dupUnits) {
                val hit = primaryUnitByKey[u.unitKey]
                if (hit != null) {
                    unitMap[u.id] = hit.id
                } else {
                    unitMap[u.id] = u.id
                    unitsToMove.add(u)
                }
            }
            for (u in unitsToMove) {
                dao.upsertUnit(u.copy(userMediaId = primaryId, parentUnitId = u.parentUnitId?.let { unitMap[it] }, updatedAtMs = now))
            }
            for (ev in dao.getAllEventsForMedia(duplicateId)) {
                dao.upsertMediaEvent(ev.copy(userMediaId = primaryId, unitId = ev.unitId?.let { unitMap[it] }))
            }
            // Save merged primary
            val merged = primary.copy(
                posterUrl = primary.posterUrl ?: dup.posterUrl,
                overview = if ((primary.overview?.length ?: 0) >= (dup.overview?.length ?: 0)) primary.overview ?: dup.overview else dup.overview ?: primary.overview,
                year = primary.year ?: dup.year,
                genres = unionJsonList(primary.genres, dup.genres),
                tags = unionJsonList(primary.tags, dup.tags),
                status = bestStatus,
                rating = primary.rating ?: dup.rating,
                review = mergedReview,
                isFavorite = primary.isFavorite || dup.isFavorite,
                totalEpisodes = maxOfNullable(primary.totalEpisodes, dup.totalEpisodes),
                watchedEpisodes = maxOfNullable(primary.watchedEpisodes, dup.watchedEpisodes),
                totalChapters = maxOfNullable(primary.totalChapters, dup.totalChapters),
                readChapters = maxOfNullable(primary.readChapters, dup.readChapters),
                hoursPlayed = listOfNotNull(primary.hoursPlayed, dup.hoursPlayed).maxOrNull() ?: 0.0,
                repeatCount = maxOf(primary.repeatCount, dup.repeatCount),
                lastActivityAtMs = listOfNotNull(primary.lastActivityAtMs, dup.lastActivityAtMs).maxOrNull(),
                updatedAtMs = now,
            )
            dao.upsertMedia(merged)
        }
        deleteMedia(duplicateId)
        return true
    }

    private fun maxOfNullable(a: Int?, b: Int?): Int? =
        if (a == null && b == null) null else maxOf(a ?: 0, b ?: 0)

    // --- v4.9 SyncProtocol v2 Title-Unit-Event Delta Sync ---
    suspend fun buildHistoryBundle(): SyncHistoryBundle {
        val refs = dao.getAllProviderRefsOnce().map { r ->
            HistoryProviderRefWire(
                id = r.id,
                userMediaId = r.userMediaId,
                provider = r.provider,
                externalId = r.externalId,
                url = r.url,
                isPrimary = r.isPrimary,
                createdAtMs = r.createdAtMs,
                updatedAtMs = r.updatedAtMs,
            )
        }
        val units = dao.getAllUnitsOnce().map { u ->
            HistoryUnitWire(
                id = u.id,
                userMediaId = u.userMediaId,
                unitKey = u.unitKey,
                kind = u.kind,
                number = u.number,
                parentUnitId = u.parentUnitId,
                name = u.name,
                releaseDateMs = u.releaseDateMs,
                durationMinutes = u.durationMinutes,
                createdAtMs = u.createdAtMs,
                updatedAtMs = u.updatedAtMs,
                deletedAtMs = u.deletedAtMs,
            )
        }
        val events = dao.getAllEventsOnce().map { e ->
            HistoryEventWire(
                id = e.id,
                userMediaId = e.userMediaId,
                unitId = e.unitId,
                type = e.type,
                cycle = e.cycle,
                rating = e.rating,
                progressValue = e.progressValue,
                note = e.note,
                occurredAtMs = e.occurredAtMs,
                originDeviceId = e.originDeviceId,
                createdAtMs = e.createdAtMs,
                deletedAtMs = e.deletedAtMs,
            )
        }
        return SyncHistoryBundle(version = 2, providerRefs = refs, units = units, events = events)
    }

    suspend fun applyHistoryBundle(bundle: SyncHistoryBundle) {
        if (bundle.providerRefs.isEmpty() && bundle.units.isEmpty() && bundle.events.isEmpty()) return
        val touchedMediaIds = mutableSetOf<String>()
        db.withTransaction {
            val ownedIds = dao.getAllMediaOnce().map { it.id }.toSet()
            val aliasMap = dao.getAllAliases().associate { it.aliasId to it.canonicalId }
            fun resolveMedia(rawId: String): String? {
                val mapped = aliasMap[rawId] ?: rawId
                return mapped.takeIf { it in ownedIds }
            }

            // 1. Provider references
            for (ref in bundle.providerRefs) {
                val mediaId = resolveMedia(ref.userMediaId) ?: continue
                val existing = dao.getProviderRefByKey(ref.provider, ref.externalId)
                if (!SyncV2.incomingProviderRefWins(existing?.updatedAtMs, ref.updatedAtMs)) continue
                dao.upsertProviderRef(
                    MediaProviderRefEntity(
                        id = existing?.id ?: ref.id,
                        userMediaId = mediaId,
                        provider = ref.provider,
                        externalId = ref.externalId,
                        url = ref.url?.takeIf { DomainValidators.isValidSourceUrl(it) } ?: existing?.url,
                        isPrimary = ref.isPrimary || (existing?.isPrimary == true),
                        createdAtMs = existing?.createdAtMs ?: ref.createdAtMs,
                        updatedAtMs = ref.updatedAtMs,
                    )
                )
            }

            // 2. Units (two-pass so parentUnitId resolves regardless of wire order)
            val existingUnits = dao.getAllUnitsOnce()
            val unitByKey = existingUnits.associateBy { "${it.userMediaId}|${it.unitKey}" }
            val unitById = existingUnits.associateBy { it.id }
            val unitIdMap = mutableMapOf<String, String>()
            val pendingParents = mutableListOf<Pair<MediaUnitEntity, String>>()

            for (unit in bundle.units) {
                val mediaId = resolveMedia(unit.userMediaId) ?: continue
                val existing = unitByKey["$mediaId|${unit.unitKey}"] ?: unitById[unit.id]
                val wins = SyncV2.incomingUnitWins(
                    localExists = existing != null,
                    localUpdatedAtMs = existing?.updatedAtMs ?: 0L,
                    localDeletedAtMs = existing?.deletedAtMs,
                    incomingUpdatedAtMs = unit.updatedAtMs,
                    incomingDeletedAtMs = unit.deletedAtMs,
                )
                if (!wins && existing != null) {
                    unitIdMap[unit.id] = existing.id
                    continue
                }
                val targetId = existing?.id ?: unit.id
                unitIdMap[unit.id] = targetId
                val entity = MediaUnitEntity(
                    id = targetId,
                    userMediaId = mediaId,
                    unitKey = unit.unitKey,
                    kind = unit.kind,
                    number = unit.number,
                    parentUnitId = null,
                    name = unit.name,
                    releaseDateMs = unit.releaseDateMs,
                    durationMinutes = unit.durationMinutes,
                    createdAtMs = existing?.createdAtMs ?: unit.createdAtMs,
                    updatedAtMs = unit.updatedAtMs,
                    deletedAtMs = unit.deletedAtMs,
                )
                dao.upsertUnit(entity)
                if (!unit.parentUnitId.isNullOrBlank()) {
                    pendingParents.add(entity to unit.parentUnitId)
                }
                touchedMediaIds.add(mediaId)
            }

            for ((child, rawParentId) in pendingParents) {
                val mappedParent = unitIdMap[rawParentId] ?: unitById[rawParentId]?.id
                if (mappedParent != null && mappedParent != child.id) {
                    dao.upsertUnit(child.copy(parentUnitId = mappedParent))
                }
            }

            // 3. Events (immutable except monotonic tombstone deletion)
            val existingEvents = dao.getAllEventsOnce().associateBy { it.id }
            for (ev in bundle.events) {
                val mediaId = resolveMedia(ev.userMediaId) ?: continue
                val existing = existingEvents[ev.id]
                val wins = SyncV2.incomingEventWins(
                    localExists = existing != null,
                    localDeletedAtMs = existing?.deletedAtMs,
                    localOriginDeviceId = existing?.originDeviceId ?: "",
                    incomingDeletedAtMs = ev.deletedAtMs,
                    incomingOriginDeviceId = ev.originDeviceId,
                )
                if (!wins) continue
                val mappedUnitId = ev.unitId?.let { unitIdMap[it] ?: unitById[it]?.id }
                dao.upsertMediaEvent(
                    MediaEventEntity(
                        id = ev.id,
                        userMediaId = mediaId,
                        unitId = mappedUnitId,
                        type = ev.type,
                        cycle = ev.cycle.coerceAtLeast(1),
                        rating = ev.rating,
                        progressValue = ev.progressValue,
                        note = ev.note,
                        occurredAtMs = ev.occurredAtMs,
                        originDeviceId = ev.originDeviceId,
                        createdAtMs = existing?.createdAtMs ?: ev.createdAtMs,
                        deletedAtMs = ev.deletedAtMs,
                    )
                )
                touchedMediaIds.add(mediaId)
            }

            for (mediaId in touchedMediaIds) {
                recomputeTitleCounters(mediaId)
            }
        }
    }
}
