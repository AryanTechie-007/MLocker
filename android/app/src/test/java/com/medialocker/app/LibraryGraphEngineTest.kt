package com.medialocker.app

import com.medialocker.app.core.domain.GraphCollectionNodeInput
import com.medialocker.app.core.domain.GraphMediaNodeInput
import com.medialocker.app.core.domain.LibraryGraphEngine
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class LibraryGraphEngineTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun matchesSharedLibraryGraphFixture() {
        val fixtureFile = listOf(
            File("../../shared/fixtures/library-graph-v510.json"),
            File("../shared/fixtures/library-graph-v510.json"),
            File("shared/fixtures/library-graph-v510.json"),
        ).firstOrNull { it.exists() }
            ?: error("Missing shared/fixtures/library-graph-v510.json")

        val root = json.parseToJsonElement(fixtureFile.readText()).jsonObject
        val items = root["items"]!!.jsonArray.map { el ->
            val o = el.jsonObject
            GraphMediaNodeInput(
                id = o["id"]!!.jsonPrimitive.content,
                title = o["title"]!!.jsonPrimitive.content,
                mediaType = o["mediaType"]!!.jsonPrimitive.content,
                status = o["status"]!!.jsonPrimitive.content,
                rating = o["rating"]?.jsonPrimitive?.doubleOrNull,
                repeatCount = o["repeatCount"]?.jsonPrimitive?.int ?: 0,
                genres = o["genres"]!!.jsonArray.map { it.jsonPrimitive.content },
                tags = o["tags"]!!.jsonArray.map { it.jsonPrimitive.content },
            )
        }
        val collections = root["collections"]!!.jsonArray.map { el ->
            val o = el.jsonObject
            GraphCollectionNodeInput(
                id = o["id"]!!.jsonPrimitive.content,
                name = o["name"]!!.jsonPrimitive.content,
                itemIds = o["itemIds"]!!.jsonArray.map { it.jsonPrimitive.content },
            )
        }
        val expected = root["expected"]!!.jsonObject

        val graph = LibraryGraphEngine.build(items, collections)
        assertEquals(expected["mediaCount"]!!.jsonPrimitive.int, graph.stats.mediaCount)
        assertEquals(expected["genreCount"]!!.jsonPrimitive.int, graph.stats.genreCount)
        assertEquals(expected["tagCount"]!!.jsonPrimitive.int, graph.stats.tagCount)
        assertEquals(expected["collectionCount"]!!.jsonPrimitive.int, graph.stats.collectionCount)
        assertEquals(expected["nodeCount"]!!.jsonPrimitive.int, graph.stats.nodeCount)
        assertEquals(expected["edgeCount"]!!.jsonPrimitive.int, graph.stats.edgeCount)

        val layout = LibraryGraphEngine.radialLayout(graph.nodes)
        assertEquals(graph.nodes.size, layout.size)
        assertTrue(layout.values.all { it.x in 0f..1f && it.y in 0f..1f })

        val airy = LibraryGraphEngine.constellationLayout(graph.nodes, graph.edges, spacingMultiplier = 1.0f)
        val vast = LibraryGraphEngine.constellationLayout(graph.nodes, graph.edges, spacingMultiplier = 1.4f)
        assertEquals(graph.nodes.size, airy.positions.size)
        assertTrue(vast.width > airy.width)
        assertTrue(airy.positions.values.all { it.x in 0f..airy.width && it.y in 0f..airy.height })
        val airyPts = airy.positions.values.toList()
        var minDist = Float.POSITIVE_INFINITY
        for (i in airyPts.indices) {
            for (j in i + 1 until airyPts.size) {
                val dx = airyPts[i].x - airyPts[j].x
                val dy = airyPts[i].y - airyPts[j].y
                val d = kotlin.math.sqrt(dx * dx + dy * dy)
                if (d < minDist) minDist = d
            }
        }
        assertTrue("Expected spacious non-overlapping nodes, got minDist=$minDist", minDist > 55f)
    }
}
