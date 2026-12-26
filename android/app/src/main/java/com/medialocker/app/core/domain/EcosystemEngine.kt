package com.medialocker.app.core.domain

import com.medialocker.app.data.db.ActivitySessionEntity
import com.medialocker.app.data.db.UserMediaEntity
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Pure Kotlin port of MLocker v1.5.0 local ecosystem features:
 * - Weighted Taste Profile & offline .mltaste.json compatibility
 * - Intelligent Discovery (11 modes + cross-medium bridges + local Assistant)
 * - Backlog Intelligence with mood/keyword phrase matching
 * - Universal Media Timeline
 * - Optional Achievements & Leveling
 *
 * Intentionally excludes Wrapped, Calendar, and Franchises per v1.5.0 product scope.
 */

private val GENERIC_GENRES = setOf(
    "anime", "manga", "video game", "games", "movie", "movies", "film",
    "tv", "television", "book", "books", "ebook", "ebooks", "novel",
    "fiction", "general", "fiction, general", "accessible book", "protected daisy", "in library",
)

private val GENRE_ALIASES = mapOf(
    "science-fiction" to "science fiction",
    "sci-fi" to "science fiction",
    "scifi" to "science fiction",
    "sci-fi & fantasy" to "science fiction",
    "sf" to "science fiction",
    "action & adventure" to "action",
    "action and adventure" to "action",
    "mystery & thriller" to "thriller",
    "suspense" to "thriller",
    "kids & family" to "family",
    "role-playing" to "rpg",
    "role playing" to "rpg",
)

private val STOP_WORDS = setOf(
    "a", "an", "the", "and", "or", "for", "with", "want", "something", "have", "tonight",
    "today", "now", "me", "my", "to", "of", "in", "on", "is", "are", "i", "that", "like",
    "movie", "movies", "film", "anime", "manga", "game", "games", "book", "books", "novel",
    "show", "shows", "tv", "series", "watch", "read", "play", "hour", "hours", "hr", "hrs",
    "minute", "minutes", "min", "mins", "one", "two", "three", "under", "short", "good",
)

private val MOOD_SYNONYMS = mapOf(
    "atmospheric" to listOf("atmosphere", "atmospheric", "moody", "ambient", "noir", "cyberpunk", "sci-fi", "science fiction", "mystery"),
    "psychological" to listOf("psychological", "mind", "thriller", "suspense", "dark"),
    "futuristic" to listOf("science fiction", "sci-fi", "cyberpunk", "space", "future", "dystopian"),
    "cozy" to listOf("slice of life", "comedy", "romance", "heartwarming", "relaxing", "cozy"),
    "epic" to listOf("fantasy", "adventure", "war", "saga", "rpg", "action"),
    "scary" to listOf("horror", "supernatural", "thriller", "dark", "slasher", "haunting"),
    "horror" to listOf("horror", "slasher", "supernatural", "haunting", "terror", "zombie", "infected", "thriller", "demon", "evil"),
    "survival" to listOf("survival", "zombie", "infected", "apocalypse", "post-apocalyptic", "outbreak", "roguelike", "thriller", "horror"),
    "survival horror" to listOf("survival", "horror", "zombie", "infected", "slasher", "haunting", "supernatural", "demon", "evil", "apocalypse"),
    "emotional" to listOf("drama", "romance", "melancholy", "tragedy"),
)

private data class ArchetypeScorer(val keywords: List<String>, val name: String, val description: String)

private val ARCHETYPE_SCORERS = listOf(
    ArchetypeScorer(
        listOf("sports", "racing", "motorsport", "football", "basketball", "soccer", "baseball", "boxing", "tennis", "hockey", "golf", "olympics", "wrestling", "athletics"),
        "The Competitor",
        "High-stakes matches, teamwork, and underdog breakthroughs sit at the heart of your library.",
    ),
    ArchetypeScorer(
        listOf("action", "adventure", "rpg", "shooter", "fighting", "martial arts", "hack and slash", "platformer", "roguelike"),
        "The Odyssey Seeker",
        "High-energy arcs, bold heroes, and unforgettable quests define your favourite corners of media.",
    ),
    ArchetypeScorer(
        listOf("science fiction", "sci-fi", "cyberpunk", "space", "mecha", "dystopian", "time travel", "post-apocalyptic"),
        "The Futurist",
        "Speculative worlds, cosmic scale, and thought-provoking futures shape what pulls you back in.",
    ),
    ArchetypeScorer(
        listOf("fantasy", "high fantasy", "epic fantasy", "isekai", "magic", "mythology", "sword and sorcery"),
        "The Realm Walker",
        "You gravitate toward richly built realms, legendary journeys, and imaginative escapism.",
    ),
    ArchetypeScorer(
        listOf("psychological", "thriller", "mystery", "crime", "noir", "detective", "espionage", "suspense"),
        "The Mind Detective",
        "You enjoy slow-burn suspense, unreliable perspectives, and narratives that keep you guessing.",
    ),
    ArchetypeScorer(
        listOf("romance", "drama", "melodrama", "coming of age", "josei", "shojo", "shoujo"),
        "The Heartfelt Collector",
        "You value character growth, memorable bonds, and stories that linger long after the credits roll.",
    ),
    ArchetypeScorer(
        listOf("slice of life", "iyashikei", "cozy", "family", "music", "food", "cooking", "simulation", "farming"),
        "The Quiet Observer",
        "Comforting atmospheres, genuine charm, and unhurried storytelling define your favourite picks.",
    ),
    ArchetypeScorer(
        listOf("history", "historical", "documentary", "biography", "memoir", "war", "politics", "true crime", "non-fiction", "nonfiction"),
        "The Chronicler",
        "You gravitate toward grounded stories, historical depth, and narratives rooted in reality.",
    ),
    ArchetypeScorer(
        listOf("horror", "supernatural", "survival", "dark fantasy", "slasher", "zombie", "gothic"),
        "The Night Stalker",
        "Eerie atmospheres, survival stakes, and dark thrills pull you straight back in.",
    ),
    ArchetypeScorer(
        listOf("comedy", "parody", "satire", "humor", "humour", "sitcom", "rom-com"),
        "The Laugh Track",
        "You love sharp banter, lighthearted escapes, and stories that know how to keep things fun.",
    ),
)

// ---------------------------------------------------------------------------
// Data Models
// ---------------------------------------------------------------------------

data class GenreDnaEntry(
    val key: String,
    val label: String,
    val sharePercent: Int,
    val barPercent: Int,
    val count: Int,
)

data class TasteProfileResult(
    val archetypeName: String,
    val archetypeDescription: String,
    val genreDna: List<GenreDnaEntry>,
    val ratingLabel: String,
    val ratingAverage: Double?,
    val favouriteMedium: String?,
    val totalTitles: Int,
)

@Serializable
data class PortableTasteTitle(
    val key: String,
    val title: String,
    val mediaType: String,
    val rating: Double? = null,
    val isFavorite: Boolean = false,
)

@Serializable
data class PortableTasteFile(
    val format: String = "mlocker-taste",
    val version: Int = 1,
    val displayName: String,
    val generatedAt: String,
    val archetype: String,
    val genreShares: Map<String, Int>,
    val topMedium: String? = null,
    val titles: List<PortableTasteTitle> = emptyList(),
)

data class TasteCompatibilityResult(
    val friendName: String,
    val scorePercent: Int,
    val label: String,
    val sharedFavourites: List<String>,
    val biggestDisagreements: List<String>,
)

enum class DiscoveryMode(val label: String) {
    SIMILAR_TO_FAVOURITES("Similar to Favourites"),
    CROSS_MEDIUM("Cross-Medium"),
    HIDDEN_GEMS("Hidden Gems"),
    SHORT_AND_WORTH_IT("Short & Worth It"),
    WEEKEND_MARATHON("Weekend Marathon"),
    CRITICALLY_ACCLAIMED("Critically Acclaimed"),
    FINISH_BACKLOG("Finish Backlog"),
    OUTSIDE_COMFORT_ZONE("Outside Comfort Zone"),
    RECENTLY_RELEASED("Recently Released"),
    FORGOTTEN_FAVOURITES("Forgotten Favourites"),
    RANDOM_PICK("Random Pick"),
}

data class DiscoveryResult(
    val mediaId: String? = null,
    val title: String,
    val mediaType: String,
    val estimatedHours: Double,
    val rating: Double? = null,
    val reason: String,
)

data class BacklogEntry(
    val id: String,
    val title: String,
    val mediaType: String,
    val status: String,
    val estimatedHours: Double,
    val ageDays: Long,
    val priorityScore: Double,
    val matchScore: Int,
    val reason: String,
)

data class BacklogOverview(
    val unstartedCount: Int,
    val onHoldCount: Int,
    val abandonedCount: Int,
    val estimatedTotalHours: Double,
    val monthlyPaceHours: Double,
    val estimatedMonthsToClear: Double?,
    val oldestTitle: String?,
    val oldestAgeDays: Long,
    val suggestedNext: BacklogEntry?,
    val smartQueue: List<BacklogEntry>,
    val abandonedRecovery: List<BacklogEntry>,
    val activeQuery: String?,
)

data class TimelineEvent(
    val id: String,
    val mediaId: String,
    val kind: String,
    val timestampMs: Long,
    val headline: String,
    val detail: String? = null,
)

data class AchievementItem(
    val id: String,
    val name: String,
    val description: String,
    val current: Int,
    val target: Int,
    val unlocked: Boolean,
)

data class GamificationSummary(
    val level: Int,
    val xp: Int,
    val unlockedCount: Int,
    val achievements: List<AchievementItem>,
)

// ---------------------------------------------------------------------------
// Engine Implementation
// ---------------------------------------------------------------------------

object EcosystemEngine {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private data class Bridge(val sourceTitle: String, val targets: List<Triple<String, String, String>>)

    private val BRIDGES = listOf(
        Bridge("Cyberpunk: Edgerunners", listOf(
            Triple("Cyberpunk 2077", "game", "Same Night City universe"),
            Triple("Blame!", "manga", "Megastructure cyberpunk atmosphere"),
            Triple("Neuromancer", "novel", "Foundational cyberpunk fiction"),
        )),
        Bridge("The Last of Us", listOf(
            Triple("The Last of Us Part I", "game", "Original narrative source"),
            Triple("The Last of Us Part II", "game", "Direct continuation"),
            Triple("The Road", "novel", "Shared bleak journey tone"),
        )),
        Bridge("Game of Thrones", listOf(
            Triple("A Game of Thrones", "novel", "Original book series"),
            Triple("Elden Ring", "game", "George R.R. Martin worldbuilding"),
            Triple("Berserk", "manga", "Dark political fantasy"),
        )),
        Bridge("Interstellar", listOf(
            Triple("The Martian", "novel", "Grounded hard sci-fi survival"),
            Triple("Outer Wilds", "game", "Cosmic mystery"),
            Triple("Planetes", "anime", "Humanistic orbital sci-fi"),
        )),
        Bridge("Death Note", listOf(
            Triple("Monster", "anime", "Cat-and-mouse psychological duel"),
            Triple("Psycho-Pass", "anime", "Justice & moral dilemmas"),
        )),
        Bridge("The Witcher", listOf(
            Triple("The Last Wish", "novel", "Original Witcher stories"),
            Triple("The Witcher 3: Wild Hunt", "game", "Iconic RPG continuation"),
        )),
    )

    fun parseList(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching {
            json.parseToJsonElement(raw).jsonArray.map { it.jsonPrimitive.content }
        }.getOrElse {
            raw.split(",").map { it.trim() }.filter { it.isNotEmpty() }
        }
    }

    private fun canonicalGenre(raw: String): String? {
        val k = raw.trim().lowercase().replace(Regex("\\s+"), " ")
        if (k.isEmpty() || k.length > 60 || k in GENERIC_GENRES) return null
        return GENRE_ALIASES[k] ?: k
    }

    private fun titleCase(key: String): String =
        if (key == "rpg") "RPG" else key.split(" ").joinToString(" ") { w ->
            w.replaceFirstChar { it.uppercaseChar() }
        }

    private fun itemWeight(item: UserMediaEntity): Double {
        var w = when (item.status) {
            "completed" -> 1.0
            "in_progress" -> 0.75
            "dropped" -> -1.5
            "plan_to_consume" -> 0.25
            else -> 0.0
        }
        if (item.isFavorite) w += 1.5
        val r = item.rating
        if (r != null && r > 0.0) w += (r - 6.0) / 2.0
        return max(0.1, w)
    }

    fun estimateHours(item: UserMediaEntity): Double {
        return when (item.mediaType) {
            "movie" -> 2.0
            "anime" -> {
                val rem = max(1, (item.totalEpisodes ?: 12) - (item.watchedEpisodes ?: 0))
                ((rem * 24.0 / 60.0) * 10.0).roundToInt() / 10.0
            }
            "tv" -> {
                val rem = max(1, (item.totalEpisodes ?: 16) - (item.watchedEpisodes ?: 0))
                ((rem * 45.0 / 60.0) * 10.0).roundToInt() / 10.0
            }
            "manga" -> {
                val rem = max(1, (item.totalChapters ?: 30) - (item.readChapters ?: 0))
                ((rem * 7.0 / 60.0) * 10.0).roundToInt() / 10.0
            }
            "novel" -> {
                val rem = max(1, (item.totalChapters ?: 20) - (item.readChapters ?: 0))
                ((rem * 25.0 / 60.0) * 10.0).roundToInt() / 10.0
            }
            "game" -> max(2.0, ((20.0 - min(18.0, item.hoursPlayed ?: 0.0)) * 10.0).roundToInt() / 10.0)
            else -> 2.0
        }
    }

    private data class ParsedMood(val rawTokens: List<String>, val keywords: Set<String>, val phrase: String, val mediaHint: String?)

    private fun parseMood(raw: String): ParsedMood {
        val lower = raw.lowercase().trim()
        val tokens = lower.replace(Regex("[^a-z0-9\\s-]"), " ")
            .split(Regex("\\s+"))
            .filter { it.length >= 3 && it !in STOP_WORDS && !it.all(Char::isDigit) }
        val kws = tokens.toMutableSet()
        for ((mood, syns) in MOOD_SYNONYMS) {
            if (lower.contains(mood)) kws.addAll(syns)
        }
        val hint = when {
            Regex("\\b(movie|film)\\b").containsMatchIn(lower) -> "movie"
            Regex("\\banime\\b").containsMatchIn(lower) -> "anime"
            Regex("\\bmanga\\b").containsMatchIn(lower) -> "manga"
            Regex("\\b(game|play)\\b").containsMatchIn(lower) -> "game"
            Regex("\\b(book|novel|read)\\b").containsMatchIn(lower) -> "novel"
            Regex("\\b(show|tv|series)\\b").containsMatchIn(lower) -> "tv"
            else -> null
        }
        return ParsedMood(tokens, kws, tokens.joinToString(" "), hint)
    }

    private fun scoreMoodMatch(item: UserMediaEntity, parsed: ParsedMood): Pair<Int, List<String>> {
        if (parsed.rawTokens.isEmpty() && parsed.keywords.isEmpty()) return 0 to emptyList()
        val titleL = item.title.lowercase()
        val genresL = parseList(item.genres).joinToString(" ").lowercase()
        val tagsL = parseList(item.tags).joinToString(" ").lowercase()
        val ovL = (item.overview ?: "").lowercase()
        val combined = "$titleL $genresL $tagsL $ovL"

        var score = 0
        val matched = LinkedHashSet<String>()
        if (parsed.phrase.length >= 4 && parsed.rawTokens.size >= 2 && combined.contains(parsed.phrase)) {
            score += 25
            matched.add(parsed.phrase)
        }
        for (tok in parsed.rawTokens) {
            when {
                genresL.contains(tok) -> { score += 12; matched.add(tok) }
                titleL.contains(tok) -> { score += 10; matched.add(tok) }
                tagsL.contains(tok) || ovL.contains(tok) -> { score += 6; matched.add(tok) }
            }
        }
        val rawSet = parsed.rawTokens.toSet()
        for (kw in parsed.keywords) {
            if (kw in rawSet) continue
            when {
                genresL.contains(kw) -> { score += 7; matched.add(kw) }
                titleL.contains(kw) -> { score += 5; matched.add(kw) }
                tagsL.contains(kw) || ovL.contains(kw) -> { score += 3; matched.add(kw) }
            }
        }
        return score to matched.toList()
    }

    fun buildTasteProfile(items: List<UserMediaEntity>): TasteProfileResult {
        val weights = mutableMapOf<String, Double>()
        val counts = mutableMapOf<String, Int>()
        val mediumWeight = mutableMapOf<String, Double>()
        val ratings = mutableListOf<Double>()
        var completed = 0

        for (item in items) {
            if (item.status == "completed") completed++
            item.rating?.takeIf { it > 0.0 }?.let { ratings.add(it) }
            val w = itemWeight(item)
            mediumWeight[item.mediaType] = (mediumWeight[item.mediaType] ?: 0.0) + w
            val seen = mutableSetOf<String>()
            for (rawG in parseList(item.genres)) {
                val k = canonicalGenre(rawG) ?: continue
                if (!seen.add(k)) continue
                weights[k] = (weights[k] ?: 0.0) + w
                counts[k] = (counts[k] ?: 0) + 1
            }
        }

        val maxW = max(1.0, weights.values.maxOrNull() ?: 1.0)
        val totalW = max(1.0, weights.values.sum())
        val dna = weights.entries
            .sortedWith(compareByDescending<Map.Entry<String, Double>> { it.value }.thenBy { it.key })
            .take(8)
            .map { (k, w) ->
                GenreDnaEntry(
                    key = k,
                    label = titleCase(k),
                    sharePercent = max(1, ((w / totalW) * 100.0).roundToInt()),
                    barPercent = min(100, ((w / maxW) * 100.0).roundToInt()),
                    count = counts[k] ?: 0,
                )
            }

        var bestName = "The Archivist"
        var bestDesc = "Keep adding, rating, and tracking titles to sharpen your personal profile."
        var bestScore = 0.0
        for (rule in ARCHETYPE_SCORERS) {
            var score = 0.0
            for ((key, w) in weights) {
                if (rule.keywords.any { key == it || key.contains(it) }) {
                    val idx = dna.indexOfFirst { it.key == key }
                    val mult = when (idx) { 0 -> 1.5; 1 -> 1.25; 2 -> 1.15; else -> 1.0 }
                    score += w * mult
                }
            }
            if (score > bestScore) {
                bestScore = score
                bestName = rule.name
                bestDesc = rule.description
            }
        }
        if (bestScore == 0.0 && items.size >= 15 && completed.toDouble() / items.size >= 0.75) {
            bestName = "The Completionist"
            bestDesc = "Few titles escape unfinished — your library reads like a disciplined archive."
        }

        val (ratingLabel, ratingAvg) = if (ratings.size < 3) {
            "Unrated" to ratings.average().takeIf { !it.isNaN() }?.let { (it * 10.0).roundToInt() / 10.0 }
        } else {
            val avg = ratings.average()
            val spread = sqrt(ratings.sumOf { (it - avg) * (it - avg) } / ratings.size)
            val rounded = (avg * 10.0).roundToInt() / 10.0
            val label = when {
                spread >= 2.2 -> "Polarized"
                rounded >= 8.0 -> "Generous"
                rounded < 6.4 -> "Selective"
                else -> "Balanced"
            }
            label to rounded
        }

        val favMedium = mediumWeight.entries.maxByOrNull { it.value }?.key
        return TasteProfileResult(bestName, bestDesc, dna, ratingLabel, ratingAvg, favMedium, items.size)
    }

    fun exportPortableTaste(displayName: String, items: List<UserMediaEntity>, profile: TasteProfileResult): String {
        val file = PortableTasteFile(
            displayName = displayName.ifBlank { "MLocker User" },
            generatedAt = DomainValidators.nowIso(),
            archetype = profile.archetypeName,
            genreShares = profile.genreDna.associate { it.key to it.sharePercent },
            topMedium = profile.favouriteMedium,
            titles = items.take(1000).map {
                PortableTasteTitle(
                    key = "${it.mediaType}|${DomainValidators.normalizeTitle(it.title)}",
                    title = it.title,
                    mediaType = it.mediaType,
                    rating = it.rating,
                    isFavorite = it.isFavorite,
                )
            },
        )
        return json.encodeToString(PortableTasteFile.serializer(), file)
    }

    fun compareTasteJson(localItems: List<UserMediaEntity>, localProfile: TasteProfileResult, friendJson: String): TasteCompatibilityResult? {
        val friend = runCatching { json.decodeFromString(PortableTasteFile.serializer(), friendJson) }.getOrNull() ?: return null
        if (friend.format != "mlocker-taste") return null

        val localShares = localProfile.genreDna.associate { it.key to it.sharePercent }
        val keys = (localShares.keys + friend.genreShares.keys)
        var dot = 0.0; var na = 0.0; var nb = 0.0
        for (k in keys) {
            val a = (localShares[k] ?: 0).toDouble()
            val b = (friend.genreShares[k] ?: 0).toDouble()
            dot += a * b; na += a * a; nb += b * b
        }
        val genreSim = if (na > 0 && nb > 0) dot / (sqrt(na) * sqrt(nb)) else 0.0

        val byKey = localItems.associateBy { "${it.mediaType}|${DomainValidators.normalizeTitle(it.title)}" }
        val shared = mutableListOf<String>()
        val splits = mutableListOf<Pair<Double, String>>()
        var rSum = 0.0; var rCnt = 0
        for (ft in friend.titles) {
            val mine = byKey[ft.key] ?: continue
            val yr = mine.rating; val fr = ft.rating
            if ((mine.isFavorite || (yr ?: 0.0) >= 8.0) && (ft.isFavorite || (fr ?: 0.0) >= 8.0)) shared.add(mine.title)
            if (yr != null && yr > 0 && fr != null && fr > 0) {
                val diff = kotlin.math.abs(yr - fr)
                rSum += max(0.0, 1.0 - diff / 10.0)
                rCnt++
                if (diff >= 2.0) splits.add(diff to "${mine.title} ($yr vs $fr)")
            }
        }
        val rSim = if (rCnt > 0) rSum / rCnt else genreSim
        val score = ((genreSim * 0.6 + rSim * 0.4) * 100.0).roundToInt().coerceIn(0, 100)
        val label = when {
            score >= 88 -> "Soulmates"
            score >= 74 -> "High Compatibility"
            score >= 56 -> "Shared Wavelength"
            score >= 38 -> "Complementary"
            else -> "Opposites"
        }
        return TasteCompatibilityResult(friend.displayName, score, label, shared.take(6), splits.sortedByDescending { it.first }.take(4).map { it.second })
    }

    fun buildBacklogOverview(
        items: List<UserMediaEntity>,
        recent90DaySeconds: Long,
        moodQuery: String = "",
        maxHours: Double? = null,
        nowMs: Long = System.currentTimeMillis(),
    ): BacklogOverview {
        val monthlyPace = ((recent90DaySeconds / 3600.0 / 3.0) * 10.0).roundToInt() / 10.0
        val taste = mutableMapOf<String, Double>()
        for (item in items) {
            val w = itemWeight(item)
            for (g in parseList(item.genres)) {
                val k = canonicalGenre(g) ?: continue
                taste[k] = (taste[k] ?: 0.0) + w
            }
        }

        val unstarted = items.filter { it.status == "plan_to_consume" }
        val onHold = items.filter { it.status == "on_hold" }
        val dropped = items.filter { it.status == "dropped" }
        val parsed = parseMood(moodQuery)
        val hasQuery = parsed.rawTokens.isNotEmpty() || parsed.keywords.isNotEmpty()

        fun toEntry(item: UserMediaEntity): BacklogEntry {
            val est = estimateHours(item)
            val knownLen = item.mediaType == "movie" ||
                ((item.mediaType == "tv" || item.mediaType == "anime") && (item.totalEpisodes ?: 0) > 0) ||
                ((item.mediaType == "manga" || item.mediaType == "novel") && (item.totalChapters ?: 0) > 0)
            val ageDays = max(0L, (nowMs - item.createdAtMs) / 86_400_000L)
            val tasteBoost = parseList(item.genres).sumOf { g -> max(0.0, taste[canonicalGenre(g)] ?: 0.0) }
            val quickWin = if (knownLen) when { est <= 5.0 -> 3.0; est <= 12.0 -> 1.5; else -> 0.0 } else 0.0
            val ageBoost = min(3.0, ageDays / 120.0)
            val holdBoost = if (item.status == "on_hold") 2.5 else 0.0
            val (mScore, matched) = if (hasQuery) scoreMoodMatch(item, parsed) else (0 to emptyList())
            val priority = ((tasteBoost + quickWin + ageBoost + holdBoost + (if (item.isFavorite) 4.0 else 0.0) + mScore * 2.0) * 10.0).roundToInt() / 10.0
            val reason = when {
                mScore > 0 -> "Matches ${matched.take(3).joinToString(", ") { "\"$it\"" }} · ~${est}h"
                item.status == "on_hold" -> "Paused · ~${est}h left"
                tasteBoost >= 4.0 -> "High taste match · ~${est}h"
                quickWin >= 3.0 -> "Quick win · ~${est}h"
                else -> "Saved ${ageDays}d ago · ~${est}h"
            }
            return BacklogEntry(item.id, item.title, item.mediaType, item.status, est, ageDays, priority, mScore, reason)
        }

        val queue = (unstarted + onHold).map(::toEntry)
        val totalHrs = (queue.sumOf { it.estimatedHours } * 10.0).roundToInt() / 10.0
        val months = if (monthlyPace > 0.0) ((totalHrs / monthlyPace) * 10.0).roundToInt() / 10.0 else null
        val oldest = queue.maxByOrNull { it.ageDays }

        var filtered = queue.sortedWith(
            compareByDescending<BacklogEntry> { it.matchScore }
                .thenByDescending { it.priorityScore }
                .thenBy { it.estimatedHours }
        )
        if (maxHours != null && maxHours > 0) {
            val fit = filtered.filter { it.estimatedHours <= maxHours + 0.5 }
            if (fit.isNotEmpty()) filtered = fit
        }
        if (parsed.mediaHint != null) {
            val byType = filtered.filter { it.mediaType == parsed.mediaHint }
            if (byType.isNotEmpty()) filtered = byType
        }

        val finalQueue = if (hasQuery) filtered.filter { it.matchScore > 0 } else filtered
        return BacklogOverview(
            unstartedCount = unstarted.size,
            onHoldCount = onHold.size,
            abandonedCount = dropped.size,
            estimatedTotalHours = totalHrs,
            monthlyPaceHours = monthlyPace,
            estimatedMonthsToClear = months,
            oldestTitle = oldest?.title,
            oldestAgeDays = oldest?.ageDays ?: 0L,
            suggestedNext = finalQueue.firstOrNull(),
            smartQueue = finalQueue.take(30),
            abandonedRecovery = dropped.map(::toEntry).sortedByDescending { it.priorityScore }.take(6),
            activeQuery = moodQuery.trim().takeIf { hasQuery },
        )
    }

    fun runDiscovery(
        items: List<UserMediaEntity>,
        mode: DiscoveryMode,
        query: String = "",
        seed: Int = 1,
    ): List<DiscoveryResult> {
        val parsed = parseMood(query)
        val ownedKeys = items.map { "${it.mediaType}|${DomainValidators.normalizeTitle(it.title)}" }.toSet()

        if (mode == DiscoveryMode.CROSS_MEDIUM) {
            val loved = items.filter { it.isFavorite || (it.rating ?: 0.0) >= 8.0 || it.status == "completed" }
                .associateBy { DomainValidators.normalizeTitle(it.title) }
            val out = mutableListOf<DiscoveryResult>()
            for (b in BRIDGES) {
                val src = loved[DomainValidators.normalizeTitle(b.sourceTitle)] ?: continue
                for ((tTitle, tType, why) in b.targets) {
                    if ("$tType|${DomainValidators.normalizeTitle(tTitle)}" !in ownedKeys) {
                        out.add(DiscoveryResult(null, tTitle, tType, 2.0, null, "Because you liked ${src.title}: $why"))
                    }
                }
            }
            if (out.isNotEmpty()) return out.take(15)
        }

        val weights = mutableMapOf<String, Double>()
        val freq = mutableMapOf<String, Int>()
        for (i in items) {
            val w = itemWeight(i)
            for (g in parseList(i.genres)) {
                val k = canonicalGenre(g) ?: continue
                weights[k] = (weights[k] ?: 0.0) + w
                freq[k] = (freq[k] ?: 0) + 1
            }
        }

        val nowMs = System.currentTimeMillis()
        val results = items.mapNotNull { i ->
            val est = estimateHours(i)
            val taste = parseList(i.genres).sumOf { weights[canonicalGenre(it)] ?: 0.0 }
            val (mScore, _) = scoreMoodMatch(i, parsed)
            if (parsed.rawTokens.isNotEmpty() && mScore == 0) return@mapNotNull null
            if (parsed.mediaHint != null && i.mediaType != parsed.mediaHint) return@mapNotNull null
            val ageDays = max(0L, (nowMs - i.updatedAtMs) / 86_400_000L)

            val pair: Pair<Double, String>? = when (mode) {
                DiscoveryMode.SIMILAR_TO_FAVOURITES, DiscoveryMode.CROSS_MEDIUM ->
                    if (i.status != "dropped") (taste + (if (i.isFavorite) 3.0 else 0.0) + mScore) to "Fits your taste" else null
                DiscoveryMode.HIDDEN_GEMS -> {
                    val rarity = parseList(i.genres).sumOf { 1.0 / max(1, freq[canonicalGenre(it)] ?: 1) }
                    if (i.status != "dropped") (rarity * 4 + (i.rating ?: 7.0) / 2 + mScore) to "Distinct pick" else null
                }
                DiscoveryMode.SHORT_AND_WORTH_IT ->
                    if (i.status != "completed" && i.status != "dropped" && est <= 6.0) ((6.0 - est) + taste * 0.4 + mScore) to "Quick ~${est}h" else null
                DiscoveryMode.WEEKEND_MARATHON ->
                    if (i.status != "completed" && i.status != "dropped" && est >= 5.0) (min(20.0, est) * 0.3 + taste + mScore) to "Marathon ~${est}h" else null
                DiscoveryMode.CRITICALLY_ACCLAIMED ->
                    if ((i.rating ?: 0.0) >= 8.0) ((i.rating ?: 0.0) * 2 + mScore) to "Rated ${i.rating}/10" else null
                DiscoveryMode.FINISH_BACKLOG ->
                    if (i.status in listOf("plan_to_consume", "on_hold", "in_progress")) (taste + mScore) to i.status.replace("_", " ") else null
                DiscoveryMode.OUTSIDE_COMFORT_ZONE -> {
                    val maxF = max(1, freq.values.maxOrNull() ?: 1)
                    val inv = parseList(i.genres).sumOf { (maxF - (freq[canonicalGenre(it)] ?: 0)).toDouble() }
                    if (i.status in listOf("plan_to_consume", "on_hold")) (inv + mScore) to "Fresh genre" else null
                }
                DiscoveryMode.RECENTLY_RELEASED ->
                    if ((i.year ?: 0) > 1900) ((i.year ?: 0).toDouble() + mScore) to "Released ${i.year}" else null
                DiscoveryMode.FORGOTTEN_FAVOURITES ->
                    if ((i.isFavorite || (i.rating ?: 0.0) >= 8.5) && ageDays >= 30) (ageDays / 10.0 + (i.rating ?: 0.0)) to "Unvisited ${ageDays}d" else null
                DiscoveryMode.RANDOM_PICK ->
                    if (i.status != "dropped") (((i.id.hashCode() * 31 + seed * 997) and 0x7fffffff).toDouble()) to "Spontaneous roll" else null
            }
            pair?.let { (sc, rsn) -> sc to DiscoveryResult(i.id, i.title, i.mediaType, est, i.rating, rsn) }
        }
            .sortedByDescending { it.first }
            .map { it.second }

        return if (mode == DiscoveryMode.RANDOM_PICK) results.take(1) else results.take(15)
    }

    fun answerAssistant(query: String, items: List<UserMediaEntity>): Pair<String, List<DiscoveryResult>> {
        val lower = query.lowercase().trim()
        if (lower.contains("duplicate")) {
            val seen = mutableMapOf<String, UserMediaEntity>()
            val dupes = mutableListOf<DiscoveryResult>()
            for (i in items) {
                val k = "${i.mediaType}|${DomainValidators.normalizeTitle(i.title)}"
                if (k in seen) dupes.add(DiscoveryResult(i.id, i.title, i.mediaType, estimateHours(i), i.rating, "Possible duplicate"))
                else seen[k] = i
            }
            return (if (dupes.isEmpty()) "No duplicate titles detected in your library." else "Found ${dupes.size} potential duplicate(s).") to dupes.take(10)
        }
        val leaveOff = Regex("(?:left|leave)\\s+off\\s+(?:in|on)?\\s*(.+)").find(lower)
        if (leaveOff != null) {
            val target = DomainValidators.normalizeTitle(leaveOff.groupValues[1].trimEnd('?', '.', '!'))
            val hit = items.firstOrNull { DomainValidators.normalizeTitle(it.title).contains(target) }
            if (hit != null) {
                val prog = when (hit.mediaType) {
                    "anime", "tv" -> "Episode ${hit.watchedEpisodes ?: 0}" + (hit.totalEpisodes?.let { " / $it" } ?: "")
                    "manga", "novel" -> "Chapter ${hit.readChapters ?: 0}" + (hit.totalChapters?.let { " / $it" } ?: "")
                    "game" -> "${hit.hoursPlayed ?: 0.0}h played"
                    else -> hit.status.replace("_", " ")
                }
                return "You're on $prog in ${hit.title}." to listOf(DiscoveryResult(hit.id, hit.title, hit.mediaType, estimateHours(hit), hit.rating, prog))
            }
        }
        val backlog = buildBacklogOverview(items, 0L, moodQuery = query)
        return if (backlog.smartQueue.isNotEmpty()) {
            "Top local picks for \"$query\":" to backlog.smartQueue.take(6).map {
                DiscoveryResult(it.id, it.title, it.mediaType, it.estimatedHours, null, it.reason)
            }
        } else {
            "No matching titles found for \"$query\" in your backlog. Try another mood, genre, or ask \"Check duplicates\"." to emptyList()
        }
    }

    fun buildTimeline(items: List<UserMediaEntity>, sessions: List<ActivitySessionEntity>): List<TimelineEvent> {
        val byId = items.associateBy { it.id }
        val out = mutableListOf<TimelineEvent>()
        for (m in items) {
            out.add(
                TimelineEvent(
                    id = "start-${m.id}",
                    mediaId = m.id,
                    kind = if (m.status == "plan_to_consume") "added" else "started",
                    timestampMs = m.startDateMs ?: m.createdAtMs,
                    headline = if (m.status == "plan_to_consume") "Added ${m.title}" else "Started ${m.title}",
                    detail = m.mediaType,
                )
            )
            if (m.status == "completed") {
                out.add(
                    TimelineEvent(
                        id = "done-${m.id}",
                        mediaId = m.id,
                        kind = "completed",
                        timestampMs = m.endDateMs ?: m.updatedAtMs,
                        headline = "Completed ${m.title}",
                        detail = listOfNotNull(m.mediaType, m.rating?.let { "$it/10" }).joinToString(" · "),
                    )
                )
            }
        }
        for (s in sessions) {
            if (s.status in listOf("active", "paused") || s.activeSeconds < 60) continue
            val m = byId[s.userMediaId] ?: continue
            val mins = s.activeSeconds / 60
            out.add(
                TimelineEvent(
                    id = "ses-${s.id}",
                    mediaId = m.id,
                    kind = "session",
                    timestampMs = s.startedAtMs,
                    headline = "Tracked ${mins}m on ${m.title}",
                    detail = s.notes,
                )
            )
        }
        return out.sortedByDescending { it.timestampMs }.take(120)
    }

    fun evaluateAchievements(items: List<UserMediaEntity>, sessions: List<ActivitySessionEntity>): GamificationSummary {
        val completed = items.filter { it.status == "completed" }
        val books = completed.count { it.mediaType == "novel" || it.mediaType == "book" }
        val movies = completed.count { it.mediaType == "movie" }
        val tv = completed.count { it.mediaType == "tv" }
        val anime = completed.count { it.mediaType == "anime" }
        val manga = completed.count { it.mediaType == "manga" }
        val games = completed.count { it.mediaType == "game" }
        val rated = items.count { (it.rating ?: 0.0) > 0.0 }
        val highRated = items.count { (it.rating ?: 0.0) >= 9.0 }
        val favorites = items.count { it.isFavorite }
        val allSixDone = listOf("movie", "tv", "anime", "manga", "novel", "game").count { cat ->
            completed.any { (if (it.mediaType == "book") "novel" else it.mediaType) == cat }
        }
        val genres = items.flatMap { parseList(it.genres) }.mapNotNull(::canonicalGenre).toSet()
        val sealed = sessions.filter { it.status !in listOf("active", "paused") && it.activeSeconds > 0 }
        val bestWeekHours = sealed
            .groupBy { it.startedAtMs / (7L * 86_400_000L) }
            .values.maxOfOrNull { list -> list.sumOf { it.activeSeconds } / 3600 } ?: 0
        val totalHours = sealed.sumOf { it.activeSeconds } / 3600
        val activeMonths = sealed.map {
            java.text.SimpleDateFormat("yyyy-MM", java.util.Locale.US).format(java.util.Date(it.startedAtMs))
        }.toSet().size

        fun mk(id: String, name: String, desc: String, cur: Int, target: Int) =
            AchievementItem(id, name, desc, min(cur, target), target, cur >= target)

        val list = listOf(
            mk("first_chapter", "First Chapter", "Complete your first book or novel.", books, 1),
            mk("bookworm", "Bookworm", "Complete 10 books or novels.", books, 10),
            mk("curator", "Curator", "Mark 20 titles as favorites.", favorites, 20),
            mk("cinephile", "Cinephile", "Watch 25 movies.", movies, 25),
            mk("film_buff", "Film Buff", "Watch 100 movies.", movies, 100),
            mk("binge_watcher", "Binge Watcher", "Complete 10 TV shows.", tv, 10),
            mk("otaku_core", "Otaku Core", "Complete 25 anime series.", anime, 25),
            mk("manga_scholar", "Manga Scholar", "Complete 10 manga series.", manga, 10),
            mk("gamer_guild", "Gamer Guild", "Complete 10 video games.", games, 10),
            mk("critic_eye", "Critic's Eye", "Rate 25 titles in your archive.", rated, 25),
            mk("gold_standard", "Gold Standard", "Award 10 titles a 9+/10 score.", highRated, 10),
            mk("world_traveller", "World Traveller", "Explore 10 distinct genres.", genres.size, 10),
            mk("renaissance", "Renaissance Fan", "Complete a title in all 6 categories.", allSixDone, 6),
            mk("marathoner", "Marathoner", "Track 10 observed hours in one week.", bestWeekHours, 10),
            mk("deep_focus", "Deep Focus", "Log 100 total observed hours.", totalHours, 100),
            mk("time_traveller", "Time Traveller", "Record activity across 12 separate months.", activeMonths, 12),
            mk("completionist", "Completionist", "Complete 100 titles.", completed.size, 100),
            mk("the_archivist", "The Archivist", "Build a 500-title library.", items.size, 500),
        )
        val unlocked = list.count { it.unlocked }
        val xp = completed.size * 50 + items.size * 10 + unlocked * 200
        val level = max(1, sqrt(xp / 100.0).toInt() + 1)
        return GamificationSummary(level, xp, unlocked, list)
    }
}
