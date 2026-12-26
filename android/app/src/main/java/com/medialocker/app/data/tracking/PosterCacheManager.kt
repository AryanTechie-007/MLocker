package com.medialocker.app.data.tracking

import android.content.Context
import coil.Coil
import coil.annotation.ExperimentalCoilApi
import coil.request.CachePolicy
import coil.request.ImageRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import java.io.File

data class PosterCacheStats(
    val totalFiles: Int = 0,
    val totalBytes: Long = 0L,
    val libraryFiles: Int = 0,
    val libraryBytes: Long = 0L,
    val otherFiles: Int = 0,
    val otherBytes: Long = 0L,
)

data class PosterCacheClearResult(
    val removedFiles: Int = 0,
    val preservedFiles: Int = 0,
    val freedBytes: Long = 0L,
)

/**
 * Manages Coil's local poster disk cache: stats, immediate warming, clear all,
 * and selective clear (all except current library posters) using Coil's public DiskCache API.
 */
object PosterCacheManager {
    @OptIn(ExperimentalCoilApi::class)
    suspend fun getStats(context: Context, libraryUrls: List<String>): PosterCacheStats =
        withContext(Dispatchers.IO) {
            val loader = Coil.imageLoader(context)
            val diskCache = loader.diskCache ?: return@withContext PosterCacheStats()
            val dir = File(diskCache.directory.toString())
            val dataFilesCount = if (dir.exists()) {
                dir.listFiles()?.count { it.isFile && it.name.endsWith(".1") } ?: 0
            } else 0
            val totalBytes = diskCache.size.coerceAtLeast(0L)

            val uniqueLib = libraryUrls.map { it.trim() }.filter { it.startsWith("http") }.distinct()
            var libFiles = 0
            var libBytes = 0L
            for (url in uniqueLib) {
                diskCache.openSnapshot(url)?.use { snap ->
                    libFiles++
                    val dataLen = File(snap.data.toString()).length()
                    val metaLen = File(snap.metadata.toString()).length()
                    libBytes += (dataLen + metaLen).coerceAtLeast(0L)
                }
            }
            val safeTotalFiles = maxOf(dataFilesCount, libFiles)
            PosterCacheStats(
                totalFiles = safeTotalFiles,
                totalBytes = totalBytes,
                libraryFiles = libFiles,
                libraryBytes = libBytes.coerceAtMost(totalBytes),
                otherFiles = (safeTotalFiles - libFiles).coerceAtLeast(0),
                otherBytes = (totalBytes - libBytes).coerceAtLeast(0L),
            )
        }

    suspend fun warmAll(context: Context, libraryUrls: List<String>): Int =
        withContext(Dispatchers.IO) {
            val loader = Coil.imageLoader(context)
            val unique = libraryUrls.map { it.trim() }.filter { it.startsWith("http") }.distinct()
            val gate = Semaphore(6)
            coroutineScope {
                unique.map { url ->
                    async {
                        gate.withPermit {
                            val req = ImageRequest.Builder(context)
                                .data(url)
                                .memoryCachePolicy(CachePolicy.DISABLED)
                                .diskCachePolicy(CachePolicy.ENABLED)
                                .build()
                            runCatching { loader.execute(req) }.isSuccess
                        }
                    }
                }.awaitAll().count { it }
            }
        }

    @OptIn(ExperimentalCoilApi::class)
    suspend fun clearAll(context: Context): PosterCacheClearResult =
        withContext(Dispatchers.IO) {
            val loader = Coil.imageLoader(context)
            val before = getStats(context, emptyList())
            loader.memoryCache?.clear()
            loader.diskCache?.clear()
            PosterCacheClearResult(
                removedFiles = before.totalFiles,
                preservedFiles = 0,
                freedBytes = before.totalBytes,
            )
        }

    @OptIn(ExperimentalCoilApi::class)
    suspend fun clearNonLibrary(context: Context, libraryUrls: List<String>): PosterCacheClearResult =
        withContext(Dispatchers.IO) {
            val loader = Coil.imageLoader(context)
            val diskCache = loader.diskCache ?: return@withContext PosterCacheClearResult()
            val before = getStats(context, libraryUrls)
            val uniqueLib = libraryUrls.map { it.trim() }.filter { it.startsWith("http") }.distinct()

            val tempDir = File(context.cacheDir, "mlocker_poster_preserve_${System.currentTimeMillis()}")
            tempDir.mkdirs()
            data class SavedEntry(val url: String, val metaFile: File, val dataFile: File)
            val saved = mutableListOf<SavedEntry>()

            try {
                uniqueLib.forEachIndexed { idx, url ->
                    diskCache.openSnapshot(url)?.use { snap ->
                        val srcMeta = File(snap.metadata.toString())
                        val srcData = File(snap.data.toString())
                        if (srcData.exists()) {
                            val dstMeta = File(tempDir, "$idx.meta")
                            val dstData = File(tempDir, "$idx.data")
                            if (srcMeta.exists()) srcMeta.copyTo(dstMeta, overwrite = true)
                            else dstMeta.writeBytes(ByteArray(0))
                            srcData.copyTo(dstData, overwrite = true)
                            saved.add(SavedEntry(url, dstMeta, dstData))
                        }
                    }
                }

                loader.memoryCache?.clear()
                diskCache.clear()

                for (entry in saved) {
                    val editor = diskCache.openEditor(entry.url) ?: continue
                    try {
                        File(editor.metadata.toString()).outputStream().use { out ->
                            entry.metaFile.inputStream().use { it.copyTo(out) }
                        }
                        File(editor.data.toString()).outputStream().use { out ->
                            entry.dataFile.inputStream().use { it.copyTo(out) }
                        }
                        editor.commit()
                    } catch (_: Throwable) {
                        editor.abort()
                    }
                }
            } finally {
                runCatching { tempDir.deleteRecursively() }
            }

            PosterCacheClearResult(
                removedFiles = (before.totalFiles - saved.size).coerceAtLeast(0),
                preservedFiles = saved.size,
                freedBytes = before.otherBytes,
            )
        }
}
