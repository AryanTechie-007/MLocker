package com.medialocker.app

import com.medialocker.app.core.domain.FranchiseEngine
import com.medialocker.app.core.domain.SavedFranchiseEntry
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class FranchiseEngineTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/franchise-v53.json"),
        File("../shared/fixtures/franchise-v53.json"),
        File("shared/fixtures/franchise-v53.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    @Test
    fun matchesSharedFranchiseFixture() {
        val root = loadFixture()
        val entries = root["entries"]!!.jsonArray.map { e ->
            val o = e.jsonObject
            SavedFranchiseEntry(
                id = o["id"]!!.jsonPrimitive.content,
                title = o["title"]!!.jsonPrimitive.content,
                mediaType = o["mediaType"]!!.jsonPrimitive.content,
                relationType = o["relationType"]!!.jsonPrimitive.content,
                isCanon = o["isCanon"]!!.jsonPrimitive.boolean,
                chronologicalOrder = o["chronologicalOrder"]!!.jsonPrimitive.int,
                releaseOrder = o["releaseOrder"]!!.jsonPrimitive.int,
                recommendedOrder = o["recommendedOrder"]!!.jsonPrimitive.int,
                userMediaId = o["userMediaId"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content,
            )
        }
        val statuses = root["statuses"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
        val expectedOrders = root["expectedOrders"]!!.jsonObject

        for (mode in listOf("chronological", "release", "recommended")) {
            val expectedIds = expectedOrders[mode]!!.jsonArray.map { it.jsonPrimitive.content }
            assertEquals(mode, expectedIds, FranchiseEngine.sortEntries(entries, mode).map { it.id })
        }

        val expectedProg = root["expectedProgress"]!!.jsonObject
        val prog = FranchiseEngine.computeProgress(entries, statuses)
        assertEquals(expectedProg["totalEntries"]!!.jsonPrimitive.int, prog.totalEntries)
        assertEquals(expectedProg["canonEntries"]!!.jsonPrimitive.int, prog.canonEntries)
        assertEquals(expectedProg["linkedEntries"]!!.jsonPrimitive.int, prog.linkedEntries)
        assertEquals(expectedProg["completedEntries"]!!.jsonPrimitive.int, prog.completedEntries)
        assertEquals(expectedProg["completionPercent"]!!.jsonPrimitive.int, prog.completionPercent)
        assertEquals(expectedProg["nextUnfinishedTitle"]!!.jsonPrimitive.content, prog.nextUnfinishedTitle)
    }
}
