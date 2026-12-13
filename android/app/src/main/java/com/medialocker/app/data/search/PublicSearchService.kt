package com.medialocker.app.data.search

import com.medialocker.app.core.domain.DomainValidators
import com.medialocker.app.core.domain.MediaType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

data class MediaSearchResult(
    val externalId: String,
    val externalSource: String,
    val mediaType: MediaType,
    val title: String,
    val posterUrl: String?,
    val year: Int?,
    val genres: List<String>,
    val overview: String,
    val externalRating: Double? = null,
    val totalEpisodes: Int? = null,
    val totalChapters: Int? = null,
    val popularity: Double = 0.0,
)

/**
 * Direct key-free metadata search across all 6 MLocker categories
 * (Wikipedia, iTunes/Apple Books, TVMaze, Kitsu, Steam, Open Library).
 */
class PublicSearchService {
    private val client = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    suspend fun search(query: String, category: MediaType?): List<MediaSearchResult> {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return emptyList()

        val raw = coroutineScope {
            when (category) {
                MediaType.MOVIE -> listOf(
                    async { safe { searchWikipedia(trimmed, MediaType.MOVIE) } },
                    async { safe { searchItunesMovies(trimmed) } },
                ).awaitAll().flatten()
                MediaType.TV -> listOf(
                    async { safe { searchTvMaze(trimmed) } },
                    async { safe { searchWikipedia(trimmed, MediaType.TV) } },
                ).awaitAll().flatten()
                MediaType.ANIME -> searchKitsu(trimmed, isManga = false)
                MediaType.MANGA -> searchKitsu(trimmed, isManga = true)
                MediaType.GAME -> listOf(
                    async { safe { searchSteamGames(trimmed) } },
                    async { safe { searchWikipedia(trimmed, MediaType.GAME) } },
                ).awaitAll().flatten()
                MediaType.NOVEL -> listOf(
                    async { safe { searchOpenLibrary(trimmed) } },
                    async { safe { searchAppleBooks(trimmed) } },
                    async { safe { searchWikipedia(trimmed, MediaType.NOVEL) } },
                ).awaitAll().flatten()
                null -> listOf(
                    async { safe { searchWikipedia(trimmed, MediaType.MOVIE) } },
                    async { safe { searchItunesMovies(trimmed) } },
                    async { safe { searchTvMaze(trimmed) } },
                    async { safe { searchKitsu(trimmed, isManga = false) } },
                    async { safe { searchKitsu(trimmed, isManga = true) } },
                    async { safe { searchSteamGames(trimmed) } },
                    async { safe { searchOpenLibrary(trimmed) } },
                    async { safe { searchAppleBooks(trimmed) } },
                ).awaitAll().flatten()
            }
        }

        return sortAndDeduplicate(raw, trimmed)
    }

    private suspend fun safe(block: suspend () -> List<MediaSearchResult>): List<MediaSearchResult> =
        runCatching { block() }.getOrDefault(emptyList())

    private suspend fun fetchJson(url: String, headers: Map<String, String> = emptyMap()): JsonElement? =
        withContext(Dispatchers.IO) {
            val builder = Request.Builder().url(url).get()
                .header("User-Agent", "MediaLockerAndroid/1.0")
            headers.forEach { (k, v) -> builder.header(k, v) }
            client.newCall(builder.build()).execute().use { res ->
                if (!res.isSuccessful) return@withContext null
                val raw = res.body?.string() ?: return@withContext null
                json.parseToJsonElement(raw)
            }
        }

    private fun enc(value: String): String = URLEncoder.encode(value, StandardCharsets.UTF_8.name())

    private suspend fun searchKitsu(query: String, isManga: Boolean): List<MediaSearchResult> {
        val kind = if (isManga) "manga" else "anime"
        val url = "https://kitsu.io/api/edge/$kind?filter[text]=${enc(query)}&page[limit]=12"
        val root = fetchJson(url, mapOf("Accept" to "application/vnd.api+json"))?.jsonObject ?: return emptyList()
        val data = root["data"]?.jsonArray ?: return emptyList()

        return data.mapNotNull { el ->
            val obj = el.jsonObject
            val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val attr = obj["attributes"]?.jsonObject ?: return@mapNotNull null
            val titles = attr["titles"]?.jsonObject
            val title = attr["canonicalTitle"]?.jsonPrimitive?.contentOrNull
                ?: titles?.get("en")?.jsonPrimitive?.contentOrNull
                ?: titles?.get("en_jp")?.jsonPrimitive?.contentOrNull
                ?: return@mapNotNull null
            val poster = attr["posterImage"]?.jsonObject?.let {
                it["large"]?.jsonPrimitive?.contentOrNull ?: it["medium"]?.jsonPrimitive?.contentOrNull
            }?.takeIf { DomainValidators.isValidSourceUrl(it) }
            val year = attr["startDate"]?.jsonPrimitive?.contentOrNull?.take(4)?.toIntOrNull()
            val avg = attr["averageRating"]?.jsonPrimitive?.contentOrNull?.toDoubleOrNull()
            val rating = avg?.let { ((it / 10.0) * 10.0).roundToInt() / 10.0 }
            MediaSearchResult(
                externalId = id,
                externalSource = "kitsu",
                mediaType = if (isManga) MediaType.MANGA else MediaType.ANIME,
                title = title,
                posterUrl = poster,
                year = year,
                genres = listOf(if (isManga) "Manga" else "Anime"),
                overview = attr["synopsis"]?.jsonPrimitive?.contentOrNull
                    ?: attr["description"]?.jsonPrimitive?.contentOrNull
                    ?: "",
                externalRating = rating,
                totalEpisodes = if (!isManga) attr["episodeCount"]?.jsonPrimitive?.intOrNull else null,
                totalChapters = if (isManga) attr["chapterCount"]?.jsonPrimitive?.intOrNull else null,
            )
        }
    }

    private suspend fun searchTvMaze(query: String): List<MediaSearchResult> {
        val arr = fetchJson("https://api.tvmaze.com/search/shows?q=${enc(query)}")?.jsonArray ?: return emptyList()
        return arr.take(12).mapNotNull { item ->
            val show = item.jsonObject["show"]?.jsonObject ?: return@mapNotNull null
            val id = show["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val title = show["name"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val poster = show["image"]?.jsonObject?.let {
                it["original"]?.jsonPrimitive?.contentOrNull ?: it["medium"]?.jsonPrimitive?.contentOrNull
            }?.takeIf { DomainValidators.isValidSourceUrl(it) }
            val year = show["premiered"]?.jsonPrimitive?.contentOrNull?.take(4)?.toIntOrNull()
            val genres = show["genres"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
            val summary = (show["summary"]?.jsonPrimitive?.contentOrNull ?: "")
                .replace(Regex("<[^>]*>"), "").trim()
            val rating = show["rating"]?.jsonObject?.get("average")?.jsonPrimitive?.doubleOrNull
            MediaSearchResult(
                externalId = id,
                externalSource = "tvmaze",
                mediaType = MediaType.TV,
                title = title,
                posterUrl = poster,
                year = year,
                genres = genres,
                overview = summary,
                externalRating = rating,
            )
        }
    }

    private suspend fun searchItunesMovies(query: String): List<MediaSearchResult> {
        val root = fetchJson("https://itunes.apple.com/search?term=${enc(query)}&country=us&limit=20")?.jsonObject
            ?: return emptyList()
        val items = root["results"]?.jsonArray ?: return emptyList()
        return items.mapNotNull { el ->
            val obj = el.jsonObject
            if (obj["kind"]?.jsonPrimitive?.contentOrNull != "feature-movie") return@mapNotNull null
            val id = (obj["trackId"] ?: obj["collectionId"])?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val rawTitle = (obj["trackName"] ?: obj["collectionName"])?.jsonPrimitive?.contentOrNull
                ?: return@mapNotNull null
            val title = rawTitle.replace(Regex("\\s*\\((19|20)\\d{2}\\)\\s*$"), "").trim()
            val poster = obj["artworkUrl100"]?.jsonPrimitive?.contentOrNull
                ?.replace("100x100bb", "600x600bb")
                ?.takeIf { DomainValidators.isValidSourceUrl(it) }
            val year = obj["releaseDate"]?.jsonPrimitive?.contentOrNull?.take(4)?.toIntOrNull()
            val genre = obj["primaryGenreName"]?.jsonPrimitive?.contentOrNull ?: "Movie"
            MediaSearchResult(
                externalId = id,
                externalSource = "itunes",
                mediaType = MediaType.MOVIE,
                title = title,
                posterUrl = poster,
                year = year,
                genres = listOf(genre),
                overview = obj["longDescription"]?.jsonPrimitive?.contentOrNull
                    ?: obj["shortDescription"]?.jsonPrimitive?.contentOrNull
                    ?: "",
            )
        }
    }

    private suspend fun searchAppleBooks(query: String): List<MediaSearchResult> {
        val root = fetchJson("https://itunes.apple.com/search?term=${enc(query)}&media=ebook&country=us&limit=15")?.jsonObject
            ?: return emptyList()
        val items = root["results"]?.jsonArray ?: return emptyList()
        return items.mapNotNull { el ->
            val obj = el.jsonObject
            val id = obj["trackId"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val title = obj["trackName"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val poster = obj["artworkUrl100"]?.jsonPrimitive?.contentOrNull
                ?.replace("100x100bb", "600x900bb")
                ?.takeIf { DomainValidators.isValidSourceUrl(it) }
            val year = obj["releaseDate"]?.jsonPrimitive?.contentOrNull?.take(4)?.toIntOrNull()
            val author = obj["artistName"]?.jsonPrimitive?.contentOrNull
            val desc = (obj["description"]?.jsonPrimitive?.contentOrNull ?: "")
                .replace(Regex("<[^>]+>"), "").trim().take(1200)
            val rating = obj["averageUserRating"]?.jsonPrimitive?.doubleOrNull
                ?.let { (it * 2.0 * 10.0).roundToInt() / 10.0 }
            MediaSearchResult(
                externalId = id,
                externalSource = "itunes",
                mediaType = MediaType.NOVEL,
                title = title,
                posterUrl = poster,
                year = year,
                genres = listOf("Books"),
                overview = listOfNotNull(author?.let { "By $it" }, desc.ifEmpty { null }).joinToString("\n\n"),
                externalRating = rating,
            )
        }
    }

    private suspend fun searchOpenLibrary(query: String): List<MediaSearchResult> {
        val root = fetchJson("https://openlibrary.org/search.json?q=${enc(query)}&limit=12")?.jsonObject
            ?: return emptyList()
        val docs = root["docs"]?.jsonArray ?: return emptyList()
        return docs.mapNotNull { el ->
            val doc = el.jsonObject
            val key = doc["key"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val title = doc["title"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val coverId = doc["cover_i"]?.jsonPrimitive?.intOrNull
            val poster = coverId?.let { "https://covers.openlibrary.org/b/id/$it-L.jpg" }
            val authors = doc["author_name"]?.jsonArray?.take(2)?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
            val rating = doc["ratings_average"]?.jsonPrimitive?.doubleOrNull
                ?.let { (it * 2.0 * 10.0).roundToInt() / 10.0 }
            MediaSearchResult(
                externalId = key.removePrefix("/works/"),
                externalSource = "openlibrary",
                mediaType = MediaType.NOVEL,
                title = title,
                posterUrl = poster,
                year = doc["first_publish_year"]?.jsonPrimitive?.intOrNull,
                genres = doc["subject"]?.jsonArray?.take(3)?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
                overview = if (authors.isNotEmpty()) "By ${authors.joinToString(", ")}" else "",
                externalRating = rating,
            )
        }
    }

    private suspend fun searchSteamGames(query: String): List<MediaSearchResult> {
        val root = fetchJson("https://store.steampowered.com/api/storesearch/?term=${enc(query)}&l=english&cc=US")?.jsonObject
            ?: return emptyList()
        val items = root["items"]?.jsonArray ?: return emptyList()
        return items.take(8).mapNotNull { el ->
            val obj = el.jsonObject
            val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val name = obj["name"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val meta = obj["metascore"]?.jsonPrimitive?.contentOrNull?.toDoubleOrNull()
            MediaSearchResult(
                externalId = id,
                externalSource = "steam",
                mediaType = MediaType.GAME,
                title = name,
                posterUrl = "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/$id/library_600x900.jpg",
                year = null,
                genres = listOf("Video Game"),
                overview = "Available on Steam.",
                externalRating = meta?.let { ((it / 10.0) * 10.0).roundToInt() / 10.0 },
            )
        }
    }

    private suspend fun searchWikipedia(query: String, type: MediaType): List<MediaSearchResult> {
        val infobox = when (type) {
            MediaType.MOVIE -> "Infobox film"
            MediaType.TV -> "Infobox television"
            MediaType.GAME -> "Infobox video game"
            MediaType.NOVEL -> "Infobox book"
            else -> return emptyList()
        }
        val gsr = enc("$query hastemplate:\"$infobox\"")
        val url = "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrsearch=$gsr&gsrlimit=10&gsrnamespace=0&prop=pageimages|description|extracts&piprop=thumbnail&pithumbsize=600&pilicense=any&exintro=1&explaintext=1&exsentences=3&exlimit=max&origin=*"
        val root = fetchJson(url)?.jsonObject ?: return emptyList()
        val pages = root["query"]?.jsonObject?.get("pages")?.jsonArray ?: return emptyList()

        val yearRegex = Regex("\\b(1[89]\\d{2}|20\\d{2})\\b")
        return pages
            .map { it.jsonObject }
            .sortedBy { it["index"]?.jsonPrimitive?.intOrNull ?: 0 }
            .mapIndexedNotNull { idx, page ->
                val pageId = page["pageid"]?.jsonPrimitive?.contentOrNull ?: return@mapIndexedNotNull null
                val rawTitle = page["title"]?.jsonPrimitive?.contentOrNull ?: return@mapIndexedNotNull null
                val cleanTitle = rawTitle.replace(Regex("\\s*\\([^)]*\\)\\s*$"), "").trim().ifEmpty { rawTitle }
                val desc = page["description"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val extract = page["extract"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val thumb = page["thumbnail"]?.jsonObject?.get("source")?.jsonPrimitive?.contentOrNull
                    ?.takeIf { DomainValidators.isValidSourceUrl(it) && it.contains("wikimedia.org") }
                val year = listOf(desc, rawTitle, extract.take(200))
                    .firstNotNullOfOrNull { yearRegex.find(it)?.groupValues?.get(1)?.toIntOrNull() }
                MediaSearchResult(
                    externalId = pageId,
                    externalSource = "wikipedia",
                    mediaType = type,
                    title = cleanTitle,
                    posterUrl = thumb,
                    year = year,
                    genres = listOf(type.label),
                    overview = extract.ifEmpty { desc }.trim(),
                    popularity = max(0.0, 1.0 - idx / 10.0),
                )
            }
    }

    private fun normalizeStr(s: String): String =
        s.lowercase().replace(Regex("[^a-z0-9\\s]"), " ").replace(Regex("\\s+"), " ").trim()

    private fun titleScore(title: String, query: String): Int {
        val t = normalizeStr(title)
        val q = normalizeStr(query)
        if (t.isEmpty() || q.isEmpty()) return 0
        if (t == q) return 1000
        if (t.startsWith(q)) return 750
        if (t.contains(q)) return 500
        val qTokens = q.split(" ").filter { it.length > 1 }
        val tTokens = t.split(" ").filter { it.length > 1 }
        if (qTokens.isEmpty()) return 0
        val matched = qTokens.count { qt -> tTokens.any { tt -> tt.contains(qt) || qt.contains(tt) } }
        return if (matched == qTokens.size) 400 else if (matched > 0) (matched * 200) / qTokens.size else 0
    }

    private fun sortAndDeduplicate(results: List<MediaSearchResult>, query: String): List<MediaSearchResult> {
        val scored = results.map { item ->
            var score = titleScore(item.title, query)
            if (item.posterUrl != null) score += 25
            if (item.externalRating != null) score += 15
            score += (min(1.0, max(0.0, item.popularity)) * 40).roundToInt()
            item to score
        }.sortedByDescending { it.second }

        val seen = HashSet<String>()
        val deduped = mutableListOf<MediaSearchResult>()
        for ((item, _) in scored) {
            val key = "${item.mediaType.wire}|${normalizeStr(item.title)}|${item.year ?: ""}"
            if (seen.add(key)) {
                deduped.add(item)
            }
        }
        return deduped.take(40)
    }
}
