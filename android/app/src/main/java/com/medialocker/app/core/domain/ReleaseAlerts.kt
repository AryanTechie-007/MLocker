package com.medialocker.app.core.domain

import kotlinx.serialization.Serializable
import kotlin.math.abs

@Serializable
data class QuietHoursConfig(
    val enabled: Boolean = false,
    val startHour: Int = 22,
    val endHour: Int = 7,
)

data class ReleaseAlertInput(
    val id: String,
    val title: String,
    val scheduledAtMs: Long,
    val notes: String? = null,
)

data class EvaluatedReleaseAlert(
    val id: String,
    val title: String,
    val scheduledAtMs: Long,
    val notes: String? = null,
    val urgency: String,
    val daysAway: Int,
)

data class DueReleasesEvaluation(
    val suppressedByQuietHours: Boolean,
    val due: List<EvaluatedReleaseAlert>,
    val upcomingSorted: List<EvaluatedReleaseAlert>,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/release-alerts.ts`.
 * Verified against `shared/fixtures/release-alerts-v48.json`.
 */
object ReleaseAlerts {
    const val DAY_MS: Long = 86_400_000L

    fun clampHour(hour: Int): Int = hour.coerceIn(0, 23)

    fun sanitizeQuietHours(config: QuietHoursConfig): QuietHoursConfig = QuietHoursConfig(
        enabled = config.enabled,
        startHour = clampHour(config.startHour),
        endHour = clampHour(config.endHour),
    )

    fun isWithinQuietHours(hour: Int, config: QuietHoursConfig): Boolean {
        val safe = sanitizeQuietHours(config)
        if (!safe.enabled || safe.startHour == safe.endHour) return false
        val h = ((hour % 24) + 24) % 24
        return if (safe.startHour < safe.endHour) {
            h >= safe.startHour && h < safe.endHour
        } else {
            h >= safe.startHour || h < safe.endHour
        }
    }

    private fun utcDayIndex(ms: Long): Long = Math.floorDiv(ms, DAY_MS)

    fun daysUntilRelease(scheduledAtMs: Long, nowMs: Long): Int =
        (utcDayIndex(scheduledAtMs) - utcDayIndex(nowMs)).toInt()

    fun urgencyBucket(scheduledAtMs: Long, nowMs: Long): String {
        val days = daysUntilRelease(scheduledAtMs, nowMs)
        return when {
            days < 0 -> "overdue"
            days == 0 -> "today"
            days <= 7 -> "soon"
            else -> "upcoming"
        }
    }

    fun urgencyLabel(urgency: String, daysAway: Int): String = when (urgency) {
        "overdue" -> "${abs(daysAway)}d ago"
        "today" -> "Today"
        else -> "In ${daysAway}d"
    }

    fun computeSnoozeUntil(nowMs: Long, preset: String): Long {
        val days = when (preset) {
            "1d" -> 1L
            "3d" -> 3L
            else -> 7L
        }
        return nowMs + days * DAY_MS
    }

    fun isSnoozed(id: String, snoozeMap: Map<String, Long>, nowMs: Long): Boolean {
        val until = snoozeMap[id] ?: return false
        return until > nowMs
    }

    fun findDueReleases(
        items: List<ReleaseAlertInput>,
        nowMs: Long,
        dismissedIds: Set<String>,
        snoozeMap: Map<String, Long>,
        quietHours: QuietHoursConfig,
        localHour: Int,
    ): DueReleasesEvaluation {
        val suppressed = isWithinQuietHours(localHour, quietHours)
        val active = items
            .filter { it.id !in dismissedIds && !isSnoozed(it.id, snoozeMap, nowMs) }
            .map { item ->
                EvaluatedReleaseAlert(
                    id = item.id,
                    title = item.title,
                    scheduledAtMs = item.scheduledAtMs,
                    notes = item.notes,
                    urgency = urgencyBucket(item.scheduledAtMs, nowMs),
                    daysAway = daysUntilRelease(item.scheduledAtMs, nowMs),
                )
            }
            .sortedWith(compareBy<EvaluatedReleaseAlert> { it.scheduledAtMs }.thenBy { it.title })

        val due = if (suppressed) emptyList() else active.filter { it.urgency == "overdue" || it.urgency == "today" }
        return DueReleasesEvaluation(
            suppressedByQuietHours = suppressed,
            due = due,
            upcomingSorted = active,
        )
    }
}
