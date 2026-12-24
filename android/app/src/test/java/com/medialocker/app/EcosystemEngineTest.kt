package com.medialocker.app

import com.medialocker.app.core.domain.DiscoveryMode
import com.medialocker.app.core.domain.EcosystemEngine
import com.medialocker.app.data.db.UserMediaEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EcosystemEngineTest {
    private fun media(
        id: String,
        title: String,
        type: String = "movie",
        status: String = "completed",
        genres: String = "[]",
        overview: String? = null,
        rating: Double? = 8.5,
    ) = UserMediaEntity(
        id = id,
        mediaType = type,
        title = title,
        status = status,
        genres = genres,
        overview = overview,
        rating = rating,
        createdAtMs = 1_700_000_000_000L,
        updatedAtMs = 1_700_000_000_000L,
    )

    @Test
    fun tasteProfileUsesWeightedArchetypeAndTrueSharePercent() {
        val items = (1..10).map { media("a$it", "Action $it", genres = """["Action"]""") } +
            (1..6).map { media("d$it", "Drama $it", genres = """["Drama"]""") } +
            (1..5).map { media("v$it", "Adv $it", genres = """["Adventure"]""") }

        val profile = EcosystemEngine.buildTasteProfile(items)
        assertEquals("The Odyssey Seeker", profile.archetypeName)
        assertTrue(profile.genreDna.first().sharePercent < 100)
        assertEquals(100, profile.genreDna.first().barPercent)

        val exported = EcosystemEngine.exportPortableTaste("Nyt_Ryder", items, profile)
        val compat = EcosystemEngine.compareTasteJson(items, profile, exported)
        assertEquals(100, compat?.scorePercent)
    }

    @Test
    fun backlogSurvivalHorrorMatchesCorrectlyAndNeverReturnsSupergirl() {
        val items = listOf(
            media("sg", "Supergirl", "tv", "plan_to_consume", """["Drama","Action","Science-Fiction"]""", "DC superhero drama"),
            media("dmc", "Devil May Cry", "tv", "plan_to_consume", """["Action","Fantasy","Horror"]""", "Demon hunter"),
            media("tlou2", "The Last of Us Part II", "game", "plan_to_consume", """["Action","Adventure"]""", "Roguelike survival experience"),
            media("fs", "Fear Street", "movie", "plan_to_consume", """["Film"]""", "American slasher film"),
        )
        val ov = EcosystemEngine.buildBacklogOverview(items, 3600L, moodQuery = "Survival Horror", maxHours = 80.0)
        assertNotEquals("sg", ov.suggestedNext?.id)
        assertFalse(ov.smartQueue.any { it.id == "sg" })
        assertTrue(ov.smartQueue.any { it.id == "dmc" })
        assertTrue(ov.smartQueue.any { it.id == "tlou2" })
        assertTrue(ov.smartQueue.any { it.id == "fs" })
    }

    @Test
    fun discoveryCrossMediumAndAssistantWorkLocally() {
        val items = listOf(
            media("edg", "Cyberpunk: Edgerunners", "anime", "completed", """["Science Fiction"]""", rating = 10.0),
        )
        val cross = EcosystemEngine.runDiscovery(items, DiscoveryMode.CROSS_MEDIUM)
        assertTrue(cross.any { it.title == "Cyberpunk 2077" })

        val (reply, _) = EcosystemEngine.answerAssistant("Check duplicates", items)
        assertTrue(reply.contains("No duplicate"))
    }
}
