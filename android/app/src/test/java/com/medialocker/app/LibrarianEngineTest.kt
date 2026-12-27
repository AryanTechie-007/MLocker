package com.medialocker.app

import com.medialocker.app.core.domain.LibrarianEngine
import com.medialocker.app.core.domain.LibrarianItem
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

class LibrarianEngineTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/librarian-v50.json"),
        File("../shared/fixtures/librarian-v50.json"),
        File("shared/fixtures/librarian-v50.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    @Test
    fun matchesSharedLibrarianFixture() {
        val root = loadFixture()
        val items = root["items"]!!.jsonArray.map { e ->
            val o = e.jsonObject
            LibrarianItem(
                id = o["id"]!!.jsonPrimitive.content,
                title = o["title"]!!.jsonPrimitive.content,
                mediaType = o["mediaType"]!!.jsonPrimitive.content,
                status = o["status"]!!.jsonPrimitive.content,
                rating = o["rating"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double,
                isFavorite = o["isFavorite"]!!.jsonPrimitive.boolean,
                genres = o["genres"]!!.jsonArray.map { it.jsonPrimitive.content },
                tags = o["tags"]!!.jsonArray.map { it.jsonPrimitive.content },
                watchedEpisodes = o["watchedEpisodes"]!!.jsonPrimitive.int,
                totalEpisodes = o["totalEpisodes"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int,
                readChapters = o["readChapters"]!!.jsonPrimitive.int,
                totalChapters = o["totalChapters"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.int,
                hoursPlayed = o["hoursPlayed"]!!.jsonPrimitive.double,
                repeatCount = o["repeatCount"]!!.jsonPrimitive.int,
                unitCount = o["unitCount"]!!.jsonPrimitive.int,
                eventCount = o["eventCount"]!!.jsonPrimitive.int,
                lastNote = o["lastNote"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content,
            )
        }

        for (elem in root["cases"]!!.jsonArray) {
            val c = elem.jsonObject
            val answer = LibrarianEngine.answerQuery(c["query"]!!.jsonPrimitive.content, items)
            assertEquals(c["name"]!!.jsonPrimitive.content, c["expectedIntent"]!!.jsonPrimitive.content, answer.intent)
            assertEquals(
                c["name"]!!.jsonPrimitive.content,
                c["expectedMatchIds"]!!.jsonArray.map { it.jsonPrimitive.content },
                answer.matches.map { it.id },
            )
        }
    }
}
