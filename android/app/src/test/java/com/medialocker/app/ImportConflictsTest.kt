package com.medialocker.app

import com.medialocker.app.core.domain.ImportComparableMedia
import com.medialocker.app.core.domain.ImportConflicts
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File

/**
 * Validates Kotlin ImportConflicts parity against shared/fixtures/import-conflicts-v42.json
 * (identical fixture validated by Vitest TS in tests/unit/import-conflicts.test.ts).
 */
class ImportConflictsTest {
    private fun loadFixture(): JSONObject {
        val candidates = listOf(
            File("../../shared/fixtures/import-conflicts-v42.json"),
            File("../shared/fixtures/import-conflicts-v42.json"),
            File("shared/fixtures/import-conflicts-v42.json"),
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Could not locate shared/fixtures/import-conflicts-v42.json from ${File(".").absolutePath}")
        return JSONObject(file.readText(Charsets.UTF_8))
    }

    private fun parseComparable(o: JSONObject): ImportComparableMedia {
        fun strList(key: String): List<String> {
            val arr = o.getJSONArray(key)
            return (0 until arr.length()).map { arr.getString(it) }
        }
        return ImportComparableMedia(
            title = o.getString("title"),
            mediaType = o.getString("mediaType"),
            year = if (o.isNull("year")) null else o.getInt("year"),
            status = o.getString("status"),
            rating = if (o.isNull("rating")) null else o.getDouble("rating"),
            review = if (o.isNull("review")) null else o.getString("review"),
            isFavorite = o.getBoolean("isFavorite"),
            posterUrl = if (o.isNull("posterUrl")) null else o.getString("posterUrl"),
            overview = if (o.isNull("overview")) null else o.getString("overview"),
            genres = strList("genres"),
            tags = strList("tags"),
            totalEpisodes = if (o.isNull("totalEpisodes")) null else o.getInt("totalEpisodes"),
            watchedEpisodes = o.getInt("watchedEpisodes"),
            totalChapters = if (o.isNull("totalChapters")) null else o.getInt("totalChapters"),
            readChapters = o.getInt("readChapters"),
            hoursPlayed = o.getDouble("hoursPlayed"),
        )
    }

    @Test
    fun matchesSharedMergeAndOverwriteFixtures() {
        val cases = loadFixture().getJSONArray("mergeCases")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val name = c.getString("name")
            val existing = parseComparable(c.getJSONObject("existing"))
            val incoming = parseComparable(c.getJSONObject("incoming"))
            val action = c.getString("action")

            val diffs = ImportConflicts.computeDiffFields(existing, incoming)
            val expDiffArr = c.getJSONArray("expectedDiffFields")
            val expDiffs = (0 until expDiffArr.length()).map { expDiffArr.getString(it) }
            assertEquals(name, expDiffs, diffs)

            val resolved = ImportConflicts.resolveConflict(existing, incoming, action)
            assertNotNull(name, resolved)
            resolved!!
            assertEquals(name, c.getString("expectedStatus"), resolved.status)
            assertEquals(name, if (c.isNull("expectedRating")) null else c.getDouble("expectedRating"), resolved.rating)
            assertEquals(name, c.getBoolean("expectedIsFavorite"), resolved.isFavorite)

            val expGenresArr = c.getJSONArray("expectedGenres")
            val expGenres = (0 until expGenresArr.length()).map { expGenresArr.getString(it) }
            assertEquals(name, expGenres, resolved.genres)

            val expTagsArr = c.getJSONArray("expectedTags")
            val expTags = (0 until expTagsArr.length()).map { expTagsArr.getString(it) }
            assertEquals(name, expTags, resolved.tags)

            if (c.has("expectedWatchedEpisodes")) {
                assertEquals(name, c.getInt("expectedWatchedEpisodes"), resolved.watchedEpisodes)
            }
            if (c.has("expectedTotalEpisodes")) {
                assertEquals(name, c.getInt("expectedTotalEpisodes"), resolved.totalEpisodes)
            }
            if (c.has("expectedReadChapters")) {
                assertEquals(name, c.getInt("expectedReadChapters"), resolved.readChapters)
            }
            if (c.has("expectedHoursPlayed")) {
                assertEquals(name, c.getDouble("expectedHoursPlayed"), resolved.hoursPlayed, 0.001)
            }
        }
    }

    @Test
    fun handlesSkipAndOverrides() {
        val c = loadFixture().getJSONArray("mergeCases").getJSONObject(0)
        val existing = parseComparable(c.getJSONObject("existing"))
        val incoming = parseComparable(c.getJSONObject("incoming"))
        assertNull(ImportConflicts.resolveConflict(existing, incoming, "skip"))
        assertEquals("overwrite", ImportConflicts.pickConflictAction("r1", mapOf("r1" to "overwrite"), "skip"))
        assertEquals("merge", ImportConflicts.pickConflictAction("r2", mapOf("r2" to "add"), "merge"))
        assertEquals("Ep 87/87", ImportConflicts.formatProgressLabel(incoming))
    }
}
