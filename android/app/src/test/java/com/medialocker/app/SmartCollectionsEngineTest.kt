package com.medialocker.app

import com.medialocker.app.core.domain.SavedSmartCollectionRule
import com.medialocker.app.core.domain.SmartCollectionsEngine
import com.medialocker.app.core.domain.SmartFilterableItem
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class SmartCollectionsEngineTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/smart-collections-v54.json"),
        File("../shared/fixtures/smart-collections-v54.json"),
        File("shared/fixtures/smart-collections-v54.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    @Test
    fun matchesSharedSmartCollectionsFixture() {
        val root = loadFixture()
        val nowMs = root["nowMs"]!!.jsonPrimitive.long
        val items = root["items"]!!.jsonArray.map { e ->
            val o = e.jsonObject
            SmartFilterableItem(
                id = o["id"]!!.jsonPrimitive.content,
                title = o["title"]!!.jsonPrimitive.content,
                mediaType = o["mediaType"]!!.jsonPrimitive.content,
                status = o["status"]!!.jsonPrimitive.content,
                year = o["year"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int,
                rating = o["rating"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double,
                isFavorite = o["isFavorite"]!!.jsonPrimitive.boolean,
                genres = o["genres"]!!.jsonArray.map { it.jsonPrimitive.content },
                tags = o["tags"]!!.jsonArray.map { it.jsonPrimitive.content },
                repeatCount = o["repeatCount"]!!.jsonPrimitive.int,
                hasProviderRef = o["hasProviderRef"]!!.jsonPrimitive.boolean,
                lastActivityAtMs = o["lastActivityAtMs"]!!.jsonPrimitive.long,
            )
        }

        for (elem in root["cases"]!!.jsonArray) {
            val c = elem.jsonObject
            val f = c["filter"]!!.jsonObject
            val rule = SavedSmartCollectionRule(
                id = "t",
                name = c["name"]!!.jsonPrimitive.content,
                logicMode = f["logicMode"]?.jsonPrimitive?.content ?: "all",
                mediaTypes = f["mediaTypes"]?.jsonArray?.map { it.jsonPrimitive.content } ?: emptyList(),
                statuses = f["statuses"]?.jsonArray?.map { it.jsonPrimitive.content } ?: emptyList(),
                genres = f["genres"]?.jsonArray?.map { it.jsonPrimitive.content } ?: emptyList(),
                minRating = f["minRating"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double,
                minRepeatCount = f["minRepeatCount"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int,
                hasProviderRef = f["hasProviderRef"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.boolean,
                inactiveDaysMin = f["inactiveDaysMin"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int,
                favoriteOnly = f["favoriteOnly"]?.jsonPrimitive?.boolean ?: false,
            )
            val expectedIds = c["expectedIds"]!!.jsonArray.map { it.jsonPrimitive.content }
            val actualIds = SmartCollectionsEngine.apply(items, rule, nowMs).map { it.id }
            assertEquals(rule.name, expectedIds, actualIds)
        }
    }
}
