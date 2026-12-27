package com.medialocker.app

import com.medialocker.app.core.domain.NlSearchParser
import com.medialocker.app.core.domain.NlSearchableItem
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class NlSearchParserTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/nl-search-v51.json"),
        File("../shared/fixtures/nl-search-v51.json"),
        File("shared/fixtures/nl-search-v51.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    @Test
    fun matchesSharedNlSearchFixture() {
        val root = loadFixture()

        for (elem in root["parseCases"]!!.jsonArray) {
            val c = elem.jsonObject
            val parsed = NlSearchParser.parse(c["query"]!!.jsonPrimitive.content)
            val name = c["name"]!!.jsonPrimitive.content
            assertEquals(name, c["expectedMediaType"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content, parsed.mediaType)
            assertEquals(name, c["expectedStatus"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content, parsed.status)
            assertEquals(name, c["expectedGenres"]!!.jsonArray.map { it.jsonPrimitive.content }, parsed.genres)
            assertEquals(name, c["expectedMinRating"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double, parsed.minRating)
            assertEquals(name, c["expectedMaxHours"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double, parsed.maxHours)
            assertEquals(name, c["expectedMinHours"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double, parsed.minHours)
            assertEquals(name, c["expectedFavoriteOnly"]!!.jsonPrimitive.boolean, parsed.favoriteOnly)
            assertEquals(name, c["expectedRewatchedOnly"]!!.jsonPrimitive.boolean, parsed.rewatchedOnly)
        }

        val items = root["items"]!!.jsonArray.map { e ->
            val o = e.jsonObject
            NlSearchableItem(
                id = o["id"]!!.jsonPrimitive.content,
                title = o["title"]!!.jsonPrimitive.content,
                mediaType = o["mediaType"]!!.jsonPrimitive.content,
                status = o["status"]!!.jsonPrimitive.content,
                rating = o["rating"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double,
                isFavorite = o["isFavorite"]!!.jsonPrimitive.boolean,
                genres = o["genres"]!!.jsonArray.map { it.jsonPrimitive.content },
                tags = o["tags"]!!.jsonArray.map { it.jsonPrimitive.content },
                hoursPlayed = o["hoursPlayed"]!!.jsonPrimitive.double,
                repeatCount = o["repeatCount"]!!.jsonPrimitive.int,
                totalEpisodes = o["totalEpisodes"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int,
                totalChapters = o["totalChapters"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int,
            )
        }

        for (elem in root["matchCases"]!!.jsonArray) {
            val mc = elem.jsonObject
            val query = mc["query"]!!.jsonPrimitive.content
            val parsed = NlSearchParser.parse(query)
            val ids = items.filter { NlSearchParser.matches(it, parsed) }.map { it.id }
            assertEquals(query, mc["expectedIds"]!!.jsonArray.map { it.jsonPrimitive.content }, ids)
        }
    }
}
