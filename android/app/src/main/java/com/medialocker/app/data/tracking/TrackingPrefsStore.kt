package com.medialocker.app.data.tracking

import android.content.Context
import com.medialocker.app.core.domain.ReaderTrackingRules
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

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
)

data class TrackingSettingsState(
    val readerIdleCutoffSeconds: Int = ReaderTrackingRules.DEFAULT_IDLE_CUTOFF_SECONDS,
    val keepScreenOnInReader: Boolean = true,
    val blockOffDomainRedirects: Boolean = false,
    val achievementsEnabled: Boolean = false,
    val themePaletteId: String = "midnight-amber",
    val customTheme: CustomThemeSpec = CustomThemeSpec(),
    val approvedApps: List<ApprovedAppLink> = emptyList(),
)

/**
 * Local-only SharedPreferences store for mobile reading & usage-tracking settings.
 */
class TrackingPrefsStore(context: Context) {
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
        val appsJson = prefs.getString(KEY_APPROVED_APPS, null)
        val apps = if (!appsJson.isNullOrBlank()) {
            runCatching { json.decodeFromString<List<ApprovedAppLink>>(appsJson) }.getOrDefault(emptyList())
        } else emptyList()
        return TrackingSettingsState(
            readerIdleCutoffSeconds = cutoff,
            keepScreenOnInReader = keepScreenOn,
            blockOffDomainRedirects = blockOffDomain,
            achievementsEnabled = achievementsEnabled,
            themePaletteId = themePaletteId,
            customTheme = customTheme,
            approvedApps = apps,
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
        val clean = if (id in VALID_THEME_IDS) id else "midnight-amber"
        prefs.edit().putString(KEY_THEME_PALETTE, clean).apply()
        _state.value = _state.value.copy(themePaletteId = clean)
    }

    fun setCustomTheme(spec: CustomThemeSpec) {
        prefs.edit()
            .putString(KEY_CUSTOM_THEME, json.encodeToString(spec))
            .putString(KEY_THEME_PALETTE, "custom")
            .apply()
        _state.value = _state.value.copy(customTheme = spec, themePaletteId = "custom")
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

    companion object {
        private const val KEY_IDLE_CUTOFF = "reader_idle_cutoff_seconds"
        private const val KEY_KEEP_SCREEN_ON = "keep_screen_on_in_reader"
        private const val KEY_BLOCK_OFF_DOMAIN = "block_off_domain_redirects"
        private const val KEY_ACHIEVEMENTS_ENABLED = "achievements_enabled"
        private const val KEY_THEME_PALETTE = "theme_palette_id"
        private const val KEY_CUSTOM_THEME = "custom_theme_spec"
        private const val KEY_APPROVED_APPS = "approved_usage_apps"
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
