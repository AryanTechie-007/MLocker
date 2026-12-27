package com.medialocker.app.core.domain

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.math.abs
import kotlin.math.roundToInt

@Serializable
data class PortableCollectionItem(
    val order: Int = 0,
    val title: String,
    val mediaType: String,
    val year: Int? = null,
    val rating: Double? = null,
    val status: String? = null,
)

@Serializable
data class PortableCollectionFile(
    val format: String = "mlocker-collection",
    val version: Int = 1,
    val name: String,
    val description: String? = null,
    val items: List<PortableCollectionItem> = emptyList(),
)

@Serializable
data class PortableStatsTitle(
    val title: String,
    val mediaType: String,
    val status: String = "plan_to_consume",
    val rating: Double? = null,
)

@Serializable
data class PortableStatsFile(
    val format: String = "mlocker-stats",
    val version: Int = 1,
    val displayName: String,
    val totalTitles: Int,
    val completedCount: Int,
    val averageRating: Double? = null,
    val activeHours: Double = 0.0,
    val topGenres: List<String> = emptyList(),
    val titles: List<PortableStatsTitle> = emptyList(),
)

data class FriendRatingSplit(
    val title: String,
    val yourRating: Double,
    val friendRating: Double,
    val diff: Double,
)

data class FriendStatsComparison(
    val friendName: String,
    val overlapPercent: Int,
    val sharedCount: Int,
    val sharedTitles: List<String>,
    val sharedBacklogPicks: List<String>,
    val ratingSplits: List<FriendRatingSplit>,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/collection-export.ts` (v5.5.0 shareables & comparison).
 * Verified against `shared/fixtures/shareable-v55.json`.
 */
object ShareableExport {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        prettyPrint = true
    }

    private fun normKey(mediaType: String, title: String): String {
        val cat = if (mediaType.lowercase() == "book") "novel" else mediaType.lowercase()
        val clean = title.lowercase().replace(Regex("[^a-z0-9]+"), " ").trim()
        return "$cat|$clean"
    }

    fun encodeCollection(file: PortableCollectionFile): String = json.encodeToString(file)
    fun encodeStats(file: PortableStatsFile): String = json.encodeToString(file)

    fun compareStats(mine: PortableStatsFile, friend: PortableStatsFile): FriendStatsComparison {
        val myByKey = mine.titles.associateBy { normKey(it.mediaType, it.title) }
        val frByKey = friend.titles.associateBy { normKey(it.mediaType, it.title) }
        val unionSize = (myByKey.keys + frByKey.keys).size

        val sharedTitles = mutableListOf<String>()
        val sharedBacklog = mutableListOf<String>()
        val splits = mutableListOf<FriendRatingSplit>()

        for ((k, myItem) in myByKey) {
            val frItem = frByKey[k] ?: continue
            sharedTitles.add(myItem.title)
            if (myItem.status == "plan_to_consume" && frItem.status == "plan_to_consume") {
                sharedBacklog.add(myItem.title)
            }
            if (myItem.rating != null && frItem.rating != null) {
                val diff = (abs(myItem.rating - frItem.rating) * 10.0).roundToInt() / 10.0
                splits.add(FriendRatingSplit(myItem.title, myItem.rating, frItem.rating, diff))
            }
        }

        val sortedSplits = splits.sortedWith(compareByDescending<FriendRatingSplit> { it.diff }.thenBy { it.title })
        val overlap = if (unionSize > 0) ((sharedTitles.size.toDouble() / unionSize) * 100.0).roundToInt() else 0

        return FriendStatsComparison(
            friendName = friend.displayName,
            overlapPercent = overlap,
            sharedCount = sharedTitles.size,
            sharedTitles = sharedTitles.sorted(),
            sharedBacklogPicks = sharedBacklog.sorted(),
            ratingSplits = sortedSplits.take(5),
        )
    }
}
