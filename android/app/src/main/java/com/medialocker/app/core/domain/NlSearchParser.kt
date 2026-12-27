package com.medialocker.app.core.domain

data class NlFilterChip(
    val id: String,
    val label: String,
    val kind: String,
)

data class ParsedNlQuery(
    val mediaType: String?,
    val status: String?,
    val genres: List<String>,
    val minRating: Double?,
    val maxHours: Double?,
    val minHours: Double?,
    val favoriteOnly: Boolean,
    val rewatchedOnly: Boolean,
    val residualText: String,
    val chips: List<NlFilterChip>,
) {
    val isStructured: Boolean get() = chips.isNotEmpty()
}

data class NlSearchableItem(
    val id: String,
    val title: String,
    val mediaType: String,
    val status: String,
    val rating: Double?,
    val isFavorite: Boolean,
    val genres: List<String>,
    val tags: List<String>,
    val hoursPlayed: Double,
    val repeatCount: Int,
    val totalEpisodes: Int? = null,
    val totalChapters: Int? = null,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/nl-search.ts`.
 * Verified against `shared/fixtures/nl-search-v51.json`.
 */
object NlSearchParser {
    private val KNOWN_GENRES = listOf(
        "sci-fi", "science fiction", "fantasy", "horror", "thriller", "mystery",
        "romance", "comedy", "drama", "action", "adventure", "slice of life",
        "cyberpunk", "psychological", "historical", "rpg",
    )

    private val GENRE_ALIASES = mapOf(
        "sci-fi" to listOf("sci-fi", "science fiction", "scifi"),
        "science fiction" to listOf("sci-fi", "science fiction", "scifi"),
    )

    private fun strip(text: String, regex: Regex): String =
        regex.replace(text, " ").replace(Regex("\\s+"), " ").trim()

    fun parse(rawQuery: String): ParsedNlQuery {
        var working = " ${rawQuery.lowercase().trim()} "
        val chips = mutableListOf<NlFilterChip>()

        val typeRules = listOf(
            Regex("\\b(movies?|films?)\\b") to ("movie" to "Movies"),
            Regex("\\banime\\b") to ("anime" to "Anime"),
            Regex("\\bmanga\\b") to ("manga" to "Manga"),
            Regex("\\b(games?|gaming)\\b") to ("game" to "Games"),
            Regex("\\b(books?|novels?)\\b") to ("novel" to "Books"),
            Regex("\\b(tv|shows?|series)\\b") to ("tv" to "TV Shows"),
        )
        var mediaType: String? = null
        for ((rx, pair) in typeRules) {
            if (rx.containsMatchIn(working)) {
                mediaType = pair.first
                working = strip(working, rx)
                chips.add(NlFilterChip("type:${pair.first}", pair.second, "type"))
                break
            }
        }

        val statusRules = listOf(
            Regex("\\b(unwatched|unread|unplayed|backlog|planned|plan to consume)\\b") to ("plan_to_consume" to "Planned"),
            Regex("\\b(dropped|abandoned)\\b") to ("dropped" to "Dropped"),
            Regex("\\b(completed|finished)\\b") to ("completed" to "Completed"),
            Regex("\\b(watching|reading|playing|in progress|active)\\b") to ("in_progress" to "In Progress"),
            Regex("\\b(on hold|paused)\\b") to ("on_hold" to "On Hold"),
        )
        var status: String? = null
        for ((rx, pair) in statusRules) {
            if (rx.containsMatchIn(working)) {
                status = pair.first
                working = strip(working, rx)
                chips.add(NlFilterChip("status:${pair.first}", pair.second, "status"))
                break
            }
        }

        var favoriteOnly = false
        val favRx = Regex("\\b(favou?rites?|favs?|loved)\\b")
        if (favRx.containsMatchIn(working)) {
            favoriteOnly = true
            working = strip(working, favRx)
            chips.add(NlFilterChip("flag:favorite", "Favorites", "favorite"))
        }

        var rewatchedOnly = false
        val rwRx = Regex("\\b(rewatched|reread|replayed|rewatch|repeat|repeats)\\b")
        if (rwRx.containsMatchIn(working)) {
            rewatchedOnly = true
            working = strip(working, rwRx)
            chips.add(NlFilterChip("flag:rewatched", "Rewatched / Repeated", "rewatched"))
        }

        var minRating: Double? = null
        val ratingRx = Regex("(?:rated\\s*|rating\\s*|[>≥]\\s*)(\\d+(?:\\.\\d+)?)\\s*\\+?")
        ratingRx.find(working)?.let { m ->
            val v = m.groupValues[1].toDoubleOrNull()
            if (v != null && v in 0.0..10.0) {
                minRating = v
                working = working.replace(m.value, " ")
                val lbl = if (v % 1.0 == 0.0) v.toInt().toString() else v.toString()
                chips.add(NlFilterChip("rating:min:$lbl", "Rated $lbl+", "rating"))
            }
        }

        var maxHours: Double? = null
        val maxHrRx = Regex("(?:under|less than|<)\\s*(\\d+(?:\\.\\d+)?)\\s*(?:h|hrs?|hours?)\\b")
        maxHrRx.find(working)?.let { m ->
            val v = m.groupValues[1].toDoubleOrNull()
            if (v != null && v > 0.0) {
                maxHours = v
                working = working.replace(m.value, " ")
                val lbl = if (v % 1.0 == 0.0) v.toInt().toString() else v.toString()
                chips.add(NlFilterChip("hours:max:$lbl", "Under ${lbl}h", "hours"))
            }
        }

        var minHours: Double? = null
        val minHrRx = Regex("(?:after|over|more than|>)\\s*(\\d+(?:\\.\\d+)?)\\s*(?:h|hrs?|hours?)\\b")
        minHrRx.find(working)?.let { m ->
            val v = m.groupValues[1].toDoubleOrNull()
            if (v != null && v > 0.0) {
                minHours = v
                working = working.replace(m.value, " ")
                val lbl = if (v % 1.0 == 0.0) v.toInt().toString() else v.toString()
                chips.add(NlFilterChip("hours:min:$lbl", "Over ${lbl}h", "hours"))
            }
        }

        val genres = mutableListOf<String>()
        for (g in KNOWN_GENRES) {
            val rx = Regex("\\b${Regex.escape(g)}\\b", RegexOption.IGNORE_CASE)
            if (rx.containsMatchIn(working)) {
                if (g == "science fiction" && "sci-fi" in genres) continue
                genres.add(g)
                working = strip(working, rx)
                chips.add(NlFilterChip("genre:$g", g, "genre"))
            }
        }

        val residual = strip(working, Regex("\\b(i|my|me|the|a|an|that|which|with|in|of|and|or|are|is|have|had)\\b"))
        return ParsedNlQuery(
            mediaType = mediaType,
            status = status,
            genres = genres,
            minRating = minRating,
            maxHours = maxHours,
            minHours = minHours,
            favoriteOnly = favoriteOnly,
            rewatchedOnly = rewatchedOnly,
            residualText = residual,
            chips = chips,
        )
    }

    private fun estimateHours(item: NlSearchableItem): Double = when (item.mediaType) {
        "game" -> item.hoursPlayed
        "movie" -> 2.0
        "anime" -> ((item.totalEpisodes ?: 12) * 24.0) / 60.0
        "tv" -> ((item.totalEpisodes ?: 10) * 45.0) / 60.0
        "manga" -> ((item.totalChapters ?: 30) * 7.0) / 60.0
        "novel", "book" -> ((item.totalChapters ?: 20) * 25.0) / 60.0
        else -> 2.0
    }

    fun matches(
        item: NlSearchableItem,
        parsed: ParsedNlQuery,
        disabledChipIds: Set<String> = emptySet(),
    ): Boolean {
        val canonicalType = if (item.mediaType == "book") "novel" else item.mediaType
        if (parsed.mediaType != null && "type:${parsed.mediaType}" !in disabledChipIds && canonicalType != parsed.mediaType) return false
        if (parsed.status != null && "status:${parsed.status}" !in disabledChipIds && item.status != parsed.status) return false
        if (parsed.favoriteOnly && "flag:favorite" !in disabledChipIds && !item.isFavorite) return false
        if (parsed.rewatchedOnly && "flag:rewatched" !in disabledChipIds && item.repeatCount <= 0) return false
        if (parsed.minRating != null) {
            val lbl = if (parsed.minRating % 1.0 == 0.0) parsed.minRating.toInt().toString() else parsed.minRating.toString()
            if ("rating:min:$lbl" !in disabledChipIds && (item.rating == null || item.rating < parsed.minRating)) return false
        }
        val hrs = estimateHours(item)
        if (parsed.maxHours != null) {
            val lbl = if (parsed.maxHours % 1.0 == 0.0) parsed.maxHours.toInt().toString() else parsed.maxHours.toString()
            if ("hours:max:$lbl" !in disabledChipIds && hrs > parsed.maxHours) return false
        }
        if (parsed.minHours != null) {
            val lbl = if (parsed.minHours % 1.0 == 0.0) parsed.minHours.toInt().toString() else parsed.minHours.toString()
            if ("hours:min:$lbl" !in disabledChipIds && hrs < parsed.minHours) return false
        }
        val lowerGenres = item.genres.map { it.lowercase() }
        for (g in parsed.genres) {
            if ("genre:$g" in disabledChipIds) continue
            val aliases = GENRE_ALIASES[g] ?: listOf(g)
            if (lowerGenres.none { ig -> aliases.any { ig.contains(it) } }) return false
        }
        if (parsed.residualText.isNotEmpty()) {
            val hay = "${item.title} ${item.genres.joinToString(" ")} ${item.tags.joinToString(" ")}".lowercase()
            if (!hay.contains(parsed.residualText)) return false
        }
        return true
    }
}
