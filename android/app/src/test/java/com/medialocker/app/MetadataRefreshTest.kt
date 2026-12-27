package com.medialocker.app

import com.medialocker.app.core.domain.MetadataRefresh
import com.medialocker.app.core.domain.RefreshableMetadataSnapshot
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class MetadataRefreshTest {
    private fun loadFixture(): JSONObject {
        val candidates = listOf(
            File("../../shared/fixtures/metadata-refresh-v47.json"),
            File("../shared/fixtures/metadata-refresh-v47.json"),
            File("shared/fixtures/metadata-refresh-v47.json"),
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Could not locate shared/fixtures/metadata-refresh-v47.json from ${File(".").absolutePath}")
        return JSONObject(file.readText(Charsets.UTF_8))
    }

    private fun parseSnap(o: JSONObject): RefreshableMetadataSnapshot {
        val gArr = o.getJSONArray("genres")
        val genres = (0 until gArr.length()).map { gArr.getString(it) }
        return RefreshableMetadataSnapshot(
            posterUrl = if (o.isNull("posterUrl")) null else o.getString("posterUrl"),
            year = if (o.isNull("year")) null else o.getInt("year"),
            genres = genres,
            overview = if (o.isNull("overview")) null else o.getString("overview"),
        )
    }

    @Test
    fun matchesSharedRefreshFixtures() {
        val root = loadFixture()
        val existing = parseSnap(root.getJSONObject("existing"))
        val incoming = parseSnap(root.getJSONObject("incoming"))

        for (key in listOf("missingOnlyAllFields", "overwriteSelectedPosterGenres")) {
            val c = root.getJSONObject(key)
            val fields = c.getJSONArray("fields").let { a -> (0 until a.length()).map { a.getString(it) } }
            val expFields = c.getJSONArray("expectedUpdatedFields").let { a -> (0 until a.length()).map { a.getString(it) } }
            val expGenres = c.getJSONArray("expectedGenres").let { a -> (0 until a.length()).map { a.getString(it) } }

            val res = MetadataRefresh.computePatch(existing, incoming, c.getString("mode"), fields)
            assertEquals(key, expFields, res.updatedFields)
            assertEquals(key, if (c.isNull("expectedPosterUrl")) null else c.getString("expectedPosterUrl"), res.patch.posterUrl)
            assertEquals(key, if (c.isNull("expectedYear")) null else c.getInt("expectedYear"), res.patch.year)
            assertEquals(key, expGenres, res.patch.genres)
            assertEquals(key, if (c.isNull("expectedOverview")) null else c.getString("expectedOverview"), res.patch.overview)
        }
    }
}
