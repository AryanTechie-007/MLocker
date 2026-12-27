package com.medialocker.app.core.domain

import java.net.URI
import java.net.URLEncoder

data class PlatformRefInput(
    val provider: String,
    val externalId: String,
    val url: String? = null,
)

data class RatePlatformLink(
    val platform: String,
    val label: String,
    val url: String,
    val isDirect: Boolean,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/rate-platforms.ts`.
 * Verified against `shared/fixtures/rate-platforms-v56.json`.
 */
object RatePlatforms {
    private val DIGITS_RE = Regex("^\\d+$")
    private val IMDB_RE = Regex("^tt\\d+$", RegexOption.IGNORE_CASE)
    private val OL_WORK_RE = Regex("^OL\\d+W$", RegexOption.IGNORE_CASE)

    private fun safeHttpUrl(raw: String?): String? {
        val clean = raw?.trim().orEmpty()
        if (clean.isEmpty()) return null
        return runCatching {
            val uri = URI(clean)
            if (uri.scheme.equals("https", ignoreCase = true) || uri.scheme.equals("http", ignoreCase = true)) {
                clean
            } else null
        }.getOrNull()
    }

    private fun enc(value: String): String =
        URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    private fun findRef(refs: List<PlatformRefInput>, aliases: Set<String>): PlatformRefInput? =
        refs.firstOrNull { it.provider.trim().lowercase() in aliases }

    private fun resolve(
        ref: PlatformRefInput?,
        directFromId: (String) -> String?,
        searchUrl: String,
    ): Pair<String, Boolean> {
        safeHttpUrl(ref?.url)?.let { return it to true }
        val extId = ref?.externalId?.trim().orEmpty()
        if (extId.isNotEmpty()) {
            directFromId(extId)?.let { return it to true }
        }
        return searchUrl to false
    }

    fun buildLinks(
        mediaType: String,
        title: String,
        providerRefs: List<PlatformRefInput> = emptyList(),
        primarySource: String? = null,
        primaryExternalId: String? = null,
    ): List<RatePlatformLink> {
        val cleanTitle = title.trim()
        if (cleanTitle.isEmpty()) return emptyList()
        val q = enc(cleanTitle)
        val normType = mediaType.lowercase().let { if (it == "book") "novel" else it }

        val refs = buildList {
            addAll(providerRefs)
            if (!primarySource.isNullOrBlank() && !primaryExternalId.isNullOrBlank()) {
                add(PlatformRefInput(primarySource, primaryExternalId, null))
            }
        }

        fun add(
            out: MutableList<RatePlatformLink>,
            platform: String,
            label: String,
            aliases: Set<String>,
            directFromId: (String) -> String?,
            searchUrl: String,
        ) {
            val (url, direct) = resolve(findRef(refs, aliases), directFromId, searchUrl)
            out.add(RatePlatformLink(platform, label, url, direct))
        }

        val out = mutableListOf<RatePlatformLink>()
        when (normType) {
            "movie" -> {
                add(out, "imdb", "IMDb", setOf("imdb"), { if (IMDB_RE.matches(it)) "https://www.imdb.com/title/${it.lowercase()}/" else null }, "https://www.imdb.com/find/?q=$q")
                add(out, "letterboxd", "Letterboxd", setOf("letterboxd"), { null }, "https://letterboxd.com/search/$q/")
                add(out, "trakt", "Trakt", setOf("trakt"), { null }, "https://trakt.tv/search/movies?query=$q")
                add(out, "tmdb", "TMDB", setOf("tmdb", "themoviedb"), { if (DIGITS_RE.matches(it)) "https://www.themoviedb.org/movie/$it" else null }, "https://www.themoviedb.org/search/movie?query=$q")
            }
            "tv" -> {
                add(out, "imdb", "IMDb", setOf("imdb"), { if (IMDB_RE.matches(it)) "https://www.imdb.com/title/${it.lowercase()}/" else null }, "https://www.imdb.com/find/?q=$q")
                add(out, "trakt", "Trakt", setOf("trakt"), { null }, "https://trakt.tv/search/shows?query=$q")
                add(out, "tmdb", "TMDB", setOf("tmdb", "themoviedb"), { if (DIGITS_RE.matches(it)) "https://www.themoviedb.org/tv/$it" else null }, "https://www.themoviedb.org/search/tv?query=$q")
                add(out, "tvmaze", "TVMaze", setOf("tvmaze"), { if (DIGITS_RE.matches(it)) "https://www.tvmaze.com/shows/$it" else null }, "https://www.tvmaze.com/search?q=$q")
            }
            "anime" -> {
                add(out, "anilist", "AniList", setOf("anilist"), { if (DIGITS_RE.matches(it)) "https://anilist.co/anime/$it" else null }, "https://anilist.co/search/anime?search=$q")
                add(out, "mal", "MyAnimeList", setOf("mal", "myanimelist"), { if (DIGITS_RE.matches(it)) "https://myanimelist.net/anime/$it" else null }, "https://myanimelist.net/anime.php?q=$q")
                add(out, "kitsu", "Kitsu", setOf("kitsu"), { if (DIGITS_RE.matches(it)) "https://kitsu.app/anime/$it" else null }, "https://kitsu.app/anime?text=$q")
                add(out, "imdb", "IMDb", setOf("imdb"), { if (IMDB_RE.matches(it)) "https://www.imdb.com/title/${it.lowercase()}/" else null }, "https://www.imdb.com/find/?q=$q")
            }
            "manga" -> {
                add(out, "anilist", "AniList", setOf("anilist"), { if (DIGITS_RE.matches(it)) "https://anilist.co/manga/$it" else null }, "https://anilist.co/search/manga?search=$q")
                add(out, "mal", "MyAnimeList", setOf("mal", "myanimelist"), { if (DIGITS_RE.matches(it)) "https://myanimelist.net/manga/$it" else null }, "https://myanimelist.net/manga.php?q=$q")
                add(out, "kitsu", "Kitsu", setOf("kitsu"), { if (DIGITS_RE.matches(it)) "https://kitsu.app/manga/$it" else null }, "https://kitsu.app/manga?text=$q")
            }
            "novel" -> {
                add(out, "goodreads", "Goodreads", setOf("goodreads"), { null }, "https://www.goodreads.com/search?q=$q")
                add(out, "storygraph", "StoryGraph", setOf("storygraph", "thestorygraph"), { null }, "https://app.thestorygraph.com/browse?search_term=$q")
                add(
                    out,
                    "openlibrary",
                    "Open Library",
                    setOf("openlibrary"),
                    { raw ->
                        val clean = raw.replace(Regex("^/works/", RegexOption.IGNORE_CASE), "")
                        if (OL_WORK_RE.matches(clean)) "https://openlibrary.org/works/${clean.uppercase()}" else null
                    },
                    "https://openlibrary.org/search?q=$q",
                )
            }
            "game" -> {
                add(out, "steam", "Steam", setOf("steam"), { if (DIGITS_RE.matches(it)) "https://store.steampowered.com/app/$it" else null }, "https://store.steampowered.com/search/?term=$q")
                add(out, "backloggd", "Backloggd", setOf("backloggd"), { null }, "https://backloggd.com/search/games/$q/")
                add(out, "igdb", "IGDB", setOf("igdb"), { null }, "https://www.igdb.com/search?type=138&q=$q")
            }
        }
        return out
    }
}
