package com.medialocker.app

import com.medialocker.app.core.domain.SyncV2
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class SyncV2Test {
    private val json = Json { ignoreUnknownKeys = true }

    private fun loadFixture() = listOf(
        File("../../shared/fixtures/sync-v2-v49.json"),
        File("../shared/fixtures/sync-v2-v49.json"),
        File("shared/fixtures/sync-v2-v49.json"),
    ).first { it.exists() }.let { json.parseToJsonElement(it.readText()).jsonObject }

    @Test
    fun matchesSharedSyncV2Fixture() {
        val root = loadFixture()

        for (elem in root["providerRefCases"]!!.jsonArray) {
            val obj = elem.jsonObject
            val local = obj["local"]?.takeIf { it !is JsonNull }?.jsonObject?.get("updatedAtMs")?.jsonPrimitive?.long
            val incoming = obj["incoming"]!!.jsonObject["updatedAtMs"]!!.jsonPrimitive.long
            assertEquals(obj["name"]!!.jsonPrimitive.content, obj["expectedIncomingWins"]!!.jsonPrimitive.boolean, SyncV2.incomingProviderRefWins(local, incoming))
        }

        for (elem in root["unitCases"]!!.jsonArray) {
            val obj = elem.jsonObject
            val localObj = obj["local"]!!.jsonObject
            val inObj = obj["incoming"]!!.jsonObject
            val actual = SyncV2.incomingUnitWins(
                localExists = true,
                localUpdatedAtMs = localObj["updatedAtMs"]!!.jsonPrimitive.long,
                localDeletedAtMs = localObj["deletedAtMs"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.long,
                incomingUpdatedAtMs = inObj["updatedAtMs"]!!.jsonPrimitive.long,
                incomingDeletedAtMs = inObj["deletedAtMs"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.long,
            )
            assertEquals(obj["name"]!!.jsonPrimitive.content, obj["expectedIncomingWins"]!!.jsonPrimitive.boolean, actual)
        }

        for (elem in root["eventCases"]!!.jsonArray) {
            val obj = elem.jsonObject
            val actual = SyncV2.incomingEventWins(
                localExists = obj["localExists"]!!.jsonPrimitive.boolean,
                localDeletedAtMs = obj["localDeletedAtMs"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.long,
                localOriginDeviceId = obj["localOrigin"]!!.jsonPrimitive.content,
                incomingDeletedAtMs = obj["incomingDeletedAtMs"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.long,
                incomingOriginDeviceId = obj["incomingOrigin"]!!.jsonPrimitive.content,
            )
            assertEquals(obj["name"]!!.jsonPrimitive.content, obj["expectedIncomingWins"]!!.jsonPrimitive.boolean, actual)
        }
    }
}
