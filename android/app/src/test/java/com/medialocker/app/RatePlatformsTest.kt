package com.medialocker.app

import com.medialocker.app.core.domain.PlatformRefInput
import com.medialocker.app.core.domain.RatePlatforms
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class RatePlatformsTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/rate-platforms-v56.json"),
        File("../shared/fixtures/rate-platforms-v56.json"),
        File("shared/fixtures/rate-platforms-v56.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    @Test
    fun matchesSharedRatePlatformsFixture() {
        val root = loadFixture()
        for (elem in root["directCases"]!!.jsonArray) {
            val c = elem.jsonObject
            val refs = c["providerRefs"]!!.jsonArray.map { r ->
                val o = r.jsonObject
                PlatformRefInput(
                    provider = o["provider"]!!.jsonPrimitive.content,
                    externalId = o["externalId"]!!.jsonPrimitive.content,
                    url = o["url"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content,
                )
            }
            val links = RatePlatforms.buildLinks(
                mediaType = c["mediaType"]!!.jsonPrimitive.content,
                title = c["title"]!!.jsonPrimitive.content,
                providerRefs = refs,
            )
            val actualMap = links.associate { it.platform to it.url }
            val expectedMap = c["expectedUrls"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
            assertEquals(c["name"]!!.jsonPrimitive.content, expectedMap, actualMap)
        }

        val movieLinks = RatePlatforms.buildLinks(
            mediaType = "movie",
            title = "Inception",
            providerRefs = listOf(PlatformRefInput("imdb", "tt1375666", null)),
        )
        assertTrue(movieLinks.first { it.platform == "imdb" }.isDirect)
        assertFalse(movieLinks.first { it.platform == "letterboxd" }.isDirect)
    }
}
