package com.medialocker.app.core.domain

data class LibrarianItem(
    val id: String,
    val title: String,
    val mediaType: String,
    val status: String,
    val rating: Double? = null,
    val isFavorite: Boolean = false,
    val genres: List<String> = emptyList(),
    val tags: List<String> = emptyList(),
    val watchedEpisodes: Int = 0,
    val totalEpisodes: Int? = null,
    val readChapters: Int = 0,
    val totalChapters: Int? = null,
    val hoursPlayed: Double = 0.0,
    val repeatCount: Int = 0,
    val unitCount: Int = 0,
    val eventCount: Int = 0,
    val lastNote: String? = null,
)

data class LibrarianMatch(
    val id: String,
    val title: String,
    val mediaType: String,
    val reason: String,
)

data class LibrarianAnswer(
    val intent: String,
    val reply: String,
    val matches: List<LibrarianMatch>,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/librarian.ts`.
 * Runs 100% locally offline on-device; verified against `shared/fixtures/librarian-v50.json`.
 */
object LibrarianEngine {
    private fun norm(s: String): String =
        s.lowercase().replace(Regex("[^a-z0-9]+"), " ").trim()

    fun detectIntent(query: String): String {
        val lower = query.lowercase().trim()
        return when {
            Regex("\\b(rewatch|rewatched|reread|replay|replayed|repeat|cycles?)\\b").containsMatchIn(lower) -> "rewatches"
            Regex("\\b(recap|summary|progress|where did i leave|left off|so far)\\b").containsMatchIn(lower) -> "recap"
            Regex("\\b(why should i|should i watch|should i read|should i play|sell me on|pitch)\\b").containsMatchIn(lower) -> "why_watch"
            Regex("\\b(currently|in progress|active|watching right now|playing right now|reading right now)\\b").containsMatchIn(lower) -> "active"
            Regex("\\b(finished|completed recently|what did i finish)\\b").containsMatchIn(lower) -> "completed"
            else -> "general"
        }
    }

    private fun formatProgress(item: LibrarianItem): String = when (item.mediaType) {
        "anime", "tv" -> "Ep ${item.watchedEpisodes}${item.totalEpisodes?.let { "/$it" } ?: ""}"
        "manga", "novel", "book" -> "Ch ${item.readChapters}${item.totalChapters?.let { "/$it" } ?: ""}"
        "game" -> {
            val h = if (item.hoursPlayed % 1.0 == 0.0) item.hoursPlayed.toInt().toString() else item.hoursPlayed.toString()
            "${h}h played"
        }
        else -> item.status.replace('_', ' ')
    }

    private fun findMentionedItem(query: String, items: List<LibrarianItem>): LibrarianItem? {
        val qNorm = norm(query)
        if (qNorm.isEmpty()) return null
        var best: LibrarianItem? = null
        var bestLen = 0
        for (item in items) {
            val tNorm = norm(item.title)
            if (tNorm.length >= 2 && qNorm.contains(tNorm) && tNorm.length > bestLen) {
                best = item
                bestLen = tNorm.length
            }
        }
        return best
    }

    fun answerQuery(query: String, items: List<LibrarianItem>): LibrarianAnswer {
        val intent = detectIntent(query)
        return when (intent) {
            "rewatches" -> {
                val repeated = items
                    .filter { it.repeatCount > 0 }
                    .sortedWith(
                        compareByDescending<LibrarianItem> { it.repeatCount }
                            .thenByDescending { it.rating ?: 0.0 }
                            .thenBy { it.title }
                    )
                if (repeated.isEmpty()) {
                    LibrarianAnswer(intent, "You haven't logged any rewatches, rereads, or replays yet.", emptyList())
                } else {
                    LibrarianAnswer(
                        intent = intent,
                        reply = "You have repeat history on ${repeated.size} title(s), led by ${repeated.first().title} (×${repeated.first().repeatCount + 1}).",
                        matches = repeated.take(10).map { i ->
                            LibrarianMatch(i.id, i.title, i.mediaType, "×${i.repeatCount + 1} cycles${i.rating?.let { " · $it/10" } ?: ""}")
                        },
                    )
                }
            }
            "recap" -> {
                val target = findMentionedItem(query, items)
                if (target != null) {
                    val notePart = target.lastNote?.let { " Latest note: \"$it\"." } ?: ""
                    val repeatPart = if (target.repeatCount > 0) " Repeat cycles logged: ×${target.repeatCount + 1}." else ""
                    LibrarianAnswer(
                        intent = intent,
                        reply = "${target.title}: ${formatProgress(target)} (${target.status.replace('_', ' ')}), ${target.eventCount} event(s) across ${target.unitCount} tracked unit(s).$repeatPart$notePart",
                        matches = listOf(LibrarianMatch(target.id, target.title, target.mediaType, formatProgress(target))),
                    )
                } else {
                    val active = items.filter { it.status == "in_progress" }.take(8)
                    LibrarianAnswer(
                        intent = intent,
                        reply = if (active.isNotEmpty()) "You currently have ${active.size} active title(s) in progress." else "No titles are currently marked In Progress.",
                        matches = active.map { i -> LibrarianMatch(i.id, i.title, i.mediaType, formatProgress(i)) },
                    )
                }
            }
            "why_watch" -> {
                val target = findMentionedItem(query, items)
                if (target != null) {
                    val favGenres = items.filter { it.isFavorite || (it.rating ?: 0.0) >= 8.0 }
                        .flatMap { it.genres }
                        .map { it.lowercase().trim() }
                        .toSet()
                    val overlaps = target.genres.filter { it.lowercase().trim() in favGenres }
                    val reason = when {
                        overlaps.isNotEmpty() -> "Matches your favourite genres: ${overlaps.take(3).joinToString(", ")}"
                        target.genres.isNotEmpty() -> "Broadens your shelf with ${target.genres.take(3).joinToString(", ")}"
                        else -> "Queued in your personal archive"
                    }
                    LibrarianAnswer(
                        intent = intent,
                        reply = "Why pick ${target.title}? $reason. Current status: ${target.status.replace('_', ' ')}.",
                        matches = listOf(LibrarianMatch(target.id, target.title, target.mediaType, reason)),
                    )
                } else {
                    val topPlan = items.filter { it.status == "plan_to_consume" }
                        .sortedWith(compareByDescending<LibrarianItem> { it.rating ?: 0.0 }.thenBy { it.title })
                        .take(5)
                    LibrarianAnswer(
                        intent = intent,
                        reply = if (topPlan.isNotEmpty()) "Start with ${topPlan.first().title} from your backlog." else "Add titles to your backlog first.",
                        matches = topPlan.map { i -> LibrarianMatch(i.id, i.title, i.mediaType, i.genres.take(2).joinToString(", ").ifEmpty { "Planned" }) },
                    )
                }
            }
            "active" -> {
                val active = items.filter { it.status == "in_progress" }
                LibrarianAnswer(
                    intent = intent,
                    reply = if (active.isNotEmpty()) "Currently active: ${active.take(5).joinToString(", ") { it.title }}." else "Nothing is marked In Progress right now.",
                    matches = active.take(10).map { i -> LibrarianMatch(i.id, i.title, i.mediaType, formatProgress(i)) },
                )
            }
            "completed" -> {
                val done = items.filter { it.status == "completed" }
                LibrarianAnswer(
                    intent = intent,
                    reply = if (done.isNotEmpty()) "You've completed ${done.size} title(s) in your archive." else "No completed titles recorded yet.",
                    matches = done.take(10).map { i -> LibrarianMatch(i.id, i.title, i.mediaType, i.rating?.let { "Rated $it/10" } ?: "Completed") },
                )
            }
            else -> LibrarianAnswer(
                intent = "general",
                reply = "Your library tracks ${items.size} title(s). Ask about rewatches, progress recaps, active titles, or \"Why should I watch <title>?\".",
                matches = emptyList(),
            )
        }
    }
}
