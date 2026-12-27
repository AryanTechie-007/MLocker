package com.medialocker.app

import com.medialocker.app.core.domain.DuplicateCandidate
import com.medialocker.app.core.domain.DuplicateMatcher
import com.medialocker.app.core.domain.DuplicateProviderRefKey
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class DuplicateMatcherTest {
    private fun loadFixture(): JSONObject {
        val candidates = listOf(
            File("../../shared/fixtures/duplicates-v46.json"),
            File("../shared/fixtures/duplicates-v46.json"),
            File("shared/fixtures/duplicates-v46.json"),
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Could not locate shared/fixtures/duplicates-v46.json from ${File(".").absolutePath}")
        return JSONObject(file.readText(Charsets.UTF_8))
    }

    @Test
    fun matchesSharedProviderRefAndTitleFixture() {
        val root = loadFixture()
        val arr = root.getJSONArray("items")
        val items = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            val refsArr = o.getJSONArray("providerRefs")
            val refs = (0 until refsArr.length()).map { r ->
                val ro = refsArr.getJSONObject(r)
                DuplicateProviderRefKey(ro.getString("provider"), ro.getString("externalId"))
            }
            DuplicateCandidate(
                id = o.getString("id"),
                mediaType = o.getString("mediaType"),
                title = o.getString("title"),
                year = if (o.isNull("year")) null else o.getInt("year"),
                status = o.getString("status"),
                rating = if (o.isNull("rating")) null else o.getDouble("rating"),
                externalSource = if (o.isNull("externalSource")) null else o.getString("externalSource"),
                externalId = if (o.isNull("externalId")) null else o.getString("externalId"),
                providerRefs = refs,
            )
        }

        val groups = DuplicateMatcher.findDuplicateGroups(items)
        assertEquals(root.getInt("expectedGroupCount"), groups.size)

        val refGroup = groups.firstOrNull { it.matchReason == root.getString("expectedProviderReason") }
        assertNotNull(refGroup)
        val expRefIds = root.getJSONArray("expectedProviderGroupIds").let { a -> (0 until a.length()).map { a.getString(it) }.sorted() }
        assertEquals(expRefIds, refGroup!!.items.map { it.id }.sorted())
        assertTrue(refGroup.sharedProviderKeys.contains("anilist:16498"))

        val titleGroup = groups.firstOrNull { it.matchReason == root.getString("expectedTitleReason") }
        assertNotNull(titleGroup)
        val expTitleIds = root.getJSONArray("expectedTitleGroupIds").let { a -> (0 until a.length()).map { a.getString(it) }.sorted() }
        assertEquals(expTitleIds, titleGroup!!.items.map { it.id }.sorted())
    }
}
