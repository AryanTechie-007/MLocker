package com.medialocker.app.core.domain

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Pure Kotlin mirror of src/lib/domain/import-conflicts.ts (MLocker v4.2).
 * Zero Android/Compose imports. Verified against shared/fixtures/import-conflicts-v42.json.
 */
data class ImportComparableMedia(
    val title: String,
    val mediaType: String,
    val year: Int? = null,
    val status: String = "plan_to_consume",
    val rating: Double? = null,
    val review: String? = null,
    val isFavorite: Boolean = false,
    val posterUrl: String? = null,
    val overview: String? = null,
    val genres: List<String> = emptyList(),
    val tags: List<String> = emptyList(),
    val totalEpisodes: Int? = null,
    val watchedEpisodes: Int = 0,
    val totalChapters: Int? = null,
    val readChapters: Int = 0,
    val hoursPlayed: Double = 0.0,
)

data class ImportConflictItem(
    val ref: String,
    val title: String,
    val mediaType: String,
    val existingId: String,
    val existingTitle: String,
    val existingYear: Int?,
    val existingStatus: String,
    val existingRating: Double?,
    val existingProgress: String,
    val incomingYear: Int?,
    val incomingStatus: String,
    val incomingRating: Double?,
    val incomingProgress: String,
    val diffFields: List<String>,
)

data class ImportNewItemPreview(
    val ref: String,
    val title: String,
    val mediaType: String,
    val year: Int?,
    val status: String,
    val rating: Double?,
)

object ImportConflicts {
    val VALID_STRATEGIES: Set<String> = setOf("skip", "merge", "overwrite")

    private val STATUS_RANK: Map<String, Int> = mapOf(
        "plan_to_consume" to 1,
        "dropped" to 2,
        "on_hold" to 3,
        "in_progress" to 4,
        "completed" to 5,
    )

    fun formatProgressLabel(item: ImportComparableMedia): String = when (item.mediaType) {
        "anime", "tv" -> if (item.totalEpisodes != null) "Ep ${item.watchedEpisodes}/${item.totalEpisodes}" else "Ep ${item.watchedEpisodes}"
        "manga", "novel" -> if (item.totalChapters != null) "Ch ${item.readChapters}/${item.totalChapters}" else "Ch ${item.readChapters}"
        "game" -> {
            val tenths = (item.hoursPlayed * 10.0).roundToInt()
            if (tenths % 10 == 0) "${tenths / 10}h" else "${tenths / 10.0}h"
        }
        else -> "—"
    }

    private fun unionStrings(a: List<String>, b: List<String>): List<String> {
        val seen = mutableSetOf<String>()
        val out = mutableListOf<String>()
        for (raw in a + b) {
            val clean = raw.trim()
            if (clean.isEmpty()) continue
            val key = clean.lowercase()
            if (seen.add(key)) out.add(clean)
        }
        return out
    }

    private fun listDiffers(a: List<String>, b: List<String>): Boolean {
        val normA = a.map { it.trim().lowercase() }.filter { it.isNotEmpty() }.toSet()
        val normB = b.map { it.trim().lowercase() }.filter { it.isNotEmpty() }.toSet()
        return normA != normB
    }

    fun computeDiffFields(existing: ImportComparableMedia, incoming: ImportComparableMedia): List<String> {
        val diffs = mutableListOf<String>()
        if (existing.year != incoming.year && incoming.year != null) diffs.add("year")
        if (existing.status != incoming.status) diffs.add("status")
        if (existing.rating != incoming.rating && incoming.rating != null) diffs.add("rating")
        if ((existing.review ?: "").trim() != (incoming.review ?: "").trim() && !(incoming.review ?: "").trim().isEmpty()) {
            diffs.add("review")
        }
        if (existing.isFavorite != incoming.isFavorite) diffs.add("favorite")
        if (
            existing.watchedEpisodes != incoming.watchedEpisodes ||
            existing.readChapters != incoming.readChapters ||
            abs(existing.hoursPlayed - incoming.hoursPlayed) > 0.01 ||
            (incoming.totalEpisodes != null && existing.totalEpisodes != incoming.totalEpisodes) ||
            (incoming.totalChapters != null && existing.totalChapters != incoming.totalChapters)
        ) {
            diffs.add("progress")
        }
        if (incoming.genres.isNotEmpty() && listDiffers(existing.genres, incoming.genres)) diffs.add("genres")
        if (incoming.tags.isNotEmpty() && listDiffers(existing.tags, incoming.tags)) diffs.add("tags")
        if (!incoming.posterUrl.isNullOrBlank() && existing.posterUrl != incoming.posterUrl) diffs.add("poster")
        return diffs
    }

    fun pickConflictAction(
        ref: String,
        resolutions: Map<String, String>,
        defaultStrategy: String,
    ): String {
        val explicit = resolutions[ref]
        if (explicit != null && explicit in VALID_STRATEGIES) return explicit
        return if (defaultStrategy in VALID_STRATEGIES) defaultStrategy else "skip"
    }

    fun resolveConflict(
        existing: ImportComparableMedia,
        incoming: ImportComparableMedia,
        action: String,
    ): ImportComparableMedia? {
        if (action == "skip") return null
        if (action == "overwrite") {
            return ImportComparableMedia(
                title = existing.title,
                mediaType = existing.mediaType,
                year = incoming.year ?: existing.year,
                status = incoming.status,
                rating = incoming.rating ?: existing.rating,
                review = incoming.review ?: existing.review,
                isFavorite = incoming.isFavorite,
                posterUrl = incoming.posterUrl ?: existing.posterUrl,
                overview = incoming.overview ?: existing.overview,
                genres = if (incoming.genres.isNotEmpty()) incoming.genres else existing.genres,
                tags = if (incoming.tags.isNotEmpty()) incoming.tags else existing.tags,
                totalEpisodes = incoming.totalEpisodes ?: existing.totalEpisodes,
                watchedEpisodes = incoming.watchedEpisodes,
                totalChapters = incoming.totalChapters ?: existing.totalChapters,
                readChapters = incoming.readChapters,
                hoursPlayed = incoming.hoursPlayed,
            )
        }

        val existingRank = STATUS_RANK[existing.status] ?: 0
        val incomingRank = STATUS_RANK[incoming.status] ?: 0
        val mergedStatus = if (incomingRank > existingRank) incoming.status else existing.status

        return ImportComparableMedia(
            title = existing.title,
            mediaType = existing.mediaType,
            year = existing.year ?: incoming.year,
            status = mergedStatus,
            rating = existing.rating ?: incoming.rating,
            review = if (!existing.review.isNullOrBlank()) existing.review else incoming.review,
            isFavorite = existing.isFavorite || incoming.isFavorite,
            posterUrl = existing.posterUrl ?: incoming.posterUrl,
            overview = if (!existing.overview.isNullOrBlank()) existing.overview else incoming.overview,
            genres = unionStrings(existing.genres, incoming.genres),
            tags = unionStrings(existing.tags, incoming.tags),
            totalEpisodes = existing.totalEpisodes ?: incoming.totalEpisodes,
            watchedEpisodes = max(existing.watchedEpisodes, incoming.watchedEpisodes),
            totalChapters = existing.totalChapters ?: incoming.totalChapters,
            readChapters = max(existing.readChapters, incoming.readChapters),
            hoursPlayed = max(existing.hoursPlayed, incoming.hoursPlayed),
        )
    }
}
