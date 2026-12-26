package com.medialocker.app

import com.medialocker.app.core.domain.DomainValidators
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PrimaryLaunchSourceTest {
    private data class Candidate(
        val id: String,
        val url: String,
        val sourceType: String,
        val normalizedDomain: String,
    )

    private fun pick(list: List<Candidate>?, mediaType: String?): Candidate? =
        DomainValidators.pickPrimaryLaunchSource(
            sources = list,
            mediaType = mediaType,
            urlOf = { it.url },
            sourceTypeOf = { it.sourceType },
            domainOf = { it.normalizedDomain },
        )

    @Test
    fun returnsNullWhenMissingOrUnsafe() {
        assertNull(pick(null, "movie"))
        assertNull(pick(emptyList(), "tv"))
        assertNull(
            pick(
                listOf(
                    Candidate("js", "javascript:alert(1)", "stream", ""),
                    Candidate("file", "file:///etc/passwd", "web", ""),
                ),
                "movie",
            )
        )
    }

    @Test
    fun prefersStreamOverCatalogueForMoviesTvAndAnime() {
        val sources = listOf(
            Candidate("imdb", "https://www.imdb.com/title/tt123/", "web", "imdb.com"),
            Candidate("cr", "https://www.crunchyroll.com/series/abc", "stream", "crunchyroll.com"),
        )
        assertEquals("cr", pick(sources, "movie")?.id)
        assertEquals("cr", pick(sources, "tv")?.id)
        assertEquals("cr", pick(sources, "anime")?.id)
    }

    @Test
    fun prefersReaderForMangaAndBooksAndGameForGames() {
        val reading = listOf(
            Candidate("yt", "https://www.youtube.com/watch?v=1", "stream", "youtube.com"),
            Candidate("md", "https://mangadex.org/title/abc", "reader", "mangadex.org"),
        )
        assertEquals("md", pick(reading, "manga")?.id)
        assertEquals("md", pick(reading, "novel")?.id)
        assertEquals("md", pick(reading, "book")?.id)

        val gaming = listOf(
            Candidate("wiki", "https://en.wikipedia.org/wiki/Elden_Ring", "web", "wikipedia.org"),
            Candidate("store", "https://www.amazon.com/dp/B01", "store", "amazon.com"),
            Candidate("steam", "https://store.steampowered.com/app/1245620", "game", "store.steampowered.com"),
        )
        assertEquals("steam", pick(gaming, "game")?.id)
    }

    @Test
    fun favorsNonCatalogueWebOverCatalogueYetStillLaunchesLoneCatalogue() {
        val mixed = listOf(
            Candidate("mal", "https://myanimelist.net/anime/1", "web", "myanimelist.net"),
            Candidate("custom", "https://player.example/ep/1", "web", "player.example"),
        )
        assertEquals("custom", pick(mixed, "anime")?.id)

        val lone = listOf(Candidate("imdb", "https://www.imdb.com/title/tt9/", "web", "imdb.com"))
        assertEquals("imdb", pick(lone, "movie")?.id)
    }
}
