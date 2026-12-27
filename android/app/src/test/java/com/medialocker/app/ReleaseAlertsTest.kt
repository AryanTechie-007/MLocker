package com.medialocker.app

import com.medialocker.app.core.domain.QuietHoursConfig
import com.medialocker.app.core.domain.ReleaseAlertInput
import com.medialocker.app.core.domain.ReleaseAlerts
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class ReleaseAlertsTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/release-alerts-v48.json"),
        File("../shared/fixtures/release-alerts-v48.json"),
        File("shared/fixtures/release-alerts-v48.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    @Test
    fun matchesSharedReleaseAlertsFixture() {
        val root = loadFixture()
        val nowMs = root["nowMs"]!!.jsonPrimitive.long

        for (elem in root["quietHoursCases"]!!.jsonArray) {
            val obj = elem.jsonObject
            val cfgObj = obj["config"]!!.jsonObject
            val cfg = QuietHoursConfig(
                enabled = cfgObj["enabled"]!!.jsonPrimitive.boolean,
                startHour = cfgObj["startHour"]!!.jsonPrimitive.int,
                endHour = cfgObj["endHour"]!!.jsonPrimitive.int,
            )
            val hour = obj["hour"]!!.jsonPrimitive.int
            val expected = obj["expected"]!!.jsonPrimitive.boolean
            assertEquals(obj["name"]!!.jsonPrimitive.content, expected, ReleaseAlerts.isWithinQuietHours(hour, cfg))
        }

        for (elem in root["urgencyCases"]!!.jsonArray) {
            val obj = elem.jsonObject
            val scheduledAtMs = obj["scheduledAtMs"]!!.jsonPrimitive.long
            assertEquals(obj["expectedDaysAway"]!!.jsonPrimitive.int, ReleaseAlerts.daysUntilRelease(scheduledAtMs, nowMs))
            assertEquals(obj["expectedBucket"]!!.jsonPrimitive.content, ReleaseAlerts.urgencyBucket(scheduledAtMs, nowMs))
        }

        for (elem in root["snoozePresets"]!!.jsonArray) {
            val obj = elem.jsonObject
            val preset = obj["preset"]!!.jsonPrimitive.content
            assertEquals(obj["expectedMs"]!!.jsonPrimitive.long, ReleaseAlerts.computeSnoozeUntil(nowMs, preset))
        }

        val items = root["sampleItems"]!!.jsonArray.map { e ->
            val o = e.jsonObject
            ReleaseAlertInput(
                id = o["id"]!!.jsonPrimitive.content,
                title = o["title"]!!.jsonPrimitive.content,
                scheduledAtMs = o["scheduledAtMs"]!!.jsonPrimitive.long,
            )
        }
        val dismissed = root["dismissedIds"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet()
        val snoozes = root["snoozeMap"]!!.jsonObject.mapValues { it.value.jsonPrimitive.long }
        val expectedActive = root["expectedActiveIds"]!!.jsonArray.map { it.jsonPrimitive.content }
        val expectedDueDay = root["expectedDueIdsNoQuiet"]!!.jsonArray.map { it.jsonPrimitive.content }
        val expectedDueQuiet = root["expectedDueIdsInQuiet"]!!.jsonArray.map { it.jsonPrimitive.content }

        val qh = QuietHoursConfig(enabled = true, startHour = 22, endHour = 7)
        val daytime = ReleaseAlerts.findDueReleases(items, nowMs, dismissed, snoozes, qh, 12)
        assertEquals(false, daytime.suppressedByQuietHours)
        assertEquals(expectedActive, daytime.upcomingSorted.map { it.id })
        assertEquals(expectedDueDay, daytime.due.map { it.id })

        val night = ReleaseAlerts.findDueReleases(items, nowMs, dismissed, snoozes, qh, 23)
        assertEquals(true, night.suppressedByQuietHours)
        assertEquals(expectedActive, night.upcomingSorted.map { it.id })
        assertEquals(expectedDueQuiet, night.due.map { it.id })
    }
}
