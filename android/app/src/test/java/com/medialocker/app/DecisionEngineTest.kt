package com.medialocker.app

import com.medialocker.app.core.domain.DecisionCandidate
import com.medialocker.app.core.domain.DecisionEngine
import com.medialocker.app.core.domain.RecommendationFeedbackEntry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Validates Kotlin DecisionEngine parity against shared/fixtures/decision-engine-v41.json
 * (identical fixture validated by Vitest TS in tests/unit/decision-engine.test.ts).
 */
class DecisionEngineTest {
    private fun loadFixture(): JSONObject {
        val candidates = listOf(
            File("../../shared/fixtures/decision-engine-v41.json"),
            File("../shared/fixtures/decision-engine-v41.json"),
            File("shared/fixtures/decision-engine-v41.json"),
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Could not locate shared/fixtures/decision-engine-v41.json from ${File(".").absolutePath}")
        return JSONObject(file.readText(Charsets.UTF_8))
    }

    @Test
    fun matchesSharedRankingAndSnoozeFixture() {
        val root = loadFixture()
        val nowMs = root.getLong("nowMs")
        val caseObj = root.getJSONArray("rankingCases").getJSONObject(0)

        val fbArr = caseObj.getJSONArray("feedback")
        val feedback = (0 until fbArr.length()).map { i ->
            val o = fbArr.getJSONObject(i)
            val genresArr = o.getJSONArray("genres")
            val genres = (0 until genresArr.length()).map { g -> genresArr.getString(g) }
            RecommendationFeedbackEntry(
                key = o.getString("key"),
                title = o.optString("title", ""),
                mediaType = o.optString("mediaType", ""),
                kind = o.getString("kind"),
                genres = genres,
                updatedAtMs = o.getLong("updatedAtMs"),
                snoozeUntilMs = if (o.isNull("snoozeUntilMs")) null else o.getLong("snoozeUntilMs"),
            )
        }

        val candArr = caseObj.getJSONArray("candidates")
        val candidates = (0 until candArr.length()).map { i ->
            val o = candArr.getJSONObject(i)
            val genresArr = o.getJSONArray("genres")
            val genres = (0 until genresArr.length()).map { g -> genresArr.getString(g) }
            DecisionCandidate(
                id = if (o.isNull("id")) null else o.getString("id"),
                title = o.getString("title"),
                mediaType = o.getString("mediaType"),
                genres = genres,
                estimatedHours = o.getDouble("estimatedHours"),
                rating = if (o.isNull("rating")) null else o.getDouble("rating"),
                baseScore = o.optDouble("baseScore", 0.0),
            )
        }

        val ranked = DecisionEngine.applyDecisionRanking(
            candidates = candidates,
            feedback = feedback,
            mood = if (caseObj.isNull("mood")) null else caseObj.getString("mood"),
            maxMinutes = if (caseObj.isNull("maxMinutes")) null else caseObj.getInt("maxMinutes"),
            nowMs = nowMs,
        )

        val ids = ranked.map { it.item.id }
        assertEquals(caseObj.getString("expectedTopId"), ids.first())

        val excluded = caseObj.getJSONArray("expectedExcludedIds")
        for (i in 0 until excluded.length()) {
            assertFalse("Should exclude ${excluded.getString(i)}", ids.contains(excluded.getString(i)))
        }

        val included = caseObj.getJSONArray("expectedIncludedIds")
        for (i in 0 until included.length()) {
            assertTrue("Should include ${included.getString(i)}", ids.contains(included.getString(i)))
        }

        val top = ranked.first()
        assertFalse(top.liked)
        assertTrue(top.reasons.contains("Matches Atmospheric mood"))
        assertTrue(top.reasons.contains("Similar to your likes"))
        assertTrue(top.reasons.contains("Short commitment"))
        assertTrue(top.reasons.contains("Fits within 3h"))

        val sumExpected = root.getJSONObject("summaryCase")
        val summary = DecisionEngine.summarizeFeedback(feedback, nowMs)
        assertEquals(sumExpected.getInt("expectedHidden"), summary.hiddenCount)
        assertEquals(sumExpected.getInt("expectedSnoozed"), summary.snoozedCount)
        assertEquals(sumExpected.getInt("expectedLiked"), summary.likedCount)
        assertEquals(sumExpected.getBoolean("expectedPreferShorter"), summary.preferShorter)
    }

    @Test
    fun buildsStableKeysAndReplacesUpsertedEntries() {
        assertEquals("id:abc", DecisionEngine.buildFeedbackKey("abc", "Dune", "novel"))
        assertEquals("title:movie:blade runner 2049", DecisionEngine.buildFeedbackKey(null, "Blade Runner: 2049!", "MOVIE"))

        val first = RecommendationFeedbackEntry(
            key = "id:abc",
            title = "Dune",
            mediaType = "novel",
            kind = "not_in_mood",
            genres = listOf("Sci-Fi"),
            updatedAtMs = 1000L,
            snoozeUntilMs = 1000L + DecisionEngine.DEFAULT_SNOOZE_MS,
        )
        val replaced = first.copy(kind = "more_like_this", snoozeUntilMs = null, updatedAtMs = 2000L)
        val updated = DecisionEngine.upsertFeedback(listOf(first), replaced)
        assertEquals(1, updated.size)
        assertEquals("more_like_this", updated.first().kind)
        assertEquals(null, updated.first().snoozeUntilMs)
    }
}
