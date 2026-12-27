package com.medialocker.app.data.tracking

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.medialocker.app.core.domain.AppearanceLogic
import com.medialocker.app.core.domain.DecisionEngine
import com.medialocker.app.core.domain.LocalProfileLogic
import com.medialocker.app.core.domain.MAX_BACKDROP_BYTES
import com.medialocker.app.core.domain.QuietHoursConfig
import com.medialocker.app.core.domain.ReaderTrackingRules
import com.medialocker.app.core.domain.RecommendationFeedbackEntry
import com.medialocker.app.core.domain.ReleaseAlerts
import com.medialocker.app.core.domain.SavedFranchise
import com.medialocker.app.core.domain.SavedFranchiseEntry
import com.medialocker.app.core.domain.SavedSmartCollectionRule
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File

@Serializable
data class ApprovedAppLink(
    val packageName: String,
    val label: String,
    val defaultMediaId: String? = null,
)

@Serializable
data class CustomThemeSpec(
    val bgMainHex: String = "#12131A",
    val bgSubtleHex: String = "#1E212E",
    val accentHex: String = "#E06C9F",
    val textMainHex: String = "#EAEAF2",
    val id: String = "legacy",
    val name: String = "Custom Theme",
    val bgNavHex: String = "#171923",
)

@Serializable
data class AppearancePrefs(
    val backgroundImagePath: String? = null,
    val backgroundImageName: String? = null,
    val mediaKind: String = "image",
    val videoPaused: Boolean = false,
    val tintId: String = "default",
    val customTintHex: String = "#6F217B",
    val frost: Int = 52,
    val tint: Int = 50,
    val saturation: Int = 62,
    val surfaceWash: Int = 55,
    val glassmorphism: Boolean = false,
    val textColorMode: String = "theme",
    val customTextHex: String = "#F8FAFC",
) {
    fun sanitized(): AppearancePrefs = copy(
        mediaKind = AppearanceLogic.sanitizeBackdropMediaKind(mediaKind),
        customTintHex = AppearanceLogic.normalizeHex(customTintHex, "#6F217B"),
        frost = AppearanceLogic.clamp100(frost),
        tint = AppearanceLogic.clamp100(tint),
        saturation = AppearanceLogic.clamp100(saturation),
        surfaceWash = AppearanceLogic.clamp100(surfaceWash),
        textColorMode = AppearanceLogic.sanitizeTextColorMode(textColorMode),
        customTextHex = AppearanceLogic.normalizeHex(customTextHex, "#F8FAFC"),
        backgroundImageName = backgroundImageName?.take(120),
    )
}

@Serializable
data class LocalReleaseAlert(
    val id: String,
    val title: String,
    val scheduledAtMs: Long,
    val notes: String? = null,
    val snoozedUntilMs: Long? = null,
    val dismissed: Boolean = false,
)

data class TrackingSettingsState(
    val readerIdleCutoffSeconds: Int = ReaderTrackingRules.DEFAULT_IDLE_CUTOFF_SECONDS,
    val keepScreenOnInReader: Boolean = true,
    val blockOffDomainRedirects: Boolean = false,
    val achievementsEnabled: Boolean = false,
    val themePaletteId: String = "midnight-amber",
    val customTheme: CustomThemeSpec = CustomThemeSpec(),
    val savedCustomThemes: List<CustomThemeSpec> = emptyList(),
    val appearance: AppearancePrefs = AppearancePrefs(),
    val approvedApps: List<ApprovedAppLink> = emptyList(),
    val recommendationFeedback: List<RecommendationFeedbackEntry> = emptyList(),
    val releaseAlerts: List<LocalReleaseAlert> = emptyList(),
    val quietHours: QuietHoursConfig = QuietHoursConfig(),
    val onboardingDismissed: Boolean = false,
    val franchises: List<SavedFranchise> = emptyList(),
    val smartRules: List<SavedSmartCollectionRule> = emptyList(),
    val appMode: String = LocalProfileLogic.MODE_COMPANION,
    val setupCompleted: Boolean = false,
    val localDisplayName: String = "",
    val localUsername: String = "",
    val hasPinLock: Boolean = false,
)

/**
 * Local-only SharedPreferences + app-private file store for mobile reading,
 * appearance/glassmorphism, custom themes, and usage-tracking settings.
 */
class TrackingPrefsStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("mlocker_tracking_prefs", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }

    private val _state = MutableStateFlow(load())
    val state: StateFlow<TrackingSettingsState> = _state.asStateFlow()

    private fun load(): TrackingSettingsState {
        val cutoff = prefs.getInt(KEY_IDLE_CUTOFF, ReaderTrackingRules.DEFAULT_IDLE_CUTOFF_SECONDS)
            .let { if (it in ReaderTrackingRules.IDLE_CUTOFF_CHOICES) it else ReaderTrackingRules.DEFAULT_IDLE_CUTOFF_SECONDS }
        val keepScreenOn = prefs.getBoolean(KEY_KEEP_SCREEN_ON, true)
        val blockOffDomain = prefs.getBoolean(KEY_BLOCK_OFF_DOMAIN, false)
        val achievementsEnabled = prefs.getBoolean(KEY_ACHIEVEMENTS_ENABLED, false)
        val themePaletteId = prefs.getString(KEY_THEME_PALETTE, "midnight-amber") ?: "midnight-amber"
        val customJson = prefs.getString(KEY_CUSTOM_THEME, null)
        val customTheme = if (!customJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<CustomThemeSpec>(customJson) }.getOrDefault(CustomThemeSpec())
        } else CustomThemeSpec()
        val savedThemesJson = prefs.getString(KEY_SAVED_CUSTOM_THEMES, null)
        val savedThemes = if (!savedThemesJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<List<CustomThemeSpec>>(savedThemesJson) }.getOrDefault(emptyList())
        } else if (themePaletteId == "custom") {
            listOf(customTheme)
        } else emptyList()

        val appearanceJson = prefs.getString(KEY_APPEARANCE, null)
        val rawAppearance = if (!appearanceJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<AppearancePrefs>(appearanceJson) }.getOrDefault(AppearancePrefs())
        } else AppearancePrefs()
        val validBgPath = rawAppearance.backgroundImagePath?.takeIf { File(it).exists() }
        val resolvedKind = if (validBgPath != null) {
            val fromPath = AppearanceLogic.inferBackdropMediaKind(null, validBgPath)
            if (rawAppearance.mediaKind != "image") rawAppearance.mediaKind else fromPath ?: "image"
        } else {
            "image"
        }
        val appearance = rawAppearance.copy(
            backgroundImagePath = validBgPath,
            backgroundImageName = if (validBgPath != null) rawAppearance.backgroundImageName else null,
            mediaKind = resolvedKind,
        ).sanitized()

        val appsJson = prefs.getString(KEY_APPROVED_APPS, null)
        val apps = if (!appsJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<List<ApprovedAppLink>>(appsJson) }.getOrDefault(emptyList())
        } else emptyList()
        val feedbackJson = prefs.getString(KEY_DECISION_FEEDBACK, null)
        val feedback = if (!feedbackJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<List<RecommendationFeedbackEntry>>(feedbackJson) }.getOrDefault(emptyList())
        } else emptyList()
        val alertsJson = prefs.getString(KEY_RELEASE_ALERTS, null)
        val alerts = if (!alertsJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<List<LocalReleaseAlert>>(alertsJson) }.getOrDefault(emptyList())
        } else emptyList()
        val quietJson = prefs.getString(KEY_QUIET_HOURS, null)
        val quietHours = if (!quietJson.isNullOrBlank()) {
            runCatching { ReleaseAlerts.sanitizeQuietHours(json.decodeFromString<QuietHoursConfig>(quietJson)) }
                .getOrDefault(QuietHoursConfig())
        } else QuietHoursConfig()
        val franchisesJson = prefs.getString(KEY_FRANCHISES, null)
        val franchises = if (!franchisesJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<List<SavedFranchise>>(franchisesJson) }.getOrDefault(emptyList())
        } else emptyList()
        val smartJson = prefs.getString(KEY_SMART_RULES, null)
        val smartRules = if (!smartJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<List<SavedSmartCollectionRule>>(smartJson) }.getOrDefault(emptyList())
        } else emptyList()
        return TrackingSettingsState(
            readerIdleCutoffSeconds = cutoff,
            keepScreenOnInReader = keepScreenOn,
            blockOffDomainRedirects = blockOffDomain,
            achievementsEnabled = achievementsEnabled,
            themePaletteId = themePaletteId,
            customTheme = customTheme,
            savedCustomThemes = savedThemes,
            appearance = appearance,
            approvedApps = apps,
            recommendationFeedback = feedback,
            releaseAlerts = alerts,
            quietHours = quietHours,
            onboardingDismissed = prefs.getBoolean(KEY_ONBOARDING_DISMISSED, false),
            franchises = franchises,
            smartRules = smartRules,
            appMode = LocalProfileLogic.sanitizeMode(prefs.getString(KEY_APP_MODE, null)),
            setupCompleted = prefs.getBoolean(KEY_SETUP_COMPLETED, false),
            localDisplayName = prefs.getString(KEY_LOCAL_DISPLAY_NAME, "").orEmpty(),
            localUsername = prefs.getString(KEY_LOCAL_USERNAME, "").orEmpty(),
            hasPinLock = !prefs.getString(KEY_LOCAL_PIN_HASH, null).isNullOrBlank() &&
                !prefs.getString(KEY_LOCAL_PIN_SALT, null).isNullOrBlank(),
        )
    }

    fun setIdleCutoffSeconds(seconds: Int) {
        val safe = if (seconds in ReaderTrackingRules.IDLE_CUTOFF_CHOICES) seconds else ReaderTrackingRules.DEFAULT_IDLE_CUTOFF_SECONDS
        prefs.edit().putInt(KEY_IDLE_CUTOFF, safe).apply()
        _state.value = _state.value.copy(readerIdleCutoffSeconds = safe)
    }

    fun setKeepScreenOn(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_KEEP_SCREEN_ON, enabled).apply()
        _state.value = _state.value.copy(keepScreenOnInReader = enabled)
    }

    fun setBlockOffDomainRedirects(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_BLOCK_OFF_DOMAIN, enabled).apply()
        _state.value = _state.value.copy(blockOffDomainRedirects = enabled)
    }

    fun setAchievementsEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_ACHIEVEMENTS_ENABLED, enabled).apply()
        _state.value = _state.value.copy(achievementsEnabled = enabled)
    }

    fun setThemePaletteId(id: String) {
        val clean = if (id in VALID_THEME_IDS || id.startsWith("custom:")) id else "midnight-amber"
        prefs.edit().putString(KEY_THEME_PALETTE, clean).apply()
        _state.value = _state.value.copy(themePaletteId = clean)
    }

    fun setCustomTheme(spec: CustomThemeSpec) {
        val safe = spec.copy(
            id = spec.id.ifBlank { System.currentTimeMillis().toString() },
            name = spec.name.trim().ifBlank { "Custom Theme" }.take(40),
            bgMainHex = AppearanceLogic.normalizeHex(spec.bgMainHex, "#12131A"),
            bgNavHex = AppearanceLogic.normalizeHex(spec.bgNavHex, "#171923"),
            bgSubtleHex = AppearanceLogic.normalizeHex(spec.bgSubtleHex, "#1E212E"),
            accentHex = AppearanceLogic.normalizeHex(spec.accentHex, "#E06C9F"),
            textMainHex = AppearanceLogic.normalizeHex(spec.textMainHex, "#EAEAF2"),
        )
        val existing = _state.value.savedCustomThemes
        val updated = if (existing.any { it.id == safe.id }) {
            existing.map { if (it.id == safe.id) safe else it }
        } else {
            existing + safe
        }
        val activeId = "custom:${safe.id}"
        prefs.edit()
            .putString(KEY_CUSTOM_THEME, json.encodeToString(safe))
            .putString(KEY_SAVED_CUSTOM_THEMES, json.encodeToString(updated))
            .putString(KEY_THEME_PALETTE, activeId)
            .apply()
        _state.value = _state.value.copy(
            customTheme = safe,
            savedCustomThemes = updated,
            themePaletteId = activeId,
        )
    }

    fun deleteCustomTheme(id: String) {
        val updated = _state.value.savedCustomThemes.filterNot { it.id == id }
        val activeId = if (_state.value.themePaletteId == "custom:$id") "midnight-amber" else _state.value.themePaletteId
        prefs.edit()
            .putString(KEY_SAVED_CUSTOM_THEMES, json.encodeToString(updated))
            .putString(KEY_THEME_PALETTE, activeId)
            .apply()
        _state.value = _state.value.copy(
            savedCustomThemes = updated,
            themePaletteId = activeId,
        )
    }

    fun updateAppearance(transform: (AppearancePrefs) -> AppearancePrefs) {
        val next = transform(_state.value.appearance).sanitized()
        prefs.edit().putString(KEY_APPEARANCE, json.encodeToString(next)).apply()
        _state.value = _state.value.copy(appearance = next)
    }

    suspend fun saveBackgroundImage(uri: Uri, displayName: String?): String = withContext(Dispatchers.IO) {
        val mime = context.contentResolver.getType(uri).orEmpty()
        val kind = AppearanceLogic.inferBackdropMediaKind(mime, displayName)
            ?: throw IllegalArgumentException("Please pick an image, animated GIF, or MP4/WebM video file.")
        val maxBytes = MAX_BACKDROP_BYTES
        val reportedSize = runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else null
            }
        }.getOrNull()
        require(reportedSize == null || reportedSize <= maxBytes) {
            "Background file must be 150 MB or smaller."
        }
        val dir = File(context.filesDir, "appearance")
        dir.mkdirs()
        val ext = AppearanceLogic.backdropExtension(mime, displayName)
        val dest = File(dir, "backdrop.$ext")
        var total = 0L
        val temp = File(dir, "backdrop.tmp")
        try {
            context.contentResolver.openInputStream(uri)?.use { input ->
                temp.outputStream().use { output ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > maxBytes) {
                            error("Background file must be 150 MB or smaller.")
                        }
                        output.write(buf, 0, n)
                    }
                }
            } ?: error("Could not read selected file.")
            require(total > 0L) { "Selected file is empty." }
            // Delete any old backdrop with a different extension only after the new copy succeeds.
            dir.listFiles()?.filter { it.name.startsWith("backdrop.") && it != temp }?.forEach { it.delete() }
            if (!temp.renameTo(dest)) {
                temp.copyTo(dest, overwrite = true)
                temp.delete()
            }
        } catch (t: Throwable) {
            runCatching { temp.delete() }
            throw t
        }
        val safeName = (displayName?.trim().takeUnless { it.isNullOrBlank() } ?: "Saved background").take(120)
        updateAppearance { cur ->
            cur.copy(
                backgroundImagePath = dest.absolutePath,
                backgroundImageName = safeName,
                mediaKind = kind,
                videoPaused = false,
                glassmorphism = true,
                textColorMode = if (cur.textColorMode == "theme") "light" else cur.textColorMode,
            )
        }
        dest.absolutePath
    }

    fun clearBackgroundImage() {
        val dir = File(context.filesDir, "appearance")
        runCatching { dir.deleteRecursively() }
        updateAppearance {
            it.copy(
                backgroundImagePath = null,
                backgroundImageName = null,
                mediaKind = "image",
                videoPaused = false,
            )
        }
    }

    fun resetAppearance() {
        val dir = File(context.filesDir, "appearance")
        runCatching { dir.deleteRecursively() }
        val fresh = AppearancePrefs()
        prefs.edit().putString(KEY_APPEARANCE, json.encodeToString(fresh)).apply()
        _state.value = _state.value.copy(appearance = fresh)
    }

    fun upsertApprovedApp(link: ApprovedAppLink) {
        val cleanPkg = link.packageName.trim()
        if (cleanPkg.isEmpty()) return
        val updated = _state.value.approvedApps.filterNot { it.packageName == cleanPkg } +
            link.copy(packageName = cleanPkg, label = link.label.trim().ifEmpty { cleanPkg })
        saveApps(updated)
    }

    fun removeApprovedApp(packageName: String) {
        val updated = _state.value.approvedApps.filterNot { it.packageName == packageName }
        saveApps(updated)
    }

    private fun saveApps(list: List<ApprovedAppLink>) {
        prefs.edit().putString(KEY_APPROVED_APPS, json.encodeToString(list)).apply()
        _state.value = _state.value.copy(approvedApps = list)
    }

    fun upsertDecisionFeedback(
        id: String?,
        title: String,
        mediaType: String,
        kind: String,
        genres: List<String>,
        snoozeDays: Int = 7,
    ) {
        if (kind !in DecisionEngine.VALID_FEEDBACK_KINDS) return
        val nowMs = System.currentTimeMillis()
        val key = if (kind == "want_shorter" && id.isNullOrBlank() && title.isBlank()) {
            "pref:short"
        } else {
            DecisionEngine.buildFeedbackKey(id, title.ifBlank { "preference" }, mediaType)
        }
        val safeDays = snoozeDays.coerceIn(1, 90)
        val snoozeUntil = if (kind == "not_in_mood") nowMs + safeDays * 86_400_000L else null
        val entry = RecommendationFeedbackEntry(
            key = key,
            title = title.trim().take(200),
            mediaType = mediaType.trim().take(32),
            kind = kind,
            genres = genres.map { it.trim().take(60) }.filter { it.isNotEmpty() }.take(20),
            updatedAtMs = nowMs,
            snoozeUntilMs = snoozeUntil,
        )
        val updated = DecisionEngine.upsertFeedback(_state.value.recommendationFeedback, entry)
        prefs.edit().putString(KEY_DECISION_FEEDBACK, json.encodeToString(updated)).apply()
        _state.value = _state.value.copy(recommendationFeedback = updated)
    }

    fun removeDecisionFeedback(key: String) {
        val updated = _state.value.recommendationFeedback.filterNot { it.key == key }
        prefs.edit().putString(KEY_DECISION_FEEDBACK, json.encodeToString(updated)).apply()
        _state.value = _state.value.copy(recommendationFeedback = updated)
    }

    fun clearDecisionFeedback() {
        prefs.edit().remove(KEY_DECISION_FEEDBACK).apply()
        _state.value = _state.value.copy(recommendationFeedback = emptyList())
    }

    fun addReleaseAlert(title: String, scheduledAtMs: Long, notes: String? = null) {
        val clean = title.trim().take(200)
        if (clean.isEmpty()) return
        val alert = LocalReleaseAlert(
            id = UUID.randomUUID().toString(),
            title = clean,
            scheduledAtMs = scheduledAtMs,
            notes = notes?.trim()?.takeIf { it.isNotEmpty() }?.take(300),
        )
        val updated = (_state.value.releaseAlerts + alert).sortedBy { it.scheduledAtMs }.take(100)
        saveReleaseAlerts(updated)
    }

    fun removeReleaseAlert(id: String) {
        saveReleaseAlerts(_state.value.releaseAlerts.filterNot { it.id == id })
    }

    fun snoozeReleaseAlert(id: String, preset: String) {
        val until = ReleaseAlerts.computeSnoozeUntil(System.currentTimeMillis(), preset)
        val updated = _state.value.releaseAlerts.map { if (it.id == id) it.copy(snoozedUntilMs = until) else it }
        saveReleaseAlerts(updated)
    }

    fun dismissReleaseAlert(id: String) {
        val updated = _state.value.releaseAlerts.map { if (it.id == id) it.copy(dismissed = true) else it }
        saveReleaseAlerts(updated)
    }

    fun resetReleaseAlertFilters() {
        val updated = _state.value.releaseAlerts.map { it.copy(dismissed = false, snoozedUntilMs = null) }
        saveReleaseAlerts(updated)
    }

    fun setQuietHours(config: QuietHoursConfig) {
        val safe = ReleaseAlerts.sanitizeQuietHours(config)
        prefs.edit().putString(KEY_QUIET_HOURS, json.encodeToString(safe)).apply()
        _state.value = _state.value.copy(quietHours = safe)
    }

    fun setOnboardingDismissed(dismissed: Boolean) {
        prefs.edit().putBoolean(KEY_ONBOARDING_DISMISSED, dismissed).apply()
        _state.value = _state.value.copy(onboardingDismissed = dismissed)
    }

    fun addFranchise(name: String) {
        val clean = name.trim().take(200)
        if (clean.isEmpty()) return
        val next = _state.value.franchises + SavedFranchise(id = UUID.randomUUID().toString(), name = clean)
        saveFranchises(next)
    }

    fun deleteFranchise(id: String) {
        saveFranchises(_state.value.franchises.filterNot { it.id == id })
    }

    fun addFranchiseEntry(franchiseId: String, title: String, relationType: String) {
        val clean = title.trim().take(200)
        if (clean.isEmpty()) return
        val next = _state.value.franchises.map { f ->
            if (f.id != franchiseId) f
            else {
                val idx = f.entries.size + 1
                f.copy(
                    entries = f.entries + SavedFranchiseEntry(
                        id = UUID.randomUUID().toString(),
                        title = clean,
                        relationType = relationType,
                        isCanon = relationType != "side_story",
                        chronologicalOrder = idx,
                        releaseOrder = idx,
                        recommendedOrder = idx,
                    )
                )
            }
        }
        saveFranchises(next)
    }

    private fun saveFranchises(list: List<SavedFranchise>) {
        prefs.edit().putString(KEY_FRANCHISES, json.encodeToString(list)).apply()
        _state.value = _state.value.copy(franchises = list)
    }

    fun addSmartRule(rule: SavedSmartCollectionRule) {
        val clean = rule.name.trim().take(120)
        if (clean.isEmpty()) return
        val next = _state.value.smartRules + rule.copy(id = UUID.randomUUID().toString(), name = clean)
        prefs.edit().putString(KEY_SMART_RULES, json.encodeToString(next)).apply()
        _state.value = _state.value.copy(smartRules = next)
    }

    fun deleteSmartRule(id: String) {
        val next = _state.value.smartRules.filterNot { it.id == id }
        prefs.edit().putString(KEY_SMART_RULES, json.encodeToString(next)).apply()
        _state.value = _state.value.copy(smartRules = next)
    }

    fun completeStandaloneSetup(displayName: String, username: String, pin: String?) {
        val cleanName = LocalProfileLogic.sanitizeDisplayName(displayName)
        val cleanUser = LocalProfileLogic.sanitizeUsername(username)
        val editor = prefs.edit()
            .putString(KEY_APP_MODE, LocalProfileLogic.MODE_STANDALONE)
            .putBoolean(KEY_SETUP_COMPLETED, true)
            .putBoolean(KEY_ONBOARDING_DISMISSED, true)
            .putString(KEY_LOCAL_DISPLAY_NAME, cleanName)
            .putString(KEY_LOCAL_USERNAME, cleanUser)
        var hasPin = _state.value.hasPinLock
        if (!pin.isNullOrBlank() && LocalProfileLogic.isValidPin(pin)) {
            val salt = LocalProfileLogic.generateSaltBase64()
            val hash = LocalProfileLogic.hashPinBase64(pin, salt)
            editor.putString(KEY_LOCAL_PIN_SALT, salt).putString(KEY_LOCAL_PIN_HASH, hash)
            hasPin = true
        }
        editor.apply()
        _state.value = _state.value.copy(
            appMode = LocalProfileLogic.MODE_STANDALONE,
            setupCompleted = true,
            onboardingDismissed = true,
            localDisplayName = cleanName,
            localUsername = cleanUser,
            hasPinLock = hasPin,
        )
    }

    fun completeCompanionSetup() {
        prefs.edit()
            .putString(KEY_APP_MODE, LocalProfileLogic.MODE_COMPANION)
            .putBoolean(KEY_SETUP_COMPLETED, true)
            .putBoolean(KEY_ONBOARDING_DISMISSED, true)
            .apply()
        _state.value = _state.value.copy(
            appMode = LocalProfileLogic.MODE_COMPANION,
            setupCompleted = true,
            onboardingDismissed = true,
        )
    }

    fun setAppMode(mode: String) {
        val safe = LocalProfileLogic.sanitizeMode(mode)
        prefs.edit()
            .putString(KEY_APP_MODE, safe)
            .putBoolean(KEY_SETUP_COMPLETED, true)
            .apply()
        _state.value = _state.value.copy(appMode = safe, setupCompleted = true)
    }

    fun updateLocalProfile(displayName: String, username: String) {
        val cleanName = LocalProfileLogic.sanitizeDisplayName(displayName)
        val cleanUser = LocalProfileLogic.sanitizeUsername(username)
        prefs.edit()
            .putString(KEY_LOCAL_DISPLAY_NAME, cleanName)
            .putString(KEY_LOCAL_USERNAME, cleanUser)
            .apply()
        _state.value = _state.value.copy(localDisplayName = cleanName, localUsername = cleanUser)
    }

    fun setLocalPin(pin: String): Boolean {
        if (!LocalProfileLogic.isValidPin(pin)) return false
        val salt = LocalProfileLogic.generateSaltBase64()
        val hash = LocalProfileLogic.hashPinBase64(pin, salt)
        prefs.edit()
            .putString(KEY_LOCAL_PIN_SALT, salt)
            .putString(KEY_LOCAL_PIN_HASH, hash)
            .apply()
        _state.value = _state.value.copy(hasPinLock = true)
        return true
    }

    fun clearLocalPin() {
        prefs.edit()
            .remove(KEY_LOCAL_PIN_SALT)
            .remove(KEY_LOCAL_PIN_HASH)
            .apply()
        _state.value = _state.value.copy(hasPinLock = false)
    }

    fun verifyLocalPin(pin: String): Boolean {
        val salt = prefs.getString(KEY_LOCAL_PIN_SALT, null)
        val hash = prefs.getString(KEY_LOCAL_PIN_HASH, null)
        return LocalProfileLogic.verifyPin(pin, salt, hash)
    }

    private fun saveReleaseAlerts(list: List<LocalReleaseAlert>) {
        prefs.edit().putString(KEY_RELEASE_ALERTS, json.encodeToString(list)).apply()
        _state.value = _state.value.copy(releaseAlerts = list)
    }

    companion object {
        private const val KEY_IDLE_CUTOFF = "reader_idle_cutoff_seconds"
        private const val KEY_KEEP_SCREEN_ON = "keep_screen_on_in_reader"
        private const val KEY_BLOCK_OFF_DOMAIN = "block_off_domain_redirects"
        private const val KEY_ACHIEVEMENTS_ENABLED = "achievements_enabled"
        private const val KEY_THEME_PALETTE = "theme_palette_id"
        private const val KEY_CUSTOM_THEME = "custom_theme_spec"
        private const val KEY_SAVED_CUSTOM_THEMES = "saved_custom_themes"
        private const val KEY_APPEARANCE = "appearance_prefs"
        private const val KEY_APPROVED_APPS = "approved_usage_apps"
        private const val KEY_DECISION_FEEDBACK = "decision_feedback"
        private const val KEY_RELEASE_ALERTS = "release_alerts"
        private const val KEY_QUIET_HOURS = "quiet_hours"
        private const val KEY_ONBOARDING_DISMISSED = "onboarding_dismissed"
        private const val KEY_FRANCHISES = "franchises_v53"
        private const val KEY_SMART_RULES = "smart_rules_v54"
        private const val KEY_APP_MODE = "app_mode_v57"
        private const val KEY_SETUP_COMPLETED = "setup_completed_v57"
        private const val KEY_LOCAL_DISPLAY_NAME = "local_display_name_v57"
        private const val KEY_LOCAL_USERNAME = "local_username_v57"
        private const val KEY_LOCAL_PIN_SALT = "local_pin_salt_v57"
        private const val KEY_LOCAL_PIN_HASH = "local_pin_hash_v57"
        private val VALID_THEME_IDS = setOf(
            "midnight-amber",
            "obsidian-blue",
            "forest-noir",
            "burgundy-cinema",
            "graphite-minimal",
            "custom",
        )
    }
}
