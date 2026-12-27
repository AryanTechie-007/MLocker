package com.medialocker.app

import com.medialocker.app.core.domain.MediaEventSpec
import com.medialocker.app.core.domain.MediaHistoryEngine
import com.medialocker.app.core.domain.MediaProviderRef
import com.medialocker.app.core.domain.MediaUnitSpec
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File

class MediaHistoryModelTest {
    private fun loadFixture(): JSONObject {
        val candidates = listOf(
            File("../../shared/fixtures/media-history-v4.json"),
            File("../shared/fixtures/media-history-v4.json"),
            File("shared/fixtures/media-history-v4.json"),
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Shared fixture media-history-v4.json not found from ${File(".").absolutePath}")
        return JSONObject(file.readText())
    }

    @Test
    fun mergesProviderRefsMatchingSharedFixture() {
        val fixture = loadFixture()
        val cases = fixture.getJSONArray("providerRefCases")
        for (i in 0 until cases.length()) {
            val tc = cases.getJSONObject(i)
            val existingArr = tc.getJSONArray("existing")
            val incomingArr = tc.getJSONArray("incoming")
            val existing = (0 until existingArr.length()).map { j ->
                val o = existingArr.getJSONObject(j)
                MediaProviderRef(o.getString("provider"), o.getString("externalId"), isPrimary = o.optBoolean("isPrimary", false))
            }
            val incoming = (0 until incomingArr.length()).map { j ->
                val o = incomingArr.getJSONObject(j)
                MediaProviderRef(o.getString("provider"), o.getString("externalId"), isPrimary = o.optBoolean("isPrimary", false))
            }
            val merged = MediaHistoryEngine.mergeProviderRefs(existing, incoming)
            assertEquals(tc.getString("name"), tc.getInt("expectedCount"), merged.size)
            val primary = merged.firstOrNull { it.isPrimary }
            assertNotNull(primary)
            assertEquals(
                tc.getString("expectedPrimaryKey"),
                MediaHistoryEngine.normalizeProviderKey(primary!!.provider, primary.externalId),
            )
        }
    }

    @Test
    fun buildsUnitNaturalKeysMatchingSharedFixture() {
        val fixture = loadFixture()
        val cases = fixture.getJSONArray("unitKeyCases")
        for (i in 0 until cases.length()) {
            val tc = cases.getJSONObject(i)
            val parentNumber = if (tc.isNull("parentNumber")) null else tc.getInt("parentNumber")
            assertEquals(
                tc.getString("expected"),
                MediaHistoryEngine.makeDefaultUnitKey(
                    mediaType = tc.getString("mediaType"),
                    unitKind = tc.getString("unitKind"),
                    number = tc.getInt("number"),
                    parentNumber = parentNumber,
                ),
            )
        }
    }

    @Test
    fun replaysSharedHistoryCasesAndProjectsCountersIdentically() {
        val fixture = loadFixture()
        val cases = fixture.getJSONArray("historyCases")
        for (i in 0 until cases.length()) {
            val tc = cases.getJSONObject(i)
            val name = tc.getString("name")
            val unitsArr = tc.getJSONArray("units")
            val units = (0 until unitsArr.length()).map { j ->
                val o = unitsArr.getJSONObject(j)
                MediaUnitSpec(
                    id = o.getString("id"),
                    titleId = o.getString("titleId"),
                    kind = o.getString("kind"),
                    number = o.getInt("number"),
                    parentUnitId = if (o.isNull("parentUnitId")) null else o.getString("parentUnitId"),
                    name = if (o.isNull("name")) null else o.getString("name"),
                )
            }
            val eventsArr = tc.getJSONArray("events")
            val events = (0 until eventsArr.length()).map { j ->
                val o = eventsArr.getJSONObject(j)
                MediaEventSpec(
                    id = o.getString("id"),
                    titleId = o.getString("titleId"),
                    unitId = if (o.isNull("unitId")) null else o.getString("unitId"),
                    type = o.getString("type"),
                    cycle = o.optInt("cycle", 1),
                    rating = if (o.isNull("rating")) null else o.getDouble("rating"),
                    occurredAtMs = o.getLong("occurredAtMs"),
                    originDeviceId = o.getString("originDeviceId"),
                    deletedAtMs = if (o.isNull("deletedAtMs")) null else o.getLong("deletedAtMs"),
                )
            }
            val exp = tc.getJSONObject("expected")
            val summary = MediaHistoryEngine.deriveTitleHistorySummary(units, events)
            assertEquals(name, exp.getInt("trackableUnitCount"), summary.trackableUnitCount)
            assertEquals(name, exp.getInt("completedUniqueCount"), summary.completedUniqueCount)
            assertEquals(name, exp.getInt("totalCompletionEvents"), summary.totalCompletionEvents)
            assertEquals(name, exp.getInt("repeatCount"), summary.repeatCount)
            assertEquals(name, exp.getInt("latestCycle"), summary.latestCycle)
            assertEquals(name, exp.getLong("lastActivityAtMs"), summary.lastActivityAtMs)
            assertEquals(name, exp.getInt("completionPercent"), summary.completionPercent)
            if (exp.isNull("averageUnitRating")) {
                assertNull(name, summary.averageUnitRating)
            } else {
                assertEquals(name, exp.getDouble("averageUnitRating"), summary.averageUnitRating!!, 0.001)
            }
            val expRatings = exp.getJSONObject("unitRatings")
            assertEquals(name, expRatings.length(), summary.unitRatings.size)
            for (k in expRatings.keys()) {
                assertEquals(name, expRatings.getDouble(k), summary.unitRatings[k]!!, 0.001)
            }

            val counters = MediaHistoryEngine.deriveProgressCounters(tc.getString("mediaType"), units, events)
            assertEquals(name, if (exp.isNull("cachedWatchedEpisodes")) null else exp.getInt("cachedWatchedEpisodes"), counters.watchedEpisodes)
            assertEquals(name, if (exp.isNull("cachedTotalEpisodes")) null else exp.getInt("cachedTotalEpisodes"), counters.totalEpisodes)
            assertEquals(name, if (exp.isNull("cachedReadChapters")) null else exp.getInt("cachedReadChapters"), counters.readChapters)
            assertEquals(name, if (exp.isNull("cachedTotalChapters")) null else exp.getInt("cachedTotalChapters"), counters.totalChapters)
            assertEquals(name, exp.getInt("repeatCount"), counters.repeatCount)
            assertEquals(name, exp.getLong("lastActivityAtMs"), counters.lastActivityAtMs)
        }
    }
}
