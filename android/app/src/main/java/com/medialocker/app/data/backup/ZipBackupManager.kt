package com.medialocker.app.data.backup

import android.content.Context
import android.net.Uri
import com.medialocker.app.BuildConfig
import com.medialocker.app.core.domain.*
import com.medialocker.app.data.db.MLockerDatabase
import com.medialocker.app.data.db.MediaRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.encodeToJsonElement
import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

@Serializable
private data class ExportManifestDoc(
    val format: String = "mlocker-export",
    val version: Int = 1,
    val exportedAt: String,
    val appVersion: String = "android-${BuildConfig.VERSION_NAME}",
    val counts: ExportCountsDoc,
)

@Serializable
data class ExportCountsDoc(
    val mediaItems: Int,
    val sources: Int,
    val collections: Int,
    val sessions: Int,
)

@Serializable
private data class ExportSourceDoc(
    val ref: String,
    val name: String,
    val url: String,
    val sourceType: String,
)

@Serializable
private data class ExportMediaDoc(
    val ref: String,
    val mediaType: String,
    val title: String,
    val externalId: String? = null,
    val externalSource: String? = null,
    val posterUrl: String? = null,
    val year: Int? = null,
    val genres: List<String> = emptyList(),
    val overview: String? = null,
    val status: String = "plan_to_consume",
    val rating: Double? = null,
    val review: String? = null,
    val isFavorite: Boolean = false,
    val totalEpisodes: Int? = null,
    val watchedEpisodes: Int? = null,
    val totalChapters: Int? = null,
    val readChapters: Int? = null,
    val hoursPlayed: Double? = null,
    val startDate: String? = null,
    val endDate: String? = null,
    val tags: List<String> = emptyList(),
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val sources: List<ExportSourceDoc> = emptyList(),
)

@Serializable
private data class ExportLibraryDoc(val items: List<ExportMediaDoc>)

@Serializable
private data class ExportCollectionMemberDoc(val mediaRef: String, val order: Int = 0)

@Serializable
private data class ExportCollectionDoc(
    val name: String,
    val description: String? = null,
    val coverUrl: String? = null,
    val createdAt: String? = null,
    val items: List<ExportCollectionMemberDoc> = emptyList(),
)

@Serializable
private data class ExportCollectionsDoc(val collections: List<ExportCollectionDoc>)

@Serializable
private data class ExportSessionDoc(
    val mediaRef: String,
    val sourceRef: String? = null,
    val startedAt: String,
    val endedAt: String? = null,
    val activeSeconds: Int = 0,
    val sourceType: String = "mobile",
    val isManual: Boolean = false,
    val status: String = "completed",
    val closeReason: String? = null,
    val notes: String? = null,
    val progressStart: Int? = null,
    val progressEnd: Int? = null,
)

@Serializable
private data class ExportSessionsDoc(val sessions: List<ExportSessionDoc>)

/**
 * Exports and imports portable `mlocker-export` v1 `.zip` archives matching
 * Desktop's src/lib/domain/data-export.ts format.
 */
class ZipBackupManager(
    private val context: Context,
    private val db: MLockerDatabase,
    private val repository: MediaRepository,
) {
    private val json = Json {
        ignoreUnknownKeys = true
        prettyPrint = true
        encodeDefaults = true
    }

    suspend fun exportToUri(targetUri: Uri): ExportCountsDoc = withContext(Dispatchers.IO) {
        val dao = db.dao()
        val mediaList = dao.getAllMediaOnce()
        val collectionsList = dao.getAllCollectionsOnce()
        val sessionsList = dao.getAllSealedSessionsOnce()

        val exportItems = mutableListOf<ExportMediaDoc>()
        var totalSources = 0
        for (m in mediaList) {
            val srcs = dao.getSourcesForMedia(m.id)
            totalSources += srcs.size
            exportItems.add(
                ExportMediaDoc(
                    ref = m.id,
                    mediaType = m.mediaType,
                    title = m.title,
                    externalId = m.externalId,
                    externalSource = m.externalSource,
                    posterUrl = m.posterUrl,
                    year = m.year,
                    genres = parseStringList(m.genres),
                    overview = m.overview,
                    status = m.status,
                    rating = m.rating,
                    review = m.review,
                    isFavorite = m.isFavorite,
                    totalEpisodes = m.totalEpisodes,
                    watchedEpisodes = m.watchedEpisodes,
                    totalChapters = m.totalChapters,
                    readChapters = m.readChapters,
                    hoursPlayed = m.hoursPlayed,
                    startDate = m.startDateMs?.let { SyncConflictRules.epochMsToIso(it) },
                    endDate = m.endDateMs?.let { SyncConflictRules.epochMsToIso(it) },
                    tags = parseStringList(m.tags),
                    createdAt = SyncConflictRules.epochMsToIso(m.createdAtMs),
                    updatedAt = SyncConflictRules.epochMsToIso(m.updatedAtMs),
                    sources = srcs.map { ExportSourceDoc(it.id, it.name, it.url, it.sourceType) },
                )
            )
        }

        val exportCols = collectionsList.map { c ->
            val members = dao.getCollectionItemsForCollection(c.id)
            ExportCollectionDoc(
                name = c.name,
                description = c.description,
                coverUrl = c.coverUrl,
                createdAt = SyncConflictRules.epochMsToIso(c.createdAtMs),
                items = members.map { ExportCollectionMemberDoc(it.userMediaId, it.orderIndex) },
            )
        }

        val exportSessions = sessionsList.map { s ->
            ExportSessionDoc(
                mediaRef = s.userMediaId,
                sourceRef = s.sourceId,
                startedAt = SyncConflictRules.epochMsToIso(s.startedAtMs),
                endedAt = s.endedAtMs?.let { SyncConflictRules.epochMsToIso(it) },
                activeSeconds = s.activeSeconds,
                sourceType = s.sourceType,
                isManual = s.isManual,
                status = s.status,
                closeReason = s.closeReason,
                notes = s.notes,
                progressStart = s.progressStart,
                progressEnd = s.progressEnd,
            )
        }

        val counts = ExportCountsDoc(
            mediaItems = exportItems.size,
            sources = totalSources,
            collections = exportCols.size,
            sessions = exportSessions.size,
        )
        val manifest = ExportManifestDoc(exportedAt = DomainValidators.nowIso(), counts = counts)

        val entries = mapOf(
            "manifest.json" to json.encodeToString(manifest),
            "library.json" to json.encodeToString(ExportLibraryDoc(exportItems)),
            "collections.json" to json.encodeToString(ExportCollectionsDoc(exportCols)),
            "sessions.json" to json.encodeToString(ExportSessionsDoc(exportSessions)),
        )

        context.contentResolver.openOutputStream(targetUri)?.use { os ->
            ZipOutputStream(os).use { zip ->
                for ((name, body) in entries) {
                    zip.putNextEntry(ZipEntry(name))
                    zip.write(body.toByteArray(StandardCharsets.UTF_8))
                    zip.closeEntry()
                }
            }
        } ?: throw IllegalStateException("Could not write export archive")

        counts
    }

    suspend fun importFromUri(sourceUri: Uri): Int = withContext(Dispatchers.IO) {
        val docs = mutableMapOf<String, String>()
        val maxEntryBytes = 32 * 1024 * 1024
        val allowedNames = setOf("manifest.json", "library.json", "collections.json", "sessions.json")

        context.contentResolver.openInputStream(sourceUri)?.use { input ->
            ZipInputStream(input).use { zip ->
                var entry = zip.nextEntry
                while (entry != null) {
                    val base = entry.name.replace('\\', '/').trimEnd('/').substringAfterLast('/')
                    if (!entry.isDirectory && base in allowedNames) {
                        val buf = ByteArrayOutputStream()
                        val chunk = ByteArray(8192)
                        var readTotal = 0
                        while (true) {
                            val n = zip.read(chunk)
                            if (n <= 0) break
                            readTotal += n
                            if (readTotal > maxEntryBytes) {
                                throw IllegalArgumentException("Archive entry exceeds safety size limit")
                            }
                            buf.write(chunk, 0, n)
                        }
                        docs[base] = buf.toString(StandardCharsets.UTF_8.name())
                    }
                    zip.closeEntry()
                    entry = zip.nextEntry
                }
            }
        } ?: throw IllegalStateException("Could not open backup archive")

        val manifestStr = docs["manifest.json"]
            ?: throw IllegalArgumentException("Not a valid MLocker export (.zip missing manifest.json)")
        val manifest = json.decodeFromString<ExportManifestDoc>(manifestStr)
        if (manifest.format != "mlocker-export" || manifest.version > 1) {
            throw IllegalArgumentException("Unsupported MLocker export version")
        }

        val libDoc = docs["library.json"]?.let { json.decodeFromString<ExportLibraryDoc>(it) }
            ?: ExportLibraryDoc(emptyList())
        val colDoc = docs["collections.json"]?.let { json.decodeFromString<ExportCollectionsDoc>(it) }
            ?: ExportCollectionsDoc(emptyList())
        val sesDoc = docs["sessions.json"]?.let { json.decodeFromString<ExportSessionsDoc>(it) }
            ?: ExportSessionsDoc(emptyList())

        val dao = db.dao()
        var addedCount = 0
        val refToId = mutableMapOf<String, String>()

        for (item in libDoc.items) {
            val type = MediaType.fromWire(item.mediaType)
            val existing = if (!item.externalId.isNullOrBlank()) {
                dao.getMediaByExternal(type.wire, item.externalId)
            } else {
                dao.getAllMediaOnce().firstOrNull {
                    it.mediaType == type.wire &&
                        DomainValidators.normalizeTitle(it.title) == DomainValidators.normalizeTitle(item.title) &&
                        (item.year == null || it.year == null || it.year == item.year)
                }
            }
            val realId = if (existing != null) {
                existing.id
            } else {
                val created = repository.addOrUpdateMedia(
                    mediaType = type,
                    title = item.title,
                    externalId = item.externalId,
                    externalSource = item.externalSource ?: "manual",
                    posterUrl = item.posterUrl,
                    year = item.year,
                    genres = item.genres,
                    overview = item.overview,
                    status = MediaStatus.fromWire(item.status),
                    rating = item.rating,
                    review = item.review,
                    isFavorite = item.isFavorite,
                    totalEpisodes = item.totalEpisodes,
                    watchedEpisodes = item.watchedEpisodes,
                    totalChapters = item.totalChapters,
                    readChapters = item.readChapters,
                    hoursPlayed = item.hoursPlayed,
                    tags = item.tags,
                )
                addedCount++
                created.id
            }
            refToId[item.ref] = realId

            for (src in item.sources) {
                if (DomainValidators.isValidSourceUrl(src.url)) {
                    repository.addSource(realId, src.name, src.url, SourceType.fromWire(src.sourceType))
                }
            }
        }

        val existingCols = dao.getAllCollectionsOnce().associateBy { it.name.trim().lowercase() }.toMutableMap()
        for (col in colDoc.collections) {
            val key = col.name.trim().lowercase()
            val colId = existingCols[key]?.id ?: repository.createCollection(col.name, col.description).id
            for (member in col.items) {
                val medId = refToId[member.mediaRef] ?: continue
                repository.addItemToCollection(colId, medId)
            }
        }

        for (s in sesDoc.sessions) {
            val medId = refToId[s.mediaRef] ?: continue
            val existingSessions = dao.getSealedSessionsForMedia(medId)
            val startMs = SyncConflictRules.parseIsoToEpochMs(s.startedAt)
            val dup = existingSessions.any { it.startedAtMs == startMs && it.activeSeconds == s.activeSeconds }
            if (!dup) {
                repository.logManualSession(
                    mediaId = medId,
                    durationMinutes = (s.activeSeconds / 60).coerceAtLeast(1),
                    notes = s.notes,
                    progressEnd = s.progressEnd,
                )
            }
        }

        addedCount
    }

    private fun parseStringList(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching { json.decodeFromString<List<String>>(raw) }
            .getOrElse { raw.split(",").map { it.trim() }.filter { it.isNotEmpty() } }
    }
}
