package com.medialocker.app.data.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "user_media",
    indices = [
        Index(value = ["mediaType", "externalId"], unique = true),
        Index(value = ["mediaType"]),
        Index(value = ["status"]),
    ],
)
data class UserMediaEntity(
    @PrimaryKey val id: String,
    val mediaType: String,
    val externalId: String? = null,
    val externalSource: String? = null,
    val title: String,
    val posterUrl: String? = null,
    val year: Int? = null,
    val genres: String? = null,
    val overview: String? = null,
    val status: String = "plan_to_consume",
    val rating: Double? = null,
    val review: String? = null,
    val isFavorite: Boolean = false,
    val totalEpisodes: Int? = null,
    val watchedEpisodes: Int? = 0,
    val totalChapters: Int? = null,
    val readChapters: Int? = 0,
    val hoursPlayed: Double? = 0.0,
    @ColumnInfo(defaultValue = "0") val repeatCount: Int = 0,
    val lastActivityAtMs: Long? = null,
    val startDateMs: Long? = null,
    val endDateMs: Long? = null,
    val tags: String? = null,
    val createdAtMs: Long,
    val updatedAtMs: Long,
    val lastOriginDeviceId: String? = null,
)

@Entity(
    tableName = "media_sources",
    foreignKeys = [
        ForeignKey(
            entity = UserMediaEntity::class,
            parentColumns = ["id"],
            childColumns = ["userMediaId"],
            onDelete = ForeignKey.CASCADE,
            onUpdate = ForeignKey.CASCADE,
        )
    ],
    indices = [Index(value = ["userMediaId"])],
)
data class MediaSourceEntity(
    @PrimaryKey val id: String,
    val userMediaId: String,
    val name: String,
    val url: String,
    val normalizedDomain: String,
    val sourceType: String = "web",
    val createdAtMs: Long,
    val updatedAtMs: Long,
    val lastOriginDeviceId: String? = null,
)

@Entity(tableName = "collections")
data class CollectionEntity(
    @PrimaryKey val id: String,
    val name: String,
    val description: String? = null,
    val coverUrl: String? = null,
    val createdAtMs: Long,
    val updatedAtMs: Long,
    val lastOriginDeviceId: String? = null,
)

@Entity(
    tableName = "collection_items",
    foreignKeys = [
        ForeignKey(
            entity = CollectionEntity::class,
            parentColumns = ["id"],
            childColumns = ["collectionId"],
            onDelete = ForeignKey.CASCADE,
            onUpdate = ForeignKey.CASCADE,
        ),
        ForeignKey(
            entity = UserMediaEntity::class,
            parentColumns = ["id"],
            childColumns = ["userMediaId"],
            onDelete = ForeignKey.CASCADE,
            onUpdate = ForeignKey.CASCADE,
        ),
    ],
    indices = [
        Index(value = ["collectionId", "userMediaId"], unique = true),
        Index(value = ["userMediaId"]),
    ],
)
data class CollectionItemEntity(
    @PrimaryKey val id: String,
    val collectionId: String,
    val userMediaId: String,
    val orderIndex: Int = 0,
    val createdAtMs: Long,
    val lastOriginDeviceId: String? = null,
)

@Entity(
    tableName = "activity_sessions",
    foreignKeys = [
        ForeignKey(
            entity = UserMediaEntity::class,
            parentColumns = ["id"],
            childColumns = ["userMediaId"],
            onDelete = ForeignKey.CASCADE,
            onUpdate = ForeignKey.CASCADE,
        ),
        ForeignKey(
            entity = MediaSourceEntity::class,
            parentColumns = ["id"],
            childColumns = ["sourceId"],
            onDelete = ForeignKey.SET_NULL,
            onUpdate = ForeignKey.CASCADE,
        ),
    ],
    indices = [
        Index(value = ["userMediaId"]),
        Index(value = ["sourceId"]),
        Index(value = ["startedAtMs"]),
        Index(value = ["status"]),
    ],
)
data class ActivitySessionEntity(
    @PrimaryKey val id: String,
    val userMediaId: String,
    val sourceId: String? = null,
    val startedAtMs: Long,
    val endedAtMs: Long? = null,
    val lastHeartbeatAtMs: Long? = null,
    val activeSeconds: Int = 0,
    val lastSequenceNumber: Int = 0,
    val lastClientNonce: String? = null,
    val sourceType: String = "mobile",
    val isManual: Boolean = false,
    val status: String = "active",
    val closeReason: String? = null,
    val notes: String? = null,
    val progressStart: Int? = null,
    val progressEnd: Int? = null,
    val createdAtMs: Long,
    val updatedAtMs: Long,
    val lastOriginDeviceId: String? = null,
)

@Entity(
    tableName = "sync_outbox",
    indices = [Index(value = ["entity", "entityId"])],
)
data class SyncOutboxEntity(
    @PrimaryKey(autoGenerate = true) val seq: Long = 0,
    val entity: String,
    val entityId: String,
    val op: String,
    val versionTs: Long,
    val originDeviceId: String? = null,
    val changedAtIso: String,
    val pushedToLan: Boolean = false,
)

@Entity(
    tableName = "sync_tombstones",
    primaryKeys = ["entity", "entityId"],
)
data class SyncTombstoneEntity(
    val entity: String,
    val entityId: String,
    val deletedAtMs: Long,
    val originDeviceId: String? = null,
)

@Entity(
    tableName = "sync_id_aliases",
    primaryKeys = ["entity", "aliasId"],
    indices = [Index(value = ["canonicalId"])],
)
data class SyncIdAliasEntity(
    val entity: String,
    val aliasId: String,
    val canonicalId: String,
    val createdAtMs: Long,
)

@Entity(
    tableName = "media_provider_refs",
    foreignKeys = [
        ForeignKey(
            entity = UserMediaEntity::class,
            parentColumns = ["id"],
            childColumns = ["userMediaId"],
            onDelete = ForeignKey.CASCADE,
            onUpdate = ForeignKey.CASCADE,
        )
    ],
    indices = [
        Index(value = ["provider", "externalId"], unique = true),
        Index(value = ["userMediaId"]),
    ],
)
data class MediaProviderRefEntity(
    @PrimaryKey val id: String,
    val userMediaId: String,
    val provider: String,
    val externalId: String,
    val url: String? = null,
    val isPrimary: Boolean = false,
    val createdAtMs: Long,
    val updatedAtMs: Long,
)

@Entity(
    tableName = "media_units",
    foreignKeys = [
        ForeignKey(
            entity = UserMediaEntity::class,
            parentColumns = ["id"],
            childColumns = ["userMediaId"],
            onDelete = ForeignKey.CASCADE,
            onUpdate = ForeignKey.CASCADE,
        )
    ],
    indices = [
        Index(value = ["userMediaId", "unitKey"], unique = true),
        Index(value = ["userMediaId", "kind", "number"]),
    ],
)
data class MediaUnitEntity(
    @PrimaryKey val id: String,
    val userMediaId: String,
    val unitKey: String,
    val kind: String,
    val number: Int,
    val parentUnitId: String? = null,
    val name: String? = null,
    val releaseDateMs: Long? = null,
    val durationMinutes: Int? = null,
    val createdAtMs: Long,
    val updatedAtMs: Long,
    val deletedAtMs: Long? = null,
)

@Entity(
    tableName = "media_events",
    foreignKeys = [
        ForeignKey(
            entity = UserMediaEntity::class,
            parentColumns = ["id"],
            childColumns = ["userMediaId"],
            onDelete = ForeignKey.CASCADE,
            onUpdate = ForeignKey.CASCADE,
        ),
        ForeignKey(
            entity = MediaUnitEntity::class,
            parentColumns = ["id"],
            childColumns = ["unitId"],
            onDelete = ForeignKey.SET_NULL,
            onUpdate = ForeignKey.CASCADE,
        ),
    ],
    indices = [
        Index(value = ["userMediaId", "occurredAtMs"]),
        Index(value = ["occurredAtMs"]),
        Index(value = ["unitId"]),
    ],
)
data class MediaEventEntity(
    @PrimaryKey val id: String,
    val userMediaId: String,
    val unitId: String? = null,
    val type: String,
    val cycle: Int = 1,
    val rating: Double? = null,
    val progressValue: Double? = null,
    val note: String? = null,
    val occurredAtMs: Long,
    val originDeviceId: String = "android",
    val createdAtMs: Long,
    val deletedAtMs: Long? = null,
)
