package com.medialocker.app

import com.medialocker.app.core.domain.AnnualRecap
import com.medialocker.app.core.domain.RatingDriftPair
import com.medialocker.app.core.domain.RecapMediaItem
import com.medialocker.app.core.domain.RecapSessionItem
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class AnnualRecapTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/annual-recap-v52.json"),
        File("../shared/fixtures/annual-recap-v52.json"),
        File("shared/fixtures/annual-recap-v52.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    @Test
    fun matchesSharedAnnualRecapFixture() {
        val root = loadFixture()
        val year = root["year"]!!.jsonPrimitive.int
        val media = root["media"]!!.jsonArray.map { e ->
            val o = e.jsonObject
            RecapMediaItem(
                id = o["id"]!!.jsonPrimitive.content,
                title = o["title"]!!.jsonPrimitive.content,
                mediaType = o["mediaType"]!!.jsonPrimitive.content,
                status = o["status"]!!.jsonPrimitive.content,
                rating = o["rating"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double,
                genres = o["genres"]!!.jsonArray.map { it.jsonPrimitive.content },
                repeatCount = o["repeatCount"]!!.jsonPrimitive.int,
                updatedYear = o["updatedYear"]!!.jsonPrimitive.int,
                updatedMonth = o["updatedMonth"]!!.jsonPrimitive.int,
            )
        }
        val sessions = root["sessions"]!!.jsonArray.map { e ->
            val o = e.jsonObject
            RecapSessionItem(
                year = o["year"]!!.jsonPrimitive.int,
                month = o["month"]!!.jsonPrimitive.int,
                activeSeconds = o["activeSeconds"]!!.jsonPrimitive.int,
            )
        }
        val counts = root["unitEventCounts"]!!.jsonObject
        val drifts = root["ratingDrifts"]!!.jsonArray.map { e ->
            val o = e.jsonObject
            RatingDriftPair(o["firstRating"]!!.jsonPrimitive.double, o["latestRating"]!!.jsonPrimitive.double)
        }
        val expected = root["expected"]!!.jsonObject

        val recap = AnnualRecap.compute(
            year = year,
            media = media,
            sessions = sessions,
            unitCompletions = counts["completedUnits"]!!.jsonPrimitive.int,
            rewatchEvents = counts["rewatchEvents"]!!.jsonPrimitive.int,
            ratingDrifts = drifts,
        )

        assertEquals(expected["totalCompleted"]!!.jsonPrimitive.int, recap.totalCompleted)
        assertEquals(expected["totalActiveHours"]!!.jsonPrimitive.double, recap.totalActiveHours, 0.001)
        assertEquals(expected["completionVelocityPerMonth"]!!.jsonPrimitive.double, recap.completionVelocityPerMonth, 0.001)
        assertEquals(expected["peakMonth"]!!.jsonPrimitive.int, recap.peakMonth)
        assertEquals(expected["rewatchCount"]!!.jsonPrimitive.int, recap.rewatchCount)
        assertEquals(expected["unitCompletions"]!!.jsonPrimitive.int, recap.unitCompletions)
        assertEquals(expected["ratingDriftAvg"]!!.jsonPrimitive.double, recap.ratingDriftAvg!!, 0.001)
        assertEquals(expected["topGenre"]!!.jsonPrimitive.content, recap.topGenres.firstOrNull()?.genre)
    }
}
