package com.medialocker.app

import com.medialocker.app.core.domain.PortableCollectionFile
import com.medialocker.app.core.domain.PortableCollectionItem
import com.medialocker.app.core.domain.PortableStatsFile
import com.medialocker.app.core.domain.PortableStatsTitle
import com.medialocker.app.core.domain.ShareableExport
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ShareableExportTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/shareable-v55.json"),
        File("../shared/fixtures/shareable-v55.json"),
        File("shared/fixtures/shareable-v55.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    private fun parseStats(obj: kotlinx.serialization.json.JsonObject): PortableStatsFile =
        PortableStatsFile(
            displayName = obj["displayName"]!!.jsonPrimitive.content,
            totalTitles = obj["totalTitles"]!!.jsonPrimitive.int,
            completedCount = obj["completedCount"]!!.jsonPrimitive.int,
            averageRating = obj["averageRating"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double,
            activeHours = obj["activeHours"]!!.jsonPrimitive.double,
            topGenres = obj["topGenres"]!!.jsonArray.map { it.jsonPrimitive.content },
            titles = obj["titles"]!!.jsonArray.map { e ->
                val t = e.jsonObject
                PortableStatsTitle(
                    title = t["title"]!!.jsonPrimitive.content,
                    mediaType = t["mediaType"]!!.jsonPrimitive.content,
                    status = t["status"]!!.jsonPrimitive.content,
                    rating = t["rating"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double,
                )
            },
        )

    @Test
    fun matchesSharedShareableFixture() {
        val root = loadFixture()
        val mine = parseStats(root["mine"]!!.jsonObject)
        val friend = parseStats(root["friend"]!!.jsonObject)
        val expected = root["expected"]!!.jsonObject

        val cmp = ShareableExport.compareStats(mine, friend)
        assertEquals(expected["overlapPercent"]!!.jsonPrimitive.int, cmp.overlapPercent)
        assertEquals(expected["sharedCount"]!!.jsonPrimitive.int, cmp.sharedCount)
        assertEquals(expected["sharedBacklogPicks"]!!.jsonArray.map { it.jsonPrimitive.content }, cmp.sharedBacklogPicks)
        assertEquals(expected["topSplitTitle"]!!.jsonPrimitive.content, cmp.ratingSplits.first().title)
        assertEquals(expected["topSplitDiff"]!!.jsonPrimitive.double, cmp.ratingSplits.first().diff, 0.001)

        val encoded = ShareableExport.encodeCollection(
            PortableCollectionFile(
                name = "Top Sci-Fi",
                items = listOf(PortableCollectionItem(0, "Dune", "movie", 2021, 9.5, "completed")),
            )
        )
        assertTrue(encoded.contains("mlocker-collection"))
    }
}
