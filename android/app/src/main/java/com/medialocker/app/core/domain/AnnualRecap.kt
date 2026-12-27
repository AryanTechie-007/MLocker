package com.medialocker.app.core.domain

import kotlin.math.roundToInt

data class RecapMediaItem(
    val id: String,
    val title: String,
    val mediaType: String,
    val status: String,
    val rating: Double?,
    val genres: List<String>,
    val repeatCount: Int,
    val updatedYear: Int,
    val updatedMonth: Int,
)

data class RecapSessionItem(
    val year: Int,
    val month: Int,
    val activeSeconds: Int,
)

data class RatingDriftPair(
    val firstRating: Double,
    val latestRating: Double,
)

data class RecapGenreCount(val genre: String, val count: Int)
data class RecapHighlight(val id: String, val title: String, val mediaType: String, val rating: Double?)

data class AnnualRecapSummary(
    val year: Int,
    val totalCompleted: Int,
    val totalActiveHours: Double,
    val completionVelocityPerMonth: Double,
    val peakMonth: Int?,
    val rewatchCount: Int,
    val unitCompletions: Int,
    val ratingDriftAvg: Double?,
    val byCategory: Map<String, Int>,
    val topGenres: List<RecapGenreCount>,
    val highlights: List<RecapHighlight>,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/annual-recap.ts`.
 * Verified against `shared/fixtures/annual-recap-v52.json`.
 */
object AnnualRecap {
    private val MONTH_NAMES = listOf(
        "", "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
    )

    private fun round1(v: Double): Double = (v * 10.0).roundToInt() / 10.0

    fun monthName(month: Int?): String =
        if (month != null && month in 1..12) MONTH_NAMES[month] else "—"

    fun compute(
        year: Int,
        media: List<RecapMediaItem>,
        sessions: List<RecapSessionItem>,
        unitCompletions: Int,
        rewatchEvents: Int,
        ratingDrifts: List<RatingDriftPair>,
    ): AnnualRecapSummary {
        val completed = media.filter { it.updatedYear == year && it.status == "completed" }
        val activeSeconds = sessions.filter { it.year == year }.sumOf { it.activeSeconds.coerceAtLeast(0) }

        val byCategory = mutableMapOf<String, Int>()
        val genreCounts = mutableMapOf<String, Int>()
        val monthCounts = mutableMapOf<Int, Int>()
        var repeatSum = 0

        for (m in completed) {
            val cat = if (m.mediaType == "book") "novel" else m.mediaType
            byCategory[cat] = (byCategory[cat] ?: 0) + 1
            repeatSum += m.repeatCount.coerceAtLeast(0)
            if (m.updatedMonth in 1..12) {
                monthCounts[m.updatedMonth] = (monthCounts[m.updatedMonth] ?: 0) + 1
            }
            for (g in m.genres) {
                val clean = g.trim()
                if (clean.isNotEmpty()) {
                    genreCounts[clean] = (genreCounts[clean] ?: 0) + 1
                }
            }
        }

        var peakMonth: Int? = null
        var peakCount = 0
        for ((month, count) in monthCounts.entries.sortedBy { it.key }) {
            if (count > peakCount) {
                peakCount = count
                peakMonth = month
            }
        }

        val topGenres = genreCounts.entries
            .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
            .take(5)
            .map { RecapGenreCount(it.key, it.value) }

        val driftAvg = if (ratingDrifts.isNotEmpty()) {
            round1(ratingDrifts.map { it.latestRating - it.firstRating }.average())
        } else null

        val highlights = completed
            .sortedWith(compareByDescending<RecapMediaItem> { it.rating ?: 0.0 }.thenBy { it.title })
            .take(5)
            .map { RecapHighlight(it.id, it.title, it.mediaType, it.rating) }

        return AnnualRecapSummary(
            year = year,
            totalCompleted = completed.size,
            totalActiveHours = round1(activeSeconds / 3600.0),
            completionVelocityPerMonth = round1(completed.size / 12.0),
            peakMonth = peakMonth,
            rewatchCount = maxOf(repeatSum, rewatchEvents),
            unitCompletions = unitCompletions.coerceAtLeast(0),
            ratingDriftAvg = driftAvg,
            byCategory = byCategory,
            topGenres = topGenres,
            highlights = highlights,
        )
    }

    fun formatMarkdown(recap: AnnualRecapSummary): String = buildString {
        appendLine("# MLocker ${recap.year} Annual Recap")
        appendLine()
        appendLine("- **Completed:** ${recap.totalCompleted} title(s) (${recap.completionVelocityPerMonth}/mo)")
        appendLine("- **Active Tracked Time:** ${recap.totalActiveHours}h")
        appendLine("- **Unit Completions:** ${recap.unitCompletions}")
        appendLine("- **Rewatches / Repeats:** ${recap.rewatchCount}")
        appendLine("- **Peak Month:** ${monthName(recap.peakMonth)}")
        recap.ratingDriftAvg?.let {
            appendLine("- **Rating Drift on Rewatches:** ${if (it >= 0) "+" else ""}$it")
        }
        if (recap.topGenres.isNotEmpty()) {
            appendLine()
            appendLine("## Top Genres")
            recap.topGenres.forEach { appendLine("- ${it.genre} (${it.count})") }
        }
        if (recap.highlights.isNotEmpty()) {
            appendLine()
            appendLine("## Highlights")
            recap.highlights.forEach {
                val rt = it.rating?.let { r -> " · $r/10" } ?: ""
                appendLine("- **${it.title}** (${it.mediaType}$rt)")
            }
        }
    }
}
