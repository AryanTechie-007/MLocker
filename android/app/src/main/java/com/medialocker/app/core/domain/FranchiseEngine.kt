package com.medialocker.app.core.domain

import kotlinx.serialization.Serializable
import kotlin.math.roundToInt

@Serializable
data class SavedFranchiseEntry(
    val id: String,
    val title: String,
    val mediaType: String = "movie",
    val relationType: String = "main",
    val isCanon: Boolean = true,
    val chronologicalOrder: Int = 0,
    val releaseOrder: Int = 0,
    val recommendedOrder: Int = 0,
    val userMediaId: String? = null,
)

@Serializable
data class SavedFranchise(
    val id: String,
    val name: String,
    val description: String? = null,
    val entries: List<SavedFranchiseEntry> = emptyList(),
)

data class FranchiseProgress(
    val totalEntries: Int,
    val canonEntries: Int,
    val linkedEntries: Int,
    val completedEntries: Int,
    val completionPercent: Int,
    val nextUnfinishedTitle: String?,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/franchise-engine.ts`.
 * Verified against `shared/fixtures/franchise-v53.json`.
 */
object FranchiseEngine {
    val RELATION_TYPES = listOf("main", "prequel", "sequel", "spinoff", "adaptation", "side_story")

    fun sortEntries(entries: List<SavedFranchiseEntry>, mode: String = "recommended"): List<SavedFranchiseEntry> =
        entries.sortedWith(
            compareBy<SavedFranchiseEntry> {
                when (mode) {
                    "chronological" -> it.chronologicalOrder
                    "release" -> it.releaseOrder
                    else -> it.recommendedOrder
                }
            }.thenBy { it.title }
        )

    fun computeProgress(
        entries: List<SavedFranchiseEntry>,
        statusesByMediaId: Map<String, String>,
    ): FranchiseProgress {
        val ordered = sortEntries(entries, "recommended")
        val canon = ordered.filter { it.isCanon }
        val linked = ordered.filter { !it.userMediaId.isNullOrBlank() }
        val denominator = if (canon.isNotEmpty()) canon else ordered
        val completedInDenom = denominator.count { e ->
            !e.userMediaId.isNullOrBlank() && statusesByMediaId[e.userMediaId] == "completed"
        }
        val completedAll = linked.count { e -> statusesByMediaId[e.userMediaId] == "completed" }
        val pct = if (denominator.isNotEmpty()) ((completedInDenom.toDouble() / denominator.size) * 100.0).roundToInt() else 0
        val next = ordered.firstOrNull { e ->
            e.isCanon && (e.userMediaId.isNullOrBlank() || statusesByMediaId[e.userMediaId] != "completed")
        } ?: ordered.firstOrNull { e ->
            e.userMediaId.isNullOrBlank() || statusesByMediaId[e.userMediaId] != "completed"
        }

        return FranchiseProgress(
            totalEntries = ordered.size,
            canonEntries = canon.size,
            linkedEntries = linked.size,
            completedEntries = completedAll,
            completionPercent = pct,
            nextUnfinishedTitle = next?.title,
        )
    }
}
