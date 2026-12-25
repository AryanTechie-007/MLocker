package com.medialocker.app.data.update

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import com.medialocker.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

data class AndroidReleaseInfo(
    val version: String,
    val tagName: String,
    val apkUrl: String,
    val releaseNotes: String,
    val htmlUrl: String,
)

sealed interface UpdateCheckResult {
    data object UpToDate : UpdateCheckResult
    data class Available(val release: AndroidReleaseInfo) : UpdateCheckResult
    data class Error(val message: String) : UpdateCheckResult
}

/**
 * Checks GitHub Releases for a newer MLocker Android APK and hands off
 * installation to Android's system package installer via FileProvider.
 */
object AndroidUpdateChecker {
    private const val LATEST_RELEASE_URL =
        "https://api.github.com/repos/AryanTechie-007/MLocker/releases/latest"

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .build()
    }

    internal fun compareVersions(a: String, b: String): Int {
        val cleanA = a.removePrefix("v").trim().split(".", "-", "+").take(3).map { it.toIntOrNull() ?: 0 }
        val cleanB = b.removePrefix("v").trim().split(".", "-", "+").take(3).map { it.toIntOrNull() ?: 0 }
        for (i in 0 until 3) {
            val av = cleanA.getOrElse(i) { 0 }
            val bv = cleanB.getOrElse(i) { 0 }
            if (av != bv) return av.compareTo(bv)
        }
        return 0
    }

    suspend fun checkLatest(currentVersion: String = BuildConfig.VERSION_NAME): UpdateCheckResult =
        withContext(Dispatchers.IO) {
            try {
                val req = Request.Builder()
                    .url(LATEST_RELEASE_URL)
                    .header("Accept", "application/vnd.github+json")
                    .header("User-Agent", "MLocker-Android/${BuildConfig.VERSION_NAME}")
                    .build()
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        return@withContext UpdateCheckResult.Error("GitHub returned HTTP ${resp.code}")
                    }
                    val bodyStr = resp.body?.string().orEmpty()
                    val json = JSONObject(bodyStr)
                    val tag = json.optString("tag_name", "").trim()
                    val remoteVer = tag.removePrefix("v").trim()
                    if (remoteVer.isBlank()) {
                        return@withContext UpdateCheckResult.Error("Release version missing")
                    }
                    if (compareVersions(remoteVer, currentVersion) <= 0) {
                        return@withContext UpdateCheckResult.UpToDate
                    }
                    val assets = json.optJSONArray("assets")
                    var apkUrl = ""
                    if (assets != null) {
                        for (i in 0 until assets.length()) {
                            val asset = assets.optJSONObject(i) ?: continue
                            val name = asset.optString("name", "")
                            if (name.endsWith(".apk", ignoreCase = true)) {
                                apkUrl = asset.optString("browser_download_url", "")
                                break
                            }
                        }
                    }
                    if (apkUrl.isBlank() || !apkUrl.startsWith("https://")) {
                        return@withContext UpdateCheckResult.Error("No APK asset found in $tag")
                    }
                    UpdateCheckResult.Available(
                        AndroidReleaseInfo(
                            version = remoteVer,
                            tagName = tag,
                            apkUrl = apkUrl,
                            releaseNotes = json.optString("body", "").take(600),
                            htmlUrl = json.optString("html_url", "https://github.com/AryanTechie-007/MLocker/releases/latest"),
                        )
                    )
                }
            } catch (e: Exception) {
                UpdateCheckResult.Error(e.message ?: "Could not check for updates")
            }
        }

    suspend fun downloadAndInstall(
        context: Context,
        release: AndroidReleaseInfo,
        onProgress: (Int) -> Unit = {},
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            if (!release.apkUrl.startsWith("https://")) {
                return@withContext Result.failure(IllegalArgumentException("Only HTTPS APK downloads are allowed"))
            }
            val dir = File(context.cacheDir, "updates").apply { mkdirs() }
            val safeName = "mlocker-${release.version.replace(Regex("[^0-9A-Za-z._-]"), "")}.apk"
            val outFile = File(dir, safeName)

            val req = Request.Builder()
                .url(release.apkUrl)
                .header("User-Agent", "MLocker-Android/${BuildConfig.VERSION_NAME}")
                .build()

            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("Download failed (HTTP ${resp.code})"))
                }
                val body = resp.body ?: return@withContext Result.failure(IllegalStateException("Empty APK response"))
                val total = body.contentLength()
                var downloaded = 0L
                outFile.outputStream().use { output ->
                    body.byteStream().use { input ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            downloaded += read
                            if (total > 0) {
                                val pct = ((downloaded * 100L) / total).toInt().coerceIn(0, 100)
                                withContext(Dispatchers.Main) { onProgress(pct) }
                            }
                        }
                    }
                }
            }

            withContext(Dispatchers.Main) {
                val apkUri = FileProvider.getUriForFile(
                    context,
                    "${context.packageName}.fileprovider",
                    outFile,
                )
                val installIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(apkUri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(installIntent)
            }
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
