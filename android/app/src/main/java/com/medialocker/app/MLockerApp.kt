package com.medialocker.app

import android.app.Application
import android.os.Build
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.decode.GifDecoder
import coil.decode.ImageDecoderDecoder
import coil.disk.DiskCache
import coil.memory.MemoryCache
import com.medialocker.app.core.crypto.SyncCredentialStore
import com.medialocker.app.core.network.LanDiscoveryManager
import com.medialocker.app.data.backup.ZipBackupManager
import com.medialocker.app.data.db.MLockerDatabase
import com.medialocker.app.data.db.MediaRepository
import com.medialocker.app.data.search.PublicSearchService
import com.medialocker.app.data.sync.SyncCoordinator
import com.medialocker.app.data.tracking.TrackingPrefsStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class MLockerApp : Application(), ImageLoaderFactory {
    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .memoryCache {
                MemoryCache.Builder(this)
                    .maxSizePercent(0.25)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(cacheDir.resolve("posters"))
                    .maxSizeBytes(150L * 1024L * 1024L)
                    .build()
            }
            .components {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    add(ImageDecoderDecoder.Factory())
                } else {
                    add(GifDecoder.Factory())
                }
            }
            .respectCacheHeaders(false)
            .crossfade(true)
            .build()
    }
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    lateinit var database: MLockerDatabase
        private set
    lateinit var credentialStore: SyncCredentialStore
        private set
    lateinit var repository: MediaRepository
        private set
    lateinit var discoveryManager: LanDiscoveryManager
        private set
    lateinit var syncCoordinator: SyncCoordinator
        private set
    lateinit var searchService: PublicSearchService
        private set
    lateinit var backupManager: ZipBackupManager
        private set
    lateinit var trackingPrefs: TrackingPrefsStore
        private set

    override fun onCreate() {
        super.onCreate()
        database = MLockerDatabase.getInstance(this)
        credentialStore = SyncCredentialStore(this)
        discoveryManager = LanDiscoveryManager(this)
        searchService = PublicSearchService()
        trackingPrefs = TrackingPrefsStore(this)

        repository = MediaRepository(
            db = database,
            onLocalChange = {
                if (::syncCoordinator.isInitialized) {
                    syncCoordinator.scheduleImmediateSyncSoon()
                }
            },
        )
        syncCoordinator = SyncCoordinator(
            context = this,
            credentialStore = credentialStore,
            repository = repository,
            discoveryManager = discoveryManager,
        )
        backupManager = ZipBackupManager(this, database, repository)

        // Seal any orphaned active/paused sessions left behind by a crash or OS kill,
        // and prefetch library posters into the local 150 MB Coil cache for offline viewing.
        appScope.launch {
            runCatching { repository.recoverOrphanedSessions() }
            runCatching {
                val loader = coil.Coil.imageLoader(this@MLockerApp)
                val urls = database.dao().getAllMediaOnce()
                    .mapNotNull { it.posterUrl?.takeIf { u -> u.startsWith("http") } }
                    .distinct()
                for (url in urls) {
                    val req = coil.request.ImageRequest.Builder(this@MLockerApp)
                        .data(url)
                        .memoryCachePolicy(coil.request.CachePolicy.DISABLED)
                        .diskCachePolicy(coil.request.CachePolicy.ENABLED)
                        .build()
                    loader.enqueue(req)
                }
            }
        }
    }
}
