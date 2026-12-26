package com.medialocker.app.core.domain

import java.net.URI

/**
 * Pure domain rules for mobile reading & tracking (Options 1, 2, 3, and 4).
 * Zero Android framework imports so everything is unit-testable on the JVM.
 */
object ReaderTrackingRules {
    const val DEFAULT_IDLE_CUTOFF_SECONDS = 90
    val IDLE_CUTOFF_CHOICES = listOf(60, 90, 120)

    private val URL_EXTRACT_REGEX = Regex("""https?://[^\s<>"'()\[\]{}]+""", RegexOption.IGNORE_CASE)

    /**
     * Completed and dropped titles must never be automatically tracked.
     */
    fun isTrackableMediaStatus(status: String?): Boolean {
        val norm = status?.trim()?.lowercase().orEmpty()
        return norm != "completed" && norm != "dropped"
    }

    /**
     * Strict protocol check for the hardened in-app WebView and Share-to-MLocker.
     * Blocks javascript:, file:, content:, data:, intent:, market:, etc.
     */
    fun isAllowedReaderUrl(rawUrl: String?): Boolean = DomainValidators.isValidSourceUrl(rawUrl)

    /**
     * Matches exact registered domain or legitimate subdomain (e.g. m.mangadex.org
     * matches mangadex.org), while rejecting lookalikes like evil-mangadex.org.
     */
    fun isSameRegisteredDomain(currentUrl: String?, registeredDomain: String?): Boolean {
        if (currentUrl.isNullOrBlank() || registeredDomain.isNullOrBlank()) return false
        if (!isAllowedReaderUrl(currentUrl)) return false
        val currentHost = DomainValidators.extractNormalizedDomain(currentUrl)
        val expected = registeredDomain.trim().lowercase().removePrefix("www.")
        if (currentHost.isEmpty() || expected.isEmpty()) return false
        return currentHost == expected || currentHost.endsWith(".$expected")
    }

    /**
     * Extracts the first safe http/https URL from an Android ACTION_SEND text payload.
     */
    fun extractSharedHttpUrl(rawText: String?): String? {
        if (rawText.isNullOrBlank()) return null
        val match = URL_EXTRACT_REGEX.find(rawText.trim())?.value ?: return null
        val cleaned = match.trimEnd('.', ',', ';', '!', '?', ')')
        return cleaned.takeIf { isAllowedReaderUrl(it) }
    }

    /**
     * Determines whether an active reading session should credit time for a pulse.
     */
    fun shouldCreditReaderPulse(
        appInForeground: Boolean,
        isScreenInteractive: Boolean,
        onRegisteredDomain: Boolean,
        userPaused: Boolean,
        nowMs: Long,
        lastInteractionMs: Long,
        idleCutoffSeconds: Int = DEFAULT_IDLE_CUTOFF_SECONDS,
    ): Boolean {
        if (userPaused || !appInForeground || !isScreenInteractive || !onRegisteredDomain) {
            return false
        }
        val safeCutoffMs = idleCutoffSeconds.coerceIn(30, 600) * 1000L
        return (nowMs - lastInteractionMs) <= safeCutoffMs
    }

    /**
     * Determines whether an opt-in App Usage (UsageStatsManager) session should credit time.
     */
    fun isApprovedPackageActive(
        foregroundPackage: String?,
        approvedPackages: Set<String>,
        isScreenInteractive: Boolean,
        userPaused: Boolean,
    ): Boolean {
        if (userPaused || !isScreenInteractive || foregroundPackage.isNullOrBlank()) return false
        return approvedPackages.contains(foregroundPackage.trim())
    }

    /**
     * Normalizes a URL for safe display (origin + short path without fragments).
     */
    fun formatDisplayUrl(rawUrl: String): String {
        return try {
            val uri = URI(rawUrl.trim())
            val host = uri.host?.lowercase()?.removePrefix("www.").orEmpty()
            val path = uri.rawPath.orEmpty().ifEmpty { "/" }
            val shortPath = if (path.length > 36) path.take(35) + "…" else path
            "$host$shortPath"
        } catch (_: Exception) {
            rawUrl.take(48)
        }
    }

    /**
     * Curated list of popular legal/community manga & reading Android packages
     * shown as optional suggestions in Usage Tracking settings (user must opt in).
     */
    data class KnownReaderApp(val packageName: String, val label: String)

    val KNOWN_READER_APPS: List<KnownReaderApp> = listOf(
        KnownReaderApp("jp.co.shueisha.mangaplus", "MANGA Plus"),
        KnownReaderApp("com.naver.linewebtoon", "WEBTOON"),
        KnownReaderApp("com.viz.wsj.android", "Shonen Jump"),
        KnownReaderApp("com.viz.manga.android", "VIZ Manga"),
        KnownReaderApp("app.mihon", "Mihon"),
        KnownReaderApp("eu.kanade.tachiyomi", "Tachiyomi"),
        KnownReaderApp("org.koitharu.kotatsu", "Kotatsu"),
        KnownReaderApp("com.amazon.kindle", "Kindle"),
        KnownReaderApp("com.kobobooks.android", "Kobo Books"),
        KnownReaderApp("com.google.android.apps.books", "Google Play Books"),
        KnownReaderApp("com.brave.browser", "Brave"),
        KnownReaderApp("org.mozilla.firefox", "Firefox"),
    )
}

/**
 * Pure state machine helper tracking the user's last touch/scroll interaction
 * inside the in-app WebView reader.
 */
class ReaderIdleTracker(
    initialNowMs: Long,
    var idleCutoffSeconds: Int = ReaderTrackingRules.DEFAULT_IDLE_CUTOFF_SECONDS,
) {
    var lastInteractionMs: Long = initialNowMs
        private set

    fun recordInteraction(nowMs: Long) {
        if (nowMs >= lastInteractionMs) {
            lastInteractionMs = nowMs
        }
    }

    fun isIdle(nowMs: Long): Boolean {
        val safeCutoffMs = idleCutoffSeconds.coerceIn(30, 600) * 1000L
        return (nowMs - lastInteractionMs) > safeCutoffMs
    }

    fun secondsSinceInteraction(nowMs: Long): Long {
        return ((nowMs - lastInteractionMs).coerceAtLeast(0L)) / 1000L
    }
}
