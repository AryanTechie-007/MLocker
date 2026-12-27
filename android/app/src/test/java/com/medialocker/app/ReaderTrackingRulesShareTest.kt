package com.medialocker.app

import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.ReaderTrackingRules
import org.junit.Assert.assertEquals
import org.junit.Test

class ReaderTrackingRulesShareTest {
    @Test
    fun guessesCleanTitlesAndMediaTypesFromSharedIntents() {
        assertEquals(
            "Frieren",
            ReaderTrackingRules.guessSharedTitle(
                "https://www.crunchyroll.com/watch/123",
                "Watch Frieren Episode 3 - Crunchyroll",
                "crunchyroll.com",
            )
        )
        assertEquals(
            "Berserk",
            ReaderTrackingRules.guessSharedTitle(
                "Berserk Chapter 120 - MangaDex https://mangadex.org/chapter/1",
                null,
                "mangadex.org",
            )
        )
        assertEquals(MediaType.ANIME, ReaderTrackingRules.guessSharedMediaType("https://www.crunchyroll.com/watch/1", "Frieren"))
        assertEquals(MediaType.MANGA, ReaderTrackingRules.guessSharedMediaType("https://mangadex.org/chapter/1", "Berserk"))
        assertEquals(MediaType.NOVEL, ReaderTrackingRules.guessSharedMediaType("https://www.royalroad.com/fiction/1", "Book"))
        assertEquals(MediaType.GAME, ReaderTrackingRules.guessSharedMediaType("https://store.steampowered.com/app/620", "Portal 2"))
        assertEquals(MediaType.TV, ReaderTrackingRules.guessSharedMediaType("https://example.com/watch", "Severance Season 2"))
        assertEquals(MediaType.MOVIE, ReaderTrackingRules.guessSharedMediaType("https://example.com/watch", "Arrival"))
    }
}
