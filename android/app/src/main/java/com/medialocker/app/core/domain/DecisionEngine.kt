package com.medialocker.app.core.domain

import kotlinx.serialization.Serializable
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Pure Kotlin mirror of src/lib/domain/decision-engine.ts (MLocker v4.1).
 * Zero Android/Compose imports. Verified against shared/fixtures/decision-engine-v41.json.
 */
@Serializable
data class RecommendationFeedbackEntry(
    val key: String,
    val title: String = "",
    val mediaType: String = "",
    val kind: String, // not_interested | watched_elsewhere | want_shorter | not_in_mood | more_like_this
    val genres: List<String> = emptyList(),
    val updatedAtMs: Long,
    val snoozeUntilMs: Long? = null,
)

data class MoodPreset(
    val id: String,
    val label: String,
    val keywords: List<String>,
)

data class TimeBudgetPreset(
    val id: String,
    val label: String,
    val maxMinutes: Int?,
)

data class DecisionCandidate(
    val id: String? = null,
    val title: String,
    val mediaType: String,
    val genres: List<String>,
    val estimatedHours: Double,
    val rating: Double? = null,
    val baseScore: Double = 0.0,
)

data class RankedDecisionItem(
    val item: DecisionCandidate,
    val score: Double,
    val reasons: List<String>,
    val liked: Boolean,
)

data class DecisionFeedbackSummary(
    val hiddenCount: Int,
    val snoozedCount: Int,
    val likedCount: Int,
    val preferShorter: Boolean,
)

object DecisionEngine {
    const val DEFAULT_SNOOZE_MS: Long = 7L * 24L * 60L * 60L * 1000L

    val VALID_FEEDBACK_KINDS: Set<String> = setOf(
        "not_interested",
        "watched_elsewhere",
        "want_shorter",
        "not_in_mood",
        "more_like_this",
    )

    val MOOD_PRESETS: List<MoodPreset> = listOf(
        MoodPreset("cozy", "Cozy", listOf("slice of life", "comedy", "romance", "cozy", "family", "heartwarming")),
        MoodPreset("adrenaline", "Adrenaline", listOf("action", "thriller", "sports", "shooter", "fighting", "racing")),
        MoodPreset("cerebral", "Cerebral", listOf("mystery", "psychological", "sci-fi", "science fiction", "detective", "crime")),
        MoodPreset("epic", "Epic", listOf("fantasy", "adventure", "rpg", "war", "saga", "mythology")),
        MoodPreset("dark", "Dark", listOf("horror", "noir", "survival", "dark fantasy", "supernatural", "dystopian")),
        MoodPreset("uplifting", "Uplifting", listOf("music", "coming of age", "comedy", "sports", "adventure", "inspiring")),
        MoodPreset("atmospheric", "Atmospheric", listOf("cyberpunk", "noir", "sci-fi", "science fiction", "mystery", "ambient", "moody")),
        MoodPreset("quick_win", "Quick Win", listOf("short", "anthology", "movie", "novella")),
    )

    val TIME_BUDGET_PRESETS: List<TimeBudgetPreset> = listOf(
        TimeBudgetPreset("any", "Any length", null),
        TimeBudgetPreset("30m", "≤ 30m", 30),
        TimeBudgetPreset("1h", "≤ 1h", 60),
        TimeBudgetPreset("2h", "≤ 2h", 120),
        TimeBudgetPreset("4h", "≤ 4h", 240),
        TimeBudgetPreset("12h", "≤ 12h", 720),
    )

    fun buildFeedbackKey(id: String?, title: String, mediaType: String = "any"): String {
        val cleanId = id?.trim().orEmpty()
        if (cleanId.isNotEmpty()) return "id:$cleanId"
        val normType = mediaType.trim().lowercase().ifEmpty { "any" }
        val normTitle = title.lowercase().replace(Regex("[^a-z0-9]+"), " ").trim()
        return "title:$normType:$normTitle"
    }

    fun upsertFeedback(
        existing: List<RecommendationFeedbackEntry>,
        entry: RecommendationFeedbackEntry,
    ): List<RecommendationFeedbackEntry> {
        val kept = existing.filterNot { it.key == entry.key }
        return (kept + entry).takeLast(500)
    }

    fun summarizeFeedback(
        feedback: List<RecommendationFeedbackEntry>,
        nowMs: Long,
    ): DecisionFeedbackSummary {
        var hidden = 0
        var snoozed = 0
        var liked = 0
        var shorter = false
        for (fb in feedback) {
            when (fb.kind) {
                "not_interested", "watched_elsewhere" -> hidden += 1
                "not_in_mood" -> if (fb.snoozeUntilMs != null && fb.snoozeUntilMs > nowMs) snoozed += 1
                "more_like_this" -> liked += 1
                "want_shorter" -> shorter = true
            }
        }
        return DecisionFeedbackSummary(hidden, snoozed, liked, shorter)
    }

    fun applyDecisionRanking(
        candidates: List<DecisionCandidate>,
        feedback: List<RecommendationFeedbackEntry>,
        mood: String? = null,
        maxMinutes: Int? = null,
        nowMs: Long,
    ): List<RankedDecisionItem> {
        val byKey = mutableMapOf<String, RecommendationFeedbackEntry>()
        val likedGenres = mutableMapOf<String, Int>()
        val dislikedGenres = mutableMapOf<String, Int>()
        var preferShorter = false

        for (fb in feedback) {
            byKey[fb.key] = fb
            when (fb.kind) {
                "want_shorter" -> preferShorter = true
                "more_like_this" -> for (g in fb.genres) {
                    val k = g.trim().lowercase()
                    if (k.isNotEmpty()) likedGenres[k] = (likedGenres[k] ?: 0) + 1
                }
                "not_interested" -> for (g in fb.genres) {
                    val k = g.trim().lowercase()
                    if (k.isNotEmpty()) dislikedGenres[k] = (dislikedGenres[k] ?: 0) + 1
                }
            }
        }

        val moodPreset = mood?.trim()?.lowercase()?.let { id ->
            MOOD_PRESETS.firstOrNull { it.id == id }
        }

        val out = mutableListOf<RankedDecisionItem>()
        for (item in candidates) {
            val idKey = item.id?.let { buildFeedbackKey(it, item.title, item.mediaType) }
            val titleKey = buildFeedbackKey(null, item.title, item.mediaType)
            val fb = (idKey?.let { byKey[it] }) ?: byKey[titleKey]

            if (fb != null) {
                if (fb.kind == "not_interested" || fb.kind == "watched_elsewhere") continue
                if (fb.kind == "not_in_mood" && fb.snoozeUntilMs != null && fb.snoozeUntilMs > nowMs) continue
            }

            val estMinutes = (item.estimatedHours * 60.0).coerceAtLeast(0.0)
            if (maxMinutes != null && maxMinutes > 0 && estMinutes > maxMinutes) continue

            var score = item.baseScore
            val reasons = mutableListOf<String>()
            val lowerGenres = item.genres.map { it.trim().lowercase() }.filter { it.isNotEmpty() }

            if (moodPreset != null) {
                val hits = moodPreset.keywords.count { kw -> lowerGenres.any { g -> g.contains(kw) } }
                if (moodPreset.id == "quick_win" && estMinutes > 0.0 && estMinutes <= 180.0) {
                    score += 18.0
                    reasons.add("Quick finish")
                } else if (hits > 0) {
                    score += hits * 10.0
                    reasons.add("Matches ${moodPreset.label} mood")
                }
            }

            val likedHits = lowerGenres.sumOf { likedGenres[it] ?: 0 }
            val dislikedHits = lowerGenres.sumOf { dislikedGenres[it] ?: 0 }
            if (likedHits > 0) {
                score += min(30, likedHits * 10).toDouble()
                reasons.add("Similar to your likes")
            }
            if (dislikedHits > 0) {
                score -= min(20, dislikedHits * 6).toDouble()
            }

            if (preferShorter) {
                if (estMinutes > 0.0 && estMinutes <= 180.0) {
                    score += 14.0
                    reasons.add("Short commitment")
                } else if (estMinutes >= 600.0) {
                    score -= 10.0
                }
            }

            if (maxMinutes != null && maxMinutes > 0 && estMinutes > 0.0) {
                val label = if (maxMinutes >= 60) {
                    val tenths = (maxMinutes / 6.0).roundToInt()
                    if (tenths % 10 == 0) "${tenths / 10}h" else "${tenths / 10.0}h"
                } else {
                    "${maxMinutes}m"
                }
                reasons.add("Fits within $label")
            }

            val r = item.rating
            if (r != null && r > 0.0) {
                score += r * 1.5
            }

            out.add(
                RankedDecisionItem(
                    item = item,
                    score = (score * 10.0).roundToInt() / 10.0,
                    reasons = reasons,
                    liked = fb?.kind == "more_like_this",
                )
            )
        }

        out.sortWith(compareByDescending<RankedDecisionItem> { it.score }.thenBy { it.item.title })
        return out
    }
}
