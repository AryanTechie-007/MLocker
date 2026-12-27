package com.medialocker.app

import com.medialocker.app.core.domain.ExternalImporters
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Validates Kotlin ExternalImporters parity against shared/fixtures/connected-importers-v43.json
 * (identical fixture validated by Vitest TS in tests/unit/connected-importers.test.ts).
 */
class ExternalImportersTest {
    private fun loadFixture(): JSONObject {
        val candidates = listOf(
            File("../../shared/fixtures/connected-importers-v43.json"),
            File("../shared/fixtures/connected-importers-v43.json"),
            File("shared/fixtures/connected-importers-v43.json"),
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Could not locate shared/fixtures/connected-importers-v43.json from ${File(".").absolutePath}")
        return JSONObject(file.readText(Charsets.UTF_8))
    }

    @Test
    fun matchesSharedImporterFixtures() {
        val root = loadFixture()

        // AniList
        val al = root.getJSONObject("anilist")
        val alRaw = al.getJSONObject("payload").toString()
        assertEquals("anilist", ExternalImporters.detectFormat(alRaw, al.getString("fileName")))
        val alParsed = ExternalImporters.detectAndParse(alRaw, al.getString("fileName"))
        assertEquals(al.getInt("expectedCount"), alParsed.items.size)
        val alFirst = alParsed.items.first()
        val expAl = al.getJSONObject("expectedFirst")
        assertEquals(expAl.getString("mediaType"), alFirst.mediaType)
        assertEquals(expAl.getString("title"), alFirst.title)
        assertEquals(expAl.getDouble("rating"), alFirst.rating ?: -1.0, 0.01)
        assertEquals(expAl.getInt("watchedEpisodes"), alFirst.watchedEpisodes)
        assertEquals(expAl.getInt("totalEpisodes"), alFirst.totalEpisodes ?: -1)
        assertEquals(expAl.getString("sourceUrl"), alFirst.sources.first().url)
        assertFalse(alFirst.overview.orEmpty().contains("<i>"))
        assertTrue(alFirst.tags.contains("rewatch"))

        // Trakt
        val tr = root.getJSONObject("trakt")
        val trRaw = tr.getJSONObject("objectPayload").toString()
        assertEquals("trakt", ExternalImporters.detectFormat(trRaw, tr.getString("fileName")))
        val trParsed = ExternalImporters.detectAndParse(trRaw, tr.getString("fileName"))
        assertEquals(tr.getInt("expectedCount"), trParsed.items.size)
        val arrival = trParsed.items.first { it.title == "Arrival" }
        assertEquals(tr.getDouble("expectedArrivalRating"), arrival.rating ?: -1.0, 0.01)
        assertEquals("completed", arrival.status)
        assertEquals(tr.getString("expectedArrivalSourceUrl"), arrival.sources.first().url)
        val andor = trParsed.items.first { it.title == "Andor" }
        assertEquals("plan_to_consume", andor.status)

        // Steam
        val st = root.getJSONObject("steam")
        val stRaw = st.getJSONObject("payload").toString()
        assertEquals("steam", ExternalImporters.detectFormat(stRaw, st.getString("fileName")))
        val stParsed = ExternalImporters.detectAndParse(stRaw, st.getString("fileName"))
        assertEquals(st.getInt("expectedCount"), stParsed.items.size)
        assertEquals(st.getDouble("expectedFirstHours"), stParsed.items[0].hoursPlayed, 0.01)
        assertEquals(st.getString("expectedFirstSourceUrl"), stParsed.items[0].sources.first().url)
        assertEquals("plan_to_consume", stParsed.items[1].status)

        // StoryGraph
        val sg = root.getJSONObject("storygraph")
        val sgRaw = sg.getString("csv")
        assertEquals("storygraph", ExternalImporters.detectFormat(sgRaw, sg.getString("fileName")))
        val sgParsed = ExternalImporters.detectAndParse(sgRaw, sg.getString("fileName"))
        assertEquals(sg.getInt("expectedCount"), sgParsed.items.size)
        assertEquals(sg.getDouble("expectedFirstRating"), sgParsed.items[0].rating ?: -1.0, 0.01)
        val expTagsArr = sg.getJSONArray("expectedFirstTags")
        val expTags = (0 until expTagsArr.length()).map { expTagsArr.getString(it) }
        assertEquals(expTags, sgParsed.items[0].tags)
        assertTrue(sgParsed.items[0].sources.first().url.contains("9780441172719"))
        assertEquals("in_progress", sgParsed.items[1].status)
    }
}
