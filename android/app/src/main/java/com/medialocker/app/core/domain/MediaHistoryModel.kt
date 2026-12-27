package com.medialocker.app.core.domain

import kotlin.math.roundToInt

/**
 * Pure Kotlin mirror of src/lib/domain/media-history.ts for MLocker v4.0's
 * Title-Unit-Event architecture. Zero Android/Compose imports.
 * Verified against shared/fixtures/media-history-v4.json.
 */
data class MediaProviderRef(
    val provider: String,
    val externalId: String,
    val url: String? = null,
    val isPrimary: Boolean = false,
)

data class MediaUnitSpec(
    val id: String,
    val titleId: String,
    val kind: String,
    val number: Int,
    val parentUnitId: String? = null,
    val name: String? = null,
    val releaseDateMs: Long? = null,
    val durationMinutes: Int? = null,
)

data class MediaEventSpec(
    val id: String,
    val titleId: String,
    val unitId: String? = null,
    val type: String,
    val cycle: Int = 1,
    val rating: Double? = null,
    val progressValue: Double? = null,
    val note: String? = null,
    val occurredAtMs: Long,
    val originDeviceId: String,
    val deletedAtMs: Long? = null,
)

data class TitleHistorySummary(
    val trackableUnitCount: Int,
    val completedUniqueCount: Int,
    val totalCompletionEvents: Int,
    val repeatCount: Int,
    val latestCycle: Int,
    val lastActivityAtMs: Long?,
    val completionPercent: Int,
    val averageUnitRating: Double?,
    val unitRatings: Map<String, Double>,
)

data class DerivedProgressCounters(
    val watchedEpisodes: Int?,
    val totalEpisodes: Int?,
    val readChapters: Int?,
    val totalChapters: Int?,
    val repeatCount: Int,
    val lastActivityAtMs: Long?,
)

object MediaHistoryEngine {
    val CONTAINER_UNIT_KINDS: Set<String> = setOf("season", "volume")

    fun canonicalMediaType(mediaType: String): String {
        val norm = mediaType.trim().lowercase()
        return if (norm == "book") "novel" else norm
    }

    fun normalizeProviderKey(provider: String, externalId: String): String =
        "${provider.trim().lowercase()}:${externalId.trim()}"

    fun mergeProviderRefs(
        existing: List<MediaProviderRef>,
        incoming: List<MediaProviderRef>,
    ): List<MediaProviderRef> {
        val byKey = LinkedHashMap<String, MediaProviderRef>()
        for (raw in existing + incoming) {
            val provider = raw.provider.trim().lowercase()
            val externalId = raw.externalId.trim()
            if (provider.isEmpty() || externalId.isEmpty()) continue
            val key = normalizeProviderKey(provider, externalId)
            val prev = byKey[key]
            byKey[key] = if (prev == null) {
                MediaProviderRef(
                    provider = provider,
                    externalId = externalId,
                    url = raw.url,
                    isPrimary = raw.isPrimary,
                )
            } else {
                prev.copy(
                    url = prev.url ?: raw.url,
                    isPrimary = prev.isPrimary || raw.isPrimary,
                )
            }
        }
        val list = byKey.values.toMutableList()
        if (list.isNotEmpty() && list.none { it.isPrimary }) {
            list[0] = list[0].copy(isPrimary = true)
        }
        return list
    }

    fun makeDefaultUnitKey(
        mediaType: String,
        unitKind: String,
        number: Int,
        parentNumber: Int? = null,
    ): String {
        val type = canonicalMediaType(mediaType)
        return if (parentNumber != null) {
            "$type:s$parentNumber:$unitKind:$number"
        } else {
            "$type:$unitKind:$number"
        }
    }

    fun sortMediaEvents(events: List<MediaEventSpec>): List<MediaEventSpec> =
        events.sortedWith(
            compareBy<MediaEventSpec> { it.occurredAtMs }
                .thenBy { it.originDeviceId }
                .thenBy { it.id },
        )

    private fun round1(value: Double): Double = (value * 10.0).roundToInt() / 10.0

    fun deriveTitleHistorySummary(
        units: List<MediaUnitSpec>,
        events: List<MediaEventSpec>,
    ): TitleHistorySummary {
        val trackableIds = units.filter { it.kind !in CONTAINER_UNIT_KINDS }.map { it.id }.toSet()
        val trackableUnitCount = trackableIds.size

        val liveEvents = sortMediaEvents(events.filter { it.deletedAtMs == null })
        val completedStateByUnit = mutableMapOf<String, Boolean>()
        val completionCyclesByUnit = mutableMapOf<String, MutableSet<Int>>()
        val unitRatingsMap = mutableMapOf<String, Double>()

        var totalCompletionEvents = 0
        var latestCycle = 1
        var lastActivityAtMs: Long? = null

        for (ev in liveEvents) {
            if (lastActivityAtMs == null || ev.occurredAtMs > lastActivityAtMs) {
                lastActivityAtMs = ev.occurredAtMs
            }
            if (ev.cycle > latestCycle) {
                latestCycle = ev.cycle
            }
            val uid = ev.unitId ?: continue
            if (uid !in trackableIds) continue

            when (ev.type) {
                "completed" -> {
                    totalCompletionEvents += 1
                    completedStateByUnit[uid] = true
                    completionCyclesByUnit.getOrPut(uid) { mutableSetOf() }.add(ev.cycle)
                }
                "uncompleted" -> {
                    completedStateByUnit[uid] = false
                }
                "rated" -> {
                    val r = ev.rating
                    if (r != null && r.isFinite()) {
                        unitRatingsMap[uid] = r
                    }
                }
            }
        }

        val completedUniqueCount = completedStateByUnit.values.count { it }
        val repeatCount = completionCyclesByUnit.values.sumOf { if (it.size > 1) it.size - 1 else 0 }
        val completionPercent = if (trackableUnitCount > 0) {
            ((completedUniqueCount.toDouble() / trackableUnitCount.toDouble()) * 100.0)
                .roundToInt()
                .coerceAtMost(100)
        } else {
            0
        }

        val sortedRatings = unitRatingsMap.toSortedMap()
        val avg = if (sortedRatings.isNotEmpty()) {
            round1(sortedRatings.values.sum() / sortedRatings.size.toDouble())
        } else {
            null
        }

        return TitleHistorySummary(
            trackableUnitCount = trackableUnitCount,
            completedUniqueCount = completedUniqueCount,
            totalCompletionEvents = totalCompletionEvents,
            repeatCount = repeatCount,
            latestCycle = latestCycle,
            lastActivityAtMs = lastActivityAtMs,
            completionPercent = completionPercent,
            averageUnitRating = avg,
            unitRatings = sortedRatings,
        )
    }

    fun deriveProgressCounters(
        mediaType: String,
        units: List<MediaUnitSpec>,
        events: List<MediaEventSpec>,
    ): DerivedProgressCounters {
        val type = canonicalMediaType(mediaType)
        val summary = deriveTitleHistorySummary(units, events)
        return when (type) {
            "anime", "tv" -> DerivedProgressCounters(
                watchedEpisodes = summary.completedUniqueCount,
                totalEpisodes = summary.trackableUnitCount.takeIf { it > 0 },
                readChapters = null,
                totalChapters = null,
                repeatCount = summary.repeatCount,
                lastActivityAtMs = summary.lastActivityAtMs,
            )
            "manga", "novel" -> DerivedProgressCounters(
                watchedEpisodes = null,
                totalEpisodes = null,
                readChapters = summary.completedUniqueCount,
                totalChapters = summary.trackableUnitCount.takeIf { it > 0 },
                repeatCount = summary.repeatCount,
                lastActivityAtMs = summary.lastActivityAtMs,
            )
            else -> DerivedProgressCounters(
                watchedEpisodes = null,
                totalEpisodes = null,
                readChapters = null,
                totalChapters = null,
                repeatCount = summary.repeatCount,
                lastActivityAtMs = summary.lastActivityAtMs,
            )
        }
    }
}
