package com.medialocker.app.core.domain

/**
 * Pure Kotlin mirror of src/lib/domain/metadata-refresh.ts (MLocker v4.7).
 * Never touches user-authored fields (rating, review, status, progress, notes, favorites).
 * Verified against shared/fixtures/metadata-refresh-v47.json.
 */
data class RefreshableMetadataSnapshot(
    val posterUrl: String? = null,
    val year: Int? = null,
    val genres: List<String> = emptyList(),
    val overview: String? = null,
)

data class MetadataPatchResult(
    val patch: RefreshableMetadataSnapshot,
    val updatedFields: List<String>,
)

object MetadataRefresh {
    val REFRESHABLE_FIELDS = listOf("posterUrl", "year", "genres", "overview")
    private val PLACEHOLDER_BY_RE = Regex("^By\\s+", RegexOption.IGNORE_CASE)

    fun isPlaceholderOverview(raw: String?): Boolean {
        val t = raw?.trim().orEmpty()
        return t.isEmpty() || PLACEHOLDER_BY_RE.containsMatchIn(t)
    }

    fun computePatch(
        existing: RefreshableMetadataSnapshot,
        incoming: RefreshableMetadataSnapshot,
        mode: String,
        fields: List<String>,
    ): MetadataPatchResult {
        val fieldSet = fields.toSet()
        val overwrite = mode == "overwrite_selected"
        val updated = mutableListOf<String>()

        var poster = existing.posterUrl
        var year = existing.year
        var genres = existing.genres.toList()
        var overview = existing.overview

        if ("posterUrl" in fieldSet && !incoming.posterUrl.isNullOrBlank()) {
            val clean = incoming.posterUrl.trim()
            val apply = if (overwrite) clean != existing.posterUrl else existing.posterUrl.isNullOrBlank()
            if (apply) {
                poster = clean
                updated.add("posterUrl")
            }
        }

        if ("year" in fieldSet && incoming.year != null && incoming.year > 1800) {
            val apply = if (overwrite) incoming.year != existing.year else existing.year == null
            if (apply) {
                year = incoming.year
                updated.add("year")
            }
        }

        if ("genres" in fieldSet && incoming.genres.isNotEmpty()) {
            val cleanGenres = incoming.genres.map { it.trim() }.filter { it.isNotEmpty() }.take(10)
            val same = cleanGenres.size == existing.genres.size &&
                cleanGenres.indices.all { cleanGenres[it].equals(existing.genres[it], ignoreCase = true) }
            val apply = if (overwrite) cleanGenres.isNotEmpty() && !same else existing.genres.isEmpty()
            if (apply) {
                genres = cleanGenres
                updated.add("genres")
            }
        }

        if ("overview" in fieldSet && !incoming.overview.isNullOrBlank()) {
            val cleanOv = incoming.overview.trim().take(10000)
            val apply = if (overwrite) cleanOv != existing.overview?.trim().orEmpty() else isPlaceholderOverview(existing.overview)
            if (apply) {
                overview = cleanOv
                updated.add("overview")
            }
        }

        return MetadataPatchResult(
            patch = RefreshableMetadataSnapshot(poster, year, genres, overview),
            updatedFields = updated,
        )
    }
}
