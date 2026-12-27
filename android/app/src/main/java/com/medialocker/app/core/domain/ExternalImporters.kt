package com.medialocker.app.core.domain

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.net.URLEncoder
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Pure Kotlin mirror of MLocker v4.3 Connected Importers (AniList, Trakt, Steam, StoryGraph).
 * Zero Android/Compose imports. Verified against shared/fixtures/connected-importers-v43.json.
 */
data class ExternalSourceLink(
    val name: String,
    val url: String,
    val sourceType: String,
)

data class ImportedExternalItem(
    val ref: String,
    val mediaType: String,
    val title: String,
    val externalSource: String,
    val posterUrl: String? = null,
    val year: Int? = null,
    val genres: List<String> = emptyList(),
    val overview: String? = null,
    val status: String = "plan_to_consume",
    val rating: Double? = null,
    val review: String? = null,
    val isFavorite: Boolean = false,
    val totalEpisodes: Int? = null,
    val watchedEpisodes: Int = 0,
    val totalChapters: Int? = null,
    val readChapters: Int = 0,
    val hoursPlayed: Double = 0.0,
    val tags: List<String> = emptyList(),
    val sources: List<ExternalSourceLink> = emptyList(),
) {
    fun toComparable(): ImportComparableMedia = ImportComparableMedia(
        title = title,
        mediaType = mediaType,
        year = year,
        status = status,
        rating = rating,
        review = review,
        isFavorite = isFavorite,
        posterUrl = posterUrl,
        overview = overview,
        genres = genres,
        tags = tags,
        totalEpisodes = totalEpisodes,
        watchedEpisodes = watchedEpisodes,
        totalChapters = totalChapters,
        readChapters = readChapters,
        hoursPlayed = hoursPlayed,
    )
}

data class ParsedExternalImport(
    val format: String,
    val label: String,
    val items: List<ImportedExternalItem>,
)

object ExternalImporters {
    private val json = Json { ignoreUnknownKeys = true }

    private fun JsonObject.str(key: String): String? =
        (this[key] as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() }

    private fun JsonObject.dbl(key: String): Double? =
        (this[key] as? JsonPrimitive)?.doubleOrNull

    private fun JsonObject.int(key: String): Int? =
        (this[key] as? JsonPrimitive)?.intOrNull

    private fun clamp10(v: Double?): Double? {
        if (v == null || v.isNaN() || v.isInfinite() || v <= 0.0) return null
        return min(10.0, (v * 10.0).roundToInt() / 10.0)
    }

    private fun mapStatus(raw: String?): String {
        val s = (raw ?: "").lowercase().trim()
        return when {
            Regex("complete|finish|read|watched|played").containsMatchIn(s) && !s.contains("currently") -> "completed"
            Regex("progress|current|watching|reading|playing").containsMatchIn(s) -> "in_progress"
            Regex("hold|pause|backlog").containsMatchIn(s) -> "on_hold"
            Regex("drop|dnf|abandon").containsMatchIn(s) -> "dropped"
            else -> "plan_to_consume"
        }
    }

    private fun stripHtml(raw: String): String =
        raw.replace(Regex("<[^>]+>"), " ").replace(Regex("\\s+"), " ").trim()

    private fun safeHttpUrl(raw: String?): String? {
        if (raw == null) return null
        val t = raw.trim()
        return if (t.startsWith("https://", ignoreCase = true) || t.startsWith("http://", ignoreCase = true)) {
            t.take(1000)
        } else null
    }

    fun parseCsv(text: String): List<List<String>> {
        val rows = mutableListOf<List<String>>()
        var row = mutableListOf<String>()
        val field = StringBuilder()
        var inQuotes = false
        val src = if (text.startsWith("\uFEFF")) text.substring(1) else text
        var i = 0
        while (i < src.length) {
            val ch = src[i]
            if (inQuotes) {
                if (ch == '"') {
                    if (i + 1 < src.length && src[i + 1] == '"') {
                        field.append('"'); i++
                    } else {
                        inQuotes = false
                    }
                } else {
                    field.append(ch)
                }
            } else {
                when (ch) {
                    '"' -> inQuotes = true
                    ',' -> { row.add(field.toString()); field.clear() }
                    '\n', '\r' -> {
                        if (ch == '\r' && i + 1 < src.length && src[i + 1] == '\n') i++
                        row.add(field.toString()); rows.add(row)
                        row = mutableListOf(); field.clear()
                    }
                    else -> field.append(ch)
                }
            }
            i++
        }
        if (field.isNotEmpty() || row.isNotEmpty()) {
            row.add(field.toString()); rows.add(row)
        }
        return rows
    }

    private fun csvRecords(text: String): List<Map<String, String>> {
        val rows = parseCsv(text).filter { r -> r.any { it.trim().isNotEmpty() } }
        if (rows.isEmpty()) return emptyList()
        val header = rows[0].map { it.trim() }
        return rows.drop(1).map { r ->
            header.mapIndexed { idx, h -> h to (r.getOrNull(idx) ?: "") }.toMap()
        }
    }

    fun detectFormat(text: String, fileName: String = ""): String? {
        val fn = fileName.lowercase()
        val head = text.take(4000)
        val trimmed = head.trimStart()
        if (fn.endsWith(".json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
            if (head.contains("\"MediaListCollection\"") || fn.contains("anilist")) return "anilist"
            if (fn.contains("trakt") || Regex("\"last_watched_at\"|\"listed_at\"|\"watched_movies\"|\"watched_shows\"").containsMatchIn(head)) return "trakt"
            if (fn.contains("steam") || head.contains("\"playtime_forever\"")) return "steam"
            return null
        }
        val firstLine = head.removePrefix("\uFEFF").lineSequence().firstOrNull() ?: ""
        if (firstLine.contains("Read Status") && firstLine.contains("Star Rating")) return "storygraph"
        if (fn.contains("steam") || firstLine.contains("playtime_hours", ignoreCase = true)) return "steam"
        return null
    }

    fun detectAndParse(text: String, fileName: String = ""): ParsedExternalImport {
        val fmt = detectFormat(text, fileName)
            ?: throw IllegalArgumentException("Unrecognised import file. Supported: MLocker .zip, AniList .json, Trakt .json, Steam .json/.csv, StoryGraph .csv.")
        return when (fmt) {
            "anilist" -> parseAniListJson(text)
            "trakt" -> parseTraktJson(text)
            "steam" -> parseSteam(text)
            "storygraph" -> parseStoryGraphCsv(text)
            else -> throw IllegalArgumentException("Unsupported format: $fmt")
        }
    }

    fun parseAniListJson(text: String): ParsedExternalImport {
        val root = json.parseToJsonElement(text).jsonObject
        val lists = (root["MediaListCollection"] as? JsonObject)?.get("lists") as? JsonArray
            ?: root["lists"] as? JsonArray
            ?: JsonArray(emptyList())
        val items = mutableListOf<ImportedExternalItem>()
        var idx = 0
        for (listEl in lists) {
            val entries = (listEl as? JsonObject)?.get("entries") as? JsonArray ?: continue
            for (entryEl in entries) {
                val entry = entryEl as? JsonObject ?: continue
                val media = entry["media"] as? JsonObject ?: continue
                val titleObj = media["title"] as? JsonObject ?: JsonObject(emptyMap())
                val title = titleObj.str("english") ?: titleObj.str("romaji") ?: titleObj.str("native") ?: continue
                val isManga = media.str("type")?.uppercase() == "MANGA"
                val rawScore = entry.dbl("score") ?: 0.0
                val normScore = if (rawScore > 10.0) rawScore / 10.0 else rawScore
                val anilistId = media.int("id")
                val repeat = entry.int("repeat") ?: 0
                val coverObj = media["coverImage"] as? JsonObject
                val poster = safeHttpUrl(coverObj?.str("large") ?: coverObj?.str("medium"))
                val desc = media.str("description")?.let { stripHtml(it).take(10000) }
                val genres = (media["genres"] as? JsonArray)
                    ?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf(String::isNotEmpty) }
                    ?.take(12) ?: emptyList()
                val sources = if (anilistId != null && anilistId > 0) {
                    listOf(
                        ExternalSourceLink(
                            name = "AniList",
                            url = "https://anilist.co/${if (isManga) "manga" else "anime"}/$anilistId",
                            sourceType = "web",
                        )
                    )
                } else emptyList()
                val tags = if (repeat > 0) listOf(if (isManga) "reread" else "rewatch") else emptyList()
                val progress = entry.int("progress") ?: 0
                idx++
                items.add(
                    ImportedExternalItem(
                        ref = "al-$idx",
                        mediaType = if (isManga) "manga" else "anime",
                        title = title.take(500),
                        externalSource = "anilist",
                        posterUrl = poster,
                        year = media.int("seasonYear"),
                        genres = genres,
                        overview = desc,
                        status = mapStatus(entry.str("status")),
                        rating = clamp10(normScore),
                        review = entry.str("notes")?.take(10000),
                        totalEpisodes = if (!isManga) media.int("episodes") else null,
                        watchedEpisodes = if (!isManga) progress else 0,
                        totalChapters = if (isManga) media.int("chapters") else null,
                        readChapters = if (isManga) progress else 0,
                        tags = tags,
                        sources = sources,
                    )
                )
            }
        }
        require(items.isNotEmpty()) { "No titles were found in this AniList export." }
        return ParsedExternalImport("anilist", "AniList export", items.take(20000))
    }

    fun parseTraktJson(text: String): ParsedExternalImport {
        val el = json.parseToJsonElement(text)
        val rows = mutableListOf<JsonObject>()
        if (el is JsonArray) {
            el.forEach { if (it is JsonObject) rows.add(it) }
        } else if (el is JsonObject) {
            for (bucketName in listOf("watched_movies", "watched_shows", "movies", "shows", "ratings", "watchlist", "history")) {
                val arr = el[bucketName] as? JsonArray ?: continue
                for (item in arr) {
                    val obj = item as? JsonObject ?: continue
                    if (bucketName == "watchlist" && !obj.containsKey("listed_at")) {
                        val map = obj.toMutableMap()
                        map["listed_at"] = JsonPrimitive("1970-01-01T00:00:00Z")
                        rows.add(JsonObject(map))
                    } else {
                        rows.add(obj)
                    }
                }
            }
        }

        val byKey = linkedMapOf<String, ImportedExternalItem>()
        var idx = 0
        for (row in rows) {
            val movie = row["movie"] as? JsonObject
            val show = row["show"] as? JsonObject
            val target = movie ?: show ?: continue
            val title = target.str("title") ?: continue
            val mediaType = if (movie != null) "movie" else "tv"
            val year = target.int("year")
            val key = "$mediaType|${title.lowercase()}|${year ?: ""}"
            val slug = (target["ids"] as? JsonObject)?.str("slug")
            val url = slug?.let {
                "https://trakt.tv/${if (movie != null) "movies" else "shows"}/${URLEncoder.encode(it, "UTF-8")}"
            }
            val rating = clamp10(row.dbl("rating"))
            val isWatchlistOnly = row.str("listed_at") != null &&
                row.str("last_watched_at") == null &&
                row.str("watched_at") == null &&
                rating == null

            val existing = byKey[key]
            if (existing != null) {
                byKey[key] = existing.copy(
                    rating = existing.rating ?: rating,
                    status = if (!isWatchlistOnly && existing.status == "plan_to_consume") "completed" else existing.status,
                    sources = if (existing.sources.isEmpty() && url != null) {
                        listOf(ExternalSourceLink("Trakt", url, "web"))
                    } else existing.sources,
                )
                continue
            }

            idx++
            byKey[key] = ImportedExternalItem(
                ref = "trakt-$idx",
                mediaType = mediaType,
                title = title.take(500),
                externalSource = "trakt",
                year = year,
                status = if (isWatchlistOnly) "plan_to_consume" else "completed",
                rating = rating,
                sources = if (url != null) listOf(ExternalSourceLink("Trakt", url, "web")) else emptyList(),
            )
        }
        require(byKey.isNotEmpty()) { "No titles were found in this Trakt export." }
        return ParsedExternalImport("trakt", "Trakt export", byKey.values.toList().take(20000))
    }

    fun parseSteam(text: String): ParsedExternalImport {
        val trimmed = text.trim()
        val items = mutableListOf<ImportedExternalItem>()
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            val root = json.parseToJsonElement(trimmed)
            val gamesArr = when {
                root is JsonArray -> root
                root is JsonObject && root["games"] is JsonArray -> root["games"]!!.jsonArray
                root is JsonObject && root["response"] is JsonObject ->
                    (root["response"] as JsonObject)["games"] as? JsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            gamesArr.forEachIndexed { i, el ->
                val g = el as? JsonObject ?: return@forEachIndexed
                val title = g.str("name") ?: g.str("title") ?: return@forEachIndexed
                val mins = g.dbl("playtime_forever") ?: g.dbl("minutes") ?: 0.0
                val hours = if (mins > 0.0) ((mins / 60.0) * 10.0).roundToInt() / 10.0 else 0.0
                val appId = g.int("appid") ?: g.int("app_id")
                val sources = if (appId != null && appId > 0) {
                    listOf(ExternalSourceLink("Steam", "https://store.steampowered.com/app/$appId", "web"))
                } else emptyList()
                items.add(
                    ImportedExternalItem(
                        ref = "steam-${i + 1}",
                        mediaType = "game",
                        title = title.take(500),
                        externalSource = "steam",
                        status = if (hours > 0.0) "in_progress" else "plan_to_consume",
                        hoursPlayed = hours,
                        sources = sources,
                    )
                )
            }
        } else {
            csvRecords(text).forEachIndexed { i, r ->
                val title = (r["Name"] ?: r["Game"] ?: r["name"] ?: "").trim()
                if (title.isEmpty()) return@forEachIndexed
                val hrs = (r["Hours"] ?: r["Hours Played"] ?: r["playtime_hours"] ?: r["Playtime"] ?: "0").toDoubleOrNull() ?: 0.0
                val appId = (r["AppID"] ?: r["appid"] ?: "").toIntOrNull()
                val sources = if (appId != null && appId > 0) {
                    listOf(ExternalSourceLink("Steam", "https://store.steampowered.com/app/$appId", "web"))
                } else emptyList()
                items.add(
                    ImportedExternalItem(
                        ref = "steam-${i + 1}",
                        mediaType = "game",
                        title = title.take(500),
                        externalSource = "steam",
                        status = if (hrs > 0.0) "in_progress" else "plan_to_consume",
                        hoursPlayed = hrs.coerceAtLeast(0.0),
                        sources = sources,
                    )
                )
            }
        }
        require(items.isNotEmpty()) { "No games were found in this Steam export." }
        return ParsedExternalImport("steam", "Steam library", items.take(20000))
    }

    fun parseStoryGraphCsv(text: String): ParsedExternalImport {
        val items = mutableListOf<ImportedExternalItem>()
        csvRecords(text).forEachIndexed { i, r ->
            val title = (r["Title"] ?: "").trim()
            if (title.isEmpty()) return@forEachIndexed
            val readCount = (r["Read Count"] ?: "0").toIntOrNull() ?: 0
            val tags = (r["Moods"] ?: "").split(",").map { it.trim() }.filter { it.isNotEmpty() }.take(9).toMutableList()
            if (readCount > 1 && tags.none { it.equals("reread", ignoreCase = true) }) tags.add("reread")
            val isbn = (r["ISBN/UID"] ?: "").trim()
            val sources = if (Regex("^[a-z0-9-]{8,40}$", RegexOption.IGNORE_CASE).matches(isbn)) {
                listOf(
                    ExternalSourceLink(
                        name = "StoryGraph",
                        url = "https://app.thestorygraph.com/books/${URLEncoder.encode(isbn, "UTF-8")}",
                        sourceType = "web",
                    )
                )
            } else emptyList()
            val ratingRaw = (r["Star Rating"] ?: "").toDoubleOrNull()?.let { it * 2.0 }
            items.add(
                ImportedExternalItem(
                    ref = "sg-${i + 1}",
                    mediaType = "novel",
                    title = title.take(500),
                    externalSource = "storygraph",
                    overview = r["Authors"]?.trim()?.takeIf(String::isNotEmpty)?.let { "By $it" },
                    status = mapStatus(r["Read Status"]),
                    rating = clamp10(ratingRaw),
                    review = r["Review"]?.trim()?.takeIf(String::isNotEmpty)?.take(10000),
                    tags = tags,
                    sources = sources,
                )
            )
        }
        require(items.isNotEmpty()) { "No books were found in this StoryGraph CSV." }
        return ParsedExternalImport("storygraph", "StoryGraph CSV", items.take(20000))
    }
}
