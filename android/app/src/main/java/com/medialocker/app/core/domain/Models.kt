package com.medialocker.app.core.domain

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.text.Normalizer
import java.time.Instant
import java.util.UUID
import kotlin.math.max
import kotlin.math.min

enum class MediaType(val wire: String, val label: String) {
    MOVIE("movie", "Movies"),
    TV("tv", "TV Shows"),
    ANIME("anime", "Anime"),
    MANGA("manga", "Manga"),
    GAME("game", "Games"),
    NOVEL("novel", "Books / Novels");

    companion object {
        fun fromWire(raw: String?): MediaType {
            val normalized = raw?.trim()?.lowercase()
            if (normalized == "book") return NOVEL
            return entries.firstOrNull { it.wire == normalized } ?: MOVIE
        }
    }
}

enum class MediaStatus(val wire: String, val label: String) {
    PLAN_TO_CONSUME("plan_to_consume", "Plan to Consume"),
    IN_PROGRESS("in_progress", "In Progress"),
    COMPLETED("completed", "Completed"),
    ON_HOLD("on_hold", "On Hold"),
    DROPPED("dropped", "Dropped");

    companion object {
        fun fromWire(raw: String?): MediaStatus {
            val normalized = raw?.trim()?.lowercase()
            return entries.firstOrNull { it.wire == normalized } ?: PLAN_TO_CONSUME
        }
    }
}

enum class SourceType(val wire: String, val label: String) {
    STREAM("stream", "Stream"),
    READER("reader", "Reader"),
    GAME("game", "Game"),
    STORE("store", "Store"),
    WEB("web", "Web");

    companion object {
        fun fromWire(raw: String?): SourceType =
            entries.firstOrNull { it.wire == raw?.trim()?.lowercase() } ?: WEB
    }
}

enum class SyncEntity(val wire: String, val order: Int) {
    USER_MEDIA("UserMedia", 0),
    COLLECTION("Collection", 1),
    MEDIA_SOURCE("MediaSource", 2),
    COLLECTION_ITEM("CollectionItem", 3),
    ACTIVITY_SESSION("ActivitySession", 4);

    companion object {
        fun fromWire(raw: String): SyncEntity? = entries.firstOrNull { it.wire == raw }
    }
}

object DomainValidators {
    private val safeIdRegex = Regex("^[A-Za-z0-9_-]{1,128}$")
    private val catalogueDomains = setOf(
        "themoviedb.org",
        "tmdb.org",
        "imdb.com",
        "tvmaze.com",
        "kitsu.io",
        "myanimelist.net",
        "anilist.co",
        "letterboxd.com",
        "boxd.it",
        "goodreads.com",
        "wikipedia.org",
        "wikidata.org",
        "github.com",
        "example.com",
    )

    fun isSafeId(id: String?): Boolean = !id.isNullOrBlank() && safeIdRegex.matches(id.trim())

    fun isValidSourceUrl(raw: String?): Boolean {
        if (raw.isNullOrBlank()) return false
        val trimmed = raw.trim()
        if (trimmed.length > 2000) return false
        return try {
            val uri = URI(trimmed)
            val scheme = uri.scheme?.lowercase()
            (scheme == "http" || scheme == "https") && !uri.host.isNullOrBlank()
        } catch (_: Exception) {
            false
        }
    }

    fun extractNormalizedDomain(url: String): String {
        return try {
            var host = URI(url.trim()).host?.lowercase().orEmpty().trimEnd('.')
            while (host.startsWith("www.") && host.count { it == '.' } >= 2) {
                host = host.removePrefix("www.")
            }
            host
        } catch (_: Exception) {
            ""
        }
    }

    fun isCatalogueDomain(domain: String): Boolean {
        val clean = domain.trim().lowercase().trimEnd('.')
        if (clean.isEmpty()) return false
        return catalogueDomains.any { clean == it || clean.endsWith(".$it") }
    }

    /**
     * Selects the best safe HTTP/HTTPS external source to launch when resuming a title.
     * Matches web/desktop `pickPrimaryLaunchSource`: prefers consumable source types
     * for the media category, favors non-catalogue sites over reference databases within
     * the same type, and falls back to any valid registered link in order.
     */
    fun <T> pickPrimaryLaunchSource(
        sources: List<T>?,
        mediaType: String?,
        urlOf: (T) -> String,
        sourceTypeOf: (T) -> String,
        domainOf: (T) -> String = { extractNormalizedDomain(urlOf(it)) },
    ): T? {
        if (sources.isNullOrEmpty()) return null
        val valid = sources.filter { isValidSourceUrl(urlOf(it)) }
        if (valid.isEmpty()) return null

        val priority = when (mediaType?.trim()?.lowercase()) {
            "manga", "novel", "book" -> listOf("reader", "stream", "game", "store", "web")
            "game" -> listOf("game", "store", "stream", "reader", "web")
            else -> listOf("stream", "reader", "game", "store", "web")
        }

        var best = valid.first()
        var bestScore = Int.MAX_VALUE
        for (candidate in valid) {
            val typeIdx = priority.indexOf(sourceTypeOf(candidate).trim().lowercase())
            val typeRank = if (typeIdx >= 0) typeIdx else priority.size
            val domain = domainOf(candidate).trim().lowercase().ifEmpty {
                extractNormalizedDomain(urlOf(candidate))
            }
            val cataloguePenalty = if (isCatalogueDomain(domain)) 1 else 0
            val score = typeRank * 2 + cataloguePenalty
            if (score < bestScore) {
                bestScore = score
                best = candidate
            }
        }
        return best
    }

    fun normalizeTitle(title: String): String {
        val nfkc = Normalizer.normalize(title.lowercase(), Normalizer.Form.NFKC)
        return nfkc.replace(Regex("[^\\p{L}\\p{N}]+"), " ").trim()
    }

    fun newId(prefix: String = "mob"): String {
        val raw = UUID.randomUUID().toString().replace("-", "")
        return "${prefix}_$raw"
    }

    fun nowIso(): String = Instant.now().toString()
}

// ---------------------------------------------------------------------------
// SyncProtocol v1 Wire & Packet Models
// ---------------------------------------------------------------------------

@Serializable
data class WireChange(
    val entity: String,
    val entityId: String,
    val op: String,
    val versionTs: Long,
    val originDeviceId: String? = null,
    val changedAt: String,
    val data: JsonElement? = null,
)

@Serializable
data class UserMediaWire(
    val mediaType: String,
    val externalId: String? = null,
    val externalSource: String? = null,
    val title: String,
    val posterUrl: String? = null,
    val year: Int? = null,
    val genres: String? = null,
    val overview: String? = null,
    val status: String = "plan_to_consume",
    val rating: Double? = null,
    val review: String? = null,
    val isFavorite: Boolean = false,
    val totalEpisodes: Int? = null,
    val watchedEpisodes: Int? = 0,
    val totalChapters: Int? = null,
    val readChapters: Int? = 0,
    val hoursPlayed: Double? = 0.0,
    val startDate: String? = null,
    val endDate: String? = null,
    val tags: String? = null,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class MediaSourceWire(
    val userMediaId: String,
    val name: String,
    val url: String,
    val normalizedDomain: String,
    val sourceType: String = "web",
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class CollectionWire(
    val name: String,
    val description: String? = null,
    val coverUrl: String? = null,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class CollectionItemWire(
    val collectionId: String,
    val userMediaId: String,
    val order: Int = 0,
    val createdAt: String,
)

@Serializable
data class ActivitySessionWire(
    val userMediaId: String,
    val sourceId: String? = null,
    val startedAt: String,
    val endedAt: String? = null,
    val lastHeartbeatAt: String? = null,
    val activeSeconds: Int = 0,
    val lastSequenceNumber: Int = 0,
    val lastClientNonce: String? = null,
    val sourceType: String = "mobile",
    val isManual: Boolean = false,
    val status: String = "completed",
    val closeReason: String? = null,
    val notes: String? = null,
    val progressStart: Int? = null,
    val progressEnd: Int? = null,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class SyncDeltaEnvelope(
    val format: String = "mlocker-delta",
    val version: Int = 1,
    val syncNamespaceId: String,
    val originDeviceId: String,
    val seq: Int,
    val sentAt: String,
    val changes: List<WireChange>,
)

@Serializable
data class PushBody(
    val changes: List<WireChange>,
    val historyBundle: SyncHistoryBundle? = null,
)

@Serializable
data class PushResultItem(
    val entity: String,
    val entityId: String,
    val status: String,
    val remapTo: String? = null,
    val reason: String? = null,
)

@Serializable
data class PushResponse(
    val results: List<PushResultItem>,
    val serverTimeMs: Long = 0L,
)

@Serializable
data class PullResponse(
    val changes: List<WireChange>,
    val cursor: Int,
    val more: Boolean,
    val serverTimeMs: Long = 0L,
    val historyBundle: SyncHistoryBundle? = null,
)

@Serializable
data class PairRequest(
    val code: String,
    val name: String,
    val platform: String = "android",
)

@Serializable
data class PairedDeviceInfo(
    val id: String,
    val name: String,
    val kind: String,
    val platform: String? = null,
)

@Serializable
data class PairedAccountInfo(
    val email: String? = null,
    val name: String? = null,
)

@Serializable
data class PairResponse(
    val token: String,
    val device: PairedDeviceInfo,
    val account: PairedAccountInfo,
    val syncNamespaceId: String,
    val desktopDeviceId: String,
    val folderKeyBase64: String,
    val serverTimeMs: Long = 0L,
)

// ---------------------------------------------------------------------------
// Deterministic Conflict Resolution & QR Parser
// ---------------------------------------------------------------------------

data class VersionStamp(val versionMs: Long, val originDeviceId: String? = null)

object SyncConflictRules {
    /**
     * Last-Write-Wins with lexicographical originDeviceId tie-breaker.
     * Identical replays return false so duplicate delivery across LAN + Folder is a no-op.
     */
    fun incomingWins(existing: VersionStamp?, incoming: VersionStamp): Boolean {
        if (existing == null) return true
        if (incoming.versionMs > existing.versionMs) return true
        if (incoming.versionMs < existing.versionMs) return false
        val inOrigin = incoming.originDeviceId ?: ""
        val curOrigin = existing.originDeviceId ?: ""
        if (inOrigin.isEmpty() && curOrigin.isEmpty()) return false
        return inOrigin > curOrigin
    }

    /**
     * Deterministic offline natural-key tie-breaker (earlier createdAtMs, then smaller id).
     */
    fun shouldCanonicalBeatLocal(
        localCreatedAtMs: Long,
        localId: String,
        incomingCreatedAtMs: Long,
        incomingId: String,
    ): Boolean {
        if (localId == incomingId) return false
        if (incomingCreatedAtMs < localCreatedAtMs) return true
        if (incomingCreatedAtMs > localCreatedAtMs) return false
        return incomingId < localId
    }

    fun coalesceChanges(changes: List<WireChange>): List<WireChange> {
        val latest = LinkedHashMap<String, Pair<Int, WireChange>>()
        changes.forEachIndexed { idx, change ->
            val key = "${change.entity}|${change.entityId}"
            val prev = latest[key]
            if (prev == null ||
                change.versionTs > prev.second.versionTs ||
                (change.versionTs == prev.second.versionTs && idx >= prev.first)
            ) {
                latest[key] = idx to change
            }
        }
        val items = latest.values.toList()
        val upserts = items
            .filter { it.second.op == "upsert" }
            .sortedWith(
                compareBy<Pair<Int, WireChange>>(
                    { SyncEntity.fromWire(it.second.entity)?.order ?: 99 },
                    { it.first },
                )
            )
            .map { it.second }
        val deletes = items
            .filter { it.second.op == "delete" }
            .sortedWith(
                compareByDescending<Pair<Int, WireChange>>(
                    { SyncEntity.fromWire(it.second.entity)?.order ?: -1 },
                ).thenBy { it.first }
            )
            .map { it.second }
        return upserts + deletes
    }

    fun parseIsoToEpochMs(iso: String?, fallback: Long = System.currentTimeMillis()): Long {
        if (iso.isNullOrBlank()) return fallback
        return try {
            Instant.parse(iso).toEpochMilli()
        } catch (_: Exception) {
            fallback
        }
    }

    fun epochMsToIso(epochMs: Long): String = Instant.ofEpochMilli(epochMs).toString()
}

data class PairingQrPayload(
    val addrs: List<String>,
    val code: String,
    val pin: String,
    val account: String,
    val desktopName: String,
) {
    companion object {
        private val hostPortRegex = Regex("^[a-zA-Z0-9.\\[\\]:-]+:\\d{1,5}$")
        private val pinRegex = Regex("^sha256/[A-Za-z0-9+/=_-]{32,64}$")

        fun parse(rawUri: String): PairingQrPayload? {
            val uri = try {
                URI(rawUri.trim())
            } catch (_: Exception) {
                return null
            }
            if (uri.scheme != "mlocker" || uri.host != "pair" || uri.path != "/v1") {
                return null
            }
            val params = parseQueryParams(uri.rawQuery ?: return null)
            val addrs = (params["addrs"] ?: "")
                .split(",")
                .map { it.trim() }
                .filter { hostPortRegex.matches(it) }
            val code = (params["code"] ?: "").trim()
            val pin = (params["pin"] ?: "").trim()
            val account = (params["acct"] ?: "").trim()
            val desk = (params["desk"] ?: "").trim().ifEmpty { "MLocker Desktop" }

            if (addrs.isEmpty() || code.isEmpty() || !pinRegex.matches(pin) || account.isEmpty()) {
                return null
            }
            return PairingQrPayload(
                addrs = addrs,
                code = code,
                pin = pin,
                account = account,
                desktopName = desk,
            )
        }

        private fun parseQueryParams(rawQuery: String): Map<String, String> {
            val result = mutableMapOf<String, String>()
            for (pair in rawQuery.split("&")) {
                if (pair.isEmpty()) continue
                val idx = pair.indexOf('=')
                if (idx <= 0) continue
                val key = URLDecoder.decode(pair.substring(0, idx), StandardCharsets.UTF_8.name())
                val value = URLDecoder.decode(pair.substring(idx + 1), StandardCharsets.UTF_8.name())
                result[key] = value
            }
            return result
        }
    }
}

/**
 * Pure session time accounting bounds matching MLocker src/lib/domain/session-engine.ts.
 */
object SessionAccounting {
    const val NOMINAL_HEARTBEAT_SECONDS = 15
    const val MAX_ACTIVE_GAP_SECONDS = 45
    const val MAX_SINGLE_PULSE_CREDIT_SECONDS = 17
    const val MAX_SESSION_DURATION_SECONDS = 43200

    fun creditPulse(
        currentActiveSeconds: Int,
        lastHeartbeatMs: Long?,
        nowMs: Long,
        clientDeltaSeconds: Int,
        isFocused: Boolean,
    ): Int {
        if (!isFocused) return currentActiveSeconds
        val serverDelta = if (lastHeartbeatMs != null) {
            max(0L, (nowMs - lastHeartbeatMs) / 1000L).toInt()
        } else {
            MAX_SINGLE_PULSE_CREDIT_SECONDS
        }
        if (serverDelta > MAX_ACTIVE_GAP_SECONDS) {
            return currentActiveSeconds
        }
        val credit = min(
            min(max(0, clientDeltaSeconds), serverDelta),
            MAX_SINGLE_PULSE_CREDIT_SECONDS,
        )
        return min(MAX_SESSION_DURATION_SECONDS, currentActiveSeconds + credit)
    }
}
