package com.medialocker.app.core.domain

import kotlinx.serialization.Serializable

@Serializable
data class HistoryProviderRefWire(
    val id: String,
    val userMediaId: String,
    val provider: String,
    val externalId: String,
    val url: String? = null,
    val isPrimary: Boolean = false,
    val createdAtMs: Long,
    val updatedAtMs: Long,
)

@Serializable
data class HistoryUnitWire(
    val id: String,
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

@Serializable
data class HistoryEventWire(
    val id: String,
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

@Serializable
data class SyncHistoryBundle(
    val version: Int = 2,
    val providerRefs: List<HistoryProviderRefWire> = emptyList(),
    val units: List<HistoryUnitWire> = emptyList(),
    val events: List<HistoryEventWire> = emptyList(),
)

/**
 * Pure Kotlin parity port of `src/lib/domain/sync-v2.ts`.
 * Verified against `shared/fixtures/sync-v2-v49.json`.
 */
object SyncV2 {
    const val PROTOCOL_VERSION = 2

    fun incomingProviderRefWins(localUpdatedAtMs: Long?, incomingUpdatedAtMs: Long): Boolean {
        if (localUpdatedAtMs == null) return true
        return incomingUpdatedAtMs > localUpdatedAtMs
    }

    fun incomingUnitWins(
        localExists: Boolean,
        localUpdatedAtMs: Long,
        localDeletedAtMs: Long?,
        incomingUpdatedAtMs: Long,
        incomingDeletedAtMs: Long?,
    ): Boolean {
        if (!localExists) return true
        val localStamp = maxOf(localUpdatedAtMs, localDeletedAtMs ?: 0L)
        val incomingStamp = maxOf(incomingUpdatedAtMs, incomingDeletedAtMs ?: 0L)
        return incomingStamp > localStamp
    }

    fun incomingEventWins(
        localExists: Boolean,
        localDeletedAtMs: Long?,
        localOriginDeviceId: String,
        incomingDeletedAtMs: Long?,
        incomingOriginDeviceId: String,
    ): Boolean {
        if (!localExists) return true
        if (incomingDeletedAtMs != null && localDeletedAtMs == null) return true
        if (incomingDeletedAtMs == null && localDeletedAtMs != null) return false
        if (incomingDeletedAtMs != null && localDeletedAtMs != null) {
            if (incomingDeletedAtMs > localDeletedAtMs) return true
            if (incomingDeletedAtMs < localDeletedAtMs) return false
            return incomingOriginDeviceId > localOriginDeviceId
        }
        return false
    }
}
