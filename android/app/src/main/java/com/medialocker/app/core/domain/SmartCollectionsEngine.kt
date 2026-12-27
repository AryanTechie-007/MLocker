package com.medialocker.app.core.domain

import kotlinx.serialization.Serializable

@Serializable
data class SavedSmartCollectionRule(
    val id: String,
    val name: String,
    val logicMode: String = "all", // "all" | "any"
    val mediaTypes: List<String> = emptyList(),
    val statuses: List<String> = emptyList(),
    val genres: List<String> = emptyList(),
    val minRating: Double? = null,
    val minRepeatCount: Int? = null,
    val hasProviderRef: Boolean? = null,
    val inactiveDaysMin: Int? = null,
    val favoriteOnly: Boolean = false,
)

data class SmartFilterableItem(
    val id: String,
    val title: String,
    val mediaType: String,
    val status: String,
    val year: Int? = null,
    val rating: Double? = null,
    val isFavorite: Boolean = false,
    val genres: List<String> = emptyList(),
    val tags: List<String> = emptyList(),
    val repeatCount: Int = 0,
    val hasProviderRef: Boolean = false,
    val lastActivityAtMs: Long = 0L,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/smart-collections.ts` (v5.4.0 AND/OR rule groups).
 * Verified against `shared/fixtures/smart-collections-v54.json`.
 */
object SmartCollectionsEngine {
    private const val MS_PER_DAY = 86_400_000L

    fun apply(
        items: List<SmartFilterableItem>,
        rule: SavedSmartCollectionRule,
        nowMs: Long = System.currentTimeMillis(),
    ): List<SmartFilterableItem> {
        val anyMode = rule.logicMode == "any"
        val types = rule.mediaTypes.filter { it.isNotBlank() }.toSet()
        val statuses = rule.statuses.filter { it.isNotBlank() }.toSet()
        val genres = rule.genres.map { it.trim().lowercase() }.filter { it.isNotEmpty() }

        return items.filter { item ->
            val checks = mutableListOf<Boolean>()
            if (types.isNotEmpty()) checks.add(item.mediaType in types)
            if (statuses.isNotEmpty()) checks.add(item.status in statuses)
            if (rule.favoriteOnly) checks.add(item.isFavorite)
            if (rule.minRating != null) checks.add(item.rating != null && item.rating >= rule.minRating)
            if (rule.minRepeatCount != null) checks.add(item.repeatCount >= rule.minRepeatCount)
            if (rule.hasProviderRef != null) checks.add(item.hasProviderRef == rule.hasProviderRef)
            if (rule.inactiveDaysMin != null) {
                val idleDays = (nowMs - item.lastActivityAtMs).toDouble() / MS_PER_DAY
                checks.add(idleDays >= rule.inactiveDaysMin)
            }
            if (genres.isNotEmpty()) {
                val itemGenres = item.genres.map { it.lowercase() }
                checks.add(genres.any { g -> itemGenres.any { it.contains(g) } })
            }
            if (checks.isEmpty()) true
            else if (anyMode) checks.any { it }
            else checks.all { it }
        }
    }
}
