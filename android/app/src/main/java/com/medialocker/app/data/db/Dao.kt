package com.medialocker.app.data.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface MLockerDao {
    // --- Reactive UI Flows ---
    @Query("SELECT * FROM user_media ORDER BY updatedAtMs DESC")
    fun observeAllMedia(): Flow<List<UserMediaEntity>>

    @Query("SELECT * FROM user_media WHERE id = :id LIMIT 1")
    fun observeMediaById(id: String): Flow<UserMediaEntity?>

    @Query("SELECT * FROM media_sources WHERE userMediaId = :mediaId ORDER BY createdAtMs ASC")
    fun observeSourcesForMedia(mediaId: String): Flow<List<MediaSourceEntity>>

    @Query("SELECT * FROM media_sources ORDER BY createdAtMs ASC")
    fun observeAllSources(): Flow<List<MediaSourceEntity>>

    @Query("SELECT * FROM collections ORDER BY updatedAtMs DESC")
    fun observeAllCollections(): Flow<List<CollectionEntity>>

    @Query("SELECT * FROM collection_items WHERE collectionId = :collectionId ORDER BY orderIndex ASC")
    fun observeCollectionItems(collectionId: String): Flow<List<CollectionItemEntity>>

    @Query("SELECT * FROM collection_items ORDER BY orderIndex ASC")
    fun observeAllCollectionItems(): Flow<List<CollectionItemEntity>>

    @Query("SELECT * FROM activity_sessions WHERE userMediaId = :mediaId ORDER BY startedAtMs DESC")
    fun observeSessionsForMedia(mediaId: String): Flow<List<ActivitySessionEntity>>

    @Query("SELECT * FROM activity_sessions WHERE status NOT IN ('active', 'paused') ORDER BY startedAtMs DESC")
    fun observeSealedSessions(): Flow<List<ActivitySessionEntity>>

    @Query("SELECT * FROM activity_sessions WHERE status IN ('active', 'paused') ORDER BY startedAtMs DESC LIMIT 1")
    fun observeActiveSession(): Flow<ActivitySessionEntity?>

    @Query("SELECT COUNT(*) FROM sync_outbox WHERE pushedToLan = 0 AND originDeviceId IS NULL")
    fun observePendingLanCount(): Flow<Int>

    // --- UserMedia CRUD ---
    @Query("SELECT * FROM user_media WHERE id = :id LIMIT 1")
    suspend fun getMediaById(id: String): UserMediaEntity?

    @Query("SELECT * FROM user_media WHERE mediaType = :mediaType AND externalId = :externalId LIMIT 1")
    suspend fun getMediaByExternal(mediaType: String, externalId: String): UserMediaEntity?

    @Query("SELECT * FROM user_media")
    suspend fun getAllMediaOnce(): List<UserMediaEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMedia(entity: UserMediaEntity)

    @Query("DELETE FROM user_media WHERE id = :id")
    suspend fun deleteMediaById(id: String)

    @Query("UPDATE user_media SET id = :toId WHERE id = :fromId")
    suspend fun rekeyMediaId(fromId: String, toId: String)

    // --- MediaSource CRUD ---
    @Query("SELECT * FROM media_sources WHERE id = :id LIMIT 1")
    suspend fun getSourceById(id: String): MediaSourceEntity?

    @Query("SELECT * FROM media_sources WHERE userMediaId = :mediaId ORDER BY createdAtMs ASC")
    suspend fun getSourcesForMedia(mediaId: String): List<MediaSourceEntity>

    @Query("SELECT * FROM media_sources WHERE userMediaId = :mediaId AND url = :url LIMIT 1")
    suspend fun getSourceByMediaAndUrl(mediaId: String, url: String): MediaSourceEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSource(entity: MediaSourceEntity)

    @Query("DELETE FROM media_sources WHERE id = :id")
    suspend fun deleteSourceById(id: String)

    @Query("UPDATE media_sources SET id = :toId WHERE id = :fromId")
    suspend fun rekeySourceId(fromId: String, toId: String)

    // --- Collection CRUD ---
    @Query("SELECT * FROM collections WHERE id = :id LIMIT 1")
    suspend fun getCollectionById(id: String): CollectionEntity?

    @Query("SELECT * FROM collections")
    suspend fun getAllCollectionsOnce(): List<CollectionEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCollection(entity: CollectionEntity)

    @Query("DELETE FROM collections WHERE id = :id")
    suspend fun deleteCollectionById(id: String)

    @Query("UPDATE collections SET id = :toId WHERE id = :fromId")
    suspend fun rekeyCollectionId(fromId: String, toId: String)

    // --- CollectionItem CRUD ---
    @Query("SELECT * FROM collection_items WHERE id = :id LIMIT 1")
    suspend fun getCollectionItemById(id: String): CollectionItemEntity?

    @Query("SELECT * FROM collection_items WHERE collectionId = :collectionId AND userMediaId = :mediaId LIMIT 1")
    suspend fun getCollectionItemByPair(collectionId: String, mediaId: String): CollectionItemEntity?

    @Query("SELECT * FROM collection_items WHERE userMediaId = :mediaId")
    suspend fun getCollectionItemsForMedia(mediaId: String): List<CollectionItemEntity>

    @Query("SELECT * FROM collection_items WHERE collectionId = :collectionId")
    suspend fun getCollectionItemsForCollection(collectionId: String): List<CollectionItemEntity>

    @Query("SELECT COUNT(*) FROM collection_items WHERE collectionId = :collectionId")
    suspend fun countItemsInCollection(collectionId: String): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCollectionItem(entity: CollectionItemEntity)

    @Query("DELETE FROM collection_items WHERE id = :id")
    suspend fun deleteCollectionItemById(id: String)

    @Query("UPDATE collection_items SET id = :toId WHERE id = :fromId")
    suspend fun rekeyCollectionItemId(fromId: String, toId: String)

    // --- ActivitySession CRUD ---
    @Query("SELECT * FROM activity_sessions WHERE id = :id LIMIT 1")
    suspend fun getSessionById(id: String): ActivitySessionEntity?

    @Query("SELECT * FROM activity_sessions WHERE userMediaId = :mediaId AND status NOT IN ('active', 'paused')")
    suspend fun getSealedSessionsForMedia(mediaId: String): List<ActivitySessionEntity>

    @Query("SELECT * FROM activity_sessions WHERE status IN ('active', 'paused')")
    suspend fun getActiveOrPausedSessions(): List<ActivitySessionEntity>

    @Query("SELECT * FROM activity_sessions WHERE status NOT IN ('active', 'paused')")
    suspend fun getAllSealedSessionsOnce(): List<ActivitySessionEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSession(entity: ActivitySessionEntity)

    @Query("DELETE FROM activity_sessions WHERE id = :id")
    suspend fun deleteSessionById(id: String)

    // --- Sync Outbox, Tombstones & Aliases ---
    @Insert
    suspend fun insertOutbox(entry: SyncOutboxEntity): Long

    @Query("SELECT * FROM sync_outbox WHERE pushedToLan = 0 AND originDeviceId IS NULL ORDER BY seq ASC LIMIT :limit")
    suspend fun getPendingLanOutbox(limit: Int = 200): List<SyncOutboxEntity>

    @Query("UPDATE sync_outbox SET pushedToLan = 1 WHERE seq <= :maxSeq AND originDeviceId IS NULL")
    suspend fun markLanOutboxPushedUpTo(maxSeq: Long)

    @Query("SELECT * FROM sync_outbox WHERE seq > :afterSeq AND originDeviceId IS NULL ORDER BY seq ASC LIMIT :limit")
    suspend fun getUnexportedFolderOutbox(afterSeq: Long, limit: Int = 500): List<SyncOutboxEntity>

    @Query("SELECT * FROM sync_tombstones WHERE entity = :entity AND entityId = :entityId LIMIT 1")
    suspend fun getTombstone(entity: String, entityId: String): SyncTombstoneEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTombstone(tombstone: SyncTombstoneEntity)

    @Query("DELETE FROM sync_tombstones WHERE entity = :entity AND entityId = :entityId")
    suspend fun deleteTombstone(entity: String, entityId: String)

    @Query("SELECT * FROM sync_id_aliases WHERE entity = :entity AND aliasId = :aliasId LIMIT 1")
    suspend fun getAlias(entity: String, aliasId: String): SyncIdAliasEntity?

    @Query("SELECT * FROM sync_id_aliases")
    suspend fun getAllAliases(): List<SyncIdAliasEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAlias(alias: SyncIdAliasEntity)

    @Query("DELETE FROM sync_outbox")
    suspend fun clearOutbox()

    @Query("UPDATE sync_outbox SET pushedToLan = 0 WHERE originDeviceId IS NULL")
    suspend fun markAllOutboxUnpushed()

    // --- v4.0 Title-Unit-Event (MediaProviderRef, MediaUnit, MediaEvent) ---
    @Query("SELECT * FROM media_provider_refs WHERE userMediaId = :mediaId ORDER BY isPrimary DESC, provider ASC")
    fun observeProviderRefsForMedia(mediaId: String): Flow<List<MediaProviderRefEntity>>

    @Query("SELECT * FROM activity_sessions WHERE userMediaId = :mediaId")
    suspend fun getAllSessionsForMediaOnce(mediaId: String): List<ActivitySessionEntity>

    @Query("SELECT * FROM media_provider_refs")
    suspend fun getAllProviderRefsOnce(): List<MediaProviderRefEntity>

    @Query("SELECT * FROM media_units")
    suspend fun getAllUnitsOnce(): List<MediaUnitEntity>

    @Query("SELECT * FROM media_events")
    suspend fun getAllEventsOnce(): List<MediaEventEntity>

    @Query("SELECT * FROM media_units WHERE userMediaId = :mediaId")
    suspend fun getAllUnitsForMediaOnce(mediaId: String): List<MediaUnitEntity>

    @Query("SELECT * FROM media_provider_refs WHERE userMediaId = :mediaId ORDER BY isPrimary DESC, provider ASC")
    suspend fun getProviderRefsForMedia(mediaId: String): List<MediaProviderRefEntity>

    @Query("SELECT * FROM media_provider_refs WHERE provider = :provider AND externalId = :externalId LIMIT 1")
    suspend fun getProviderRefByKey(provider: String, externalId: String): MediaProviderRefEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertProviderRef(entity: MediaProviderRefEntity)

    @Query("DELETE FROM media_provider_refs WHERE id = :id")
    suspend fun deleteProviderRefById(id: String)

    @Query("SELECT * FROM media_units WHERE userMediaId = :mediaId AND deletedAtMs IS NULL ORDER BY kind ASC, number ASC")
    fun observeUnitsForMedia(mediaId: String): Flow<List<MediaUnitEntity>>

    @Query("SELECT * FROM media_units WHERE userMediaId = :mediaId AND deletedAtMs IS NULL ORDER BY kind ASC, number ASC")
    suspend fun getUnitsForMedia(mediaId: String): List<MediaUnitEntity>

    @Query("SELECT * FROM media_units WHERE userMediaId = :mediaId AND unitKey = :unitKey LIMIT 1")
    suspend fun getUnitByKey(mediaId: String, unitKey: String): MediaUnitEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertUnit(entity: MediaUnitEntity)

    @Query("UPDATE media_units SET deletedAtMs = :deletedAtMs, updatedAtMs = :deletedAtMs WHERE id = :id")
    suspend fun tombstoneUnitById(id: String, deletedAtMs: Long)

    @Query("SELECT * FROM media_events WHERE userMediaId = :mediaId AND deletedAtMs IS NULL ORDER BY occurredAtMs DESC, createdAtMs DESC")
    fun observeEventsForMedia(mediaId: String): Flow<List<MediaEventEntity>>

    @Query("SELECT * FROM media_events WHERE userMediaId = :mediaId ORDER BY occurredAtMs ASC, createdAtMs ASC")
    suspend fun getAllEventsForMedia(mediaId: String): List<MediaEventEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMediaEvent(entity: MediaEventEntity)

    @Query("UPDATE media_events SET deletedAtMs = :deletedAtMs WHERE id = :id")
    suspend fun tombstoneMediaEventById(id: String, deletedAtMs: Long)
}
