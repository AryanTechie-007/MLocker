/**
 * Pure-domain release alert scheduling, quiet-hours suppression, snooze, and
 * urgency bucketing logic shared with Android (ReleaseAlerts.kt).
 */

export const DAY_MS = 86_400_000;

export type AlertUrgency = "overdue" | "today" | "soon" | "upcoming";
export type SnoozePreset = "1d" | "3d" | "7d";

export interface QuietHoursConfig {
  enabled: boolean;
  /** 0..23 inclusive local hour. */
  startHour: number;
  /** 0..23 exclusive local hour. */
  endHour: number;
}

export const DEFAULT_QUIET_HOURS: QuietHoursConfig = {
  enabled: false,
  startHour: 22,
  endHour: 7,
};

export interface ReleaseAlertInput {
  id: string;
  title: string;
  scheduledAtMs: number;
  notes?: string | null;
}

export interface EvaluatedReleaseAlert extends ReleaseAlertInput {
  urgency: AlertUrgency;
  daysAway: number;
}

export interface DueReleasesEvaluation {
  suppressedByQuietHours: boolean;
  due: EvaluatedReleaseAlert[];
  upcomingSorted: EvaluatedReleaseAlert[];
}

export function clampHour(hour: number, fallback = 0): number {
  if (!Number.isFinite(hour)) return fallback;
  const rounded = Math.trunc(hour);
  if (rounded < 0) return 0;
  if (rounded > 23) return 23;
  return rounded;
}

export function sanitizeQuietHours(config: Partial<QuietHoursConfig> | null | undefined): QuietHoursConfig {
  if (!config) return { ...DEFAULT_QUIET_HOURS };
  return {
    enabled: Boolean(config.enabled),
    startHour: clampHour(config.startHour ?? DEFAULT_QUIET_HOURS.startHour, DEFAULT_QUIET_HOURS.startHour),
    endHour: clampHour(config.endHour ?? DEFAULT_QUIET_HOURS.endHour, DEFAULT_QUIET_HOURS.endHour),
  };
}

/**
 * Returns true when `hour` falls inside `[startHour, endHour)` (wrapping across
 * midnight when `startHour > endHour`). Equal start and end disables the window.
 */
export function isWithinQuietHours(hour: number, config: QuietHoursConfig): boolean {
  const safe = sanitizeQuietHours(config);
  if (!safe.enabled || safe.startHour === safe.endHour) return false;
  const h = ((Math.trunc(hour) % 24) + 24) % 24;
  if (safe.startHour < safe.endHour) {
    return h >= safe.startHour && h < safe.endHour;
  }
  return h >= safe.startHour || h < safe.endHour;
}

function utcDayIndex(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

export function daysUntilRelease(scheduledAtMs: number, nowMs: number): number {
  return utcDayIndex(scheduledAtMs) - utcDayIndex(nowMs);
}

export function urgencyBucket(scheduledAtMs: number, nowMs: number): AlertUrgency {
  const days = daysUntilRelease(scheduledAtMs, nowMs);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days <= 7) return "soon";
  return "upcoming";
}

export function urgencyLabel(urgency: AlertUrgency, daysAway: number): string {
  switch (urgency) {
    case "overdue":
      return `${Math.abs(daysAway)}d ago`;
    case "today":
      return "Today";
    case "soon":
      return `In ${daysAway}d`;
    case "upcoming":
      return `In ${daysAway}d`;
  }
}

export function computeSnoozeUntil(nowMs: number, preset: SnoozePreset): number {
  const days = preset === "1d" ? 1 : preset === "3d" ? 3 : 7;
  return nowMs + days * DAY_MS;
}

export function isSnoozed(id: string, snoozeMap: Readonly<Record<string, number>>, nowMs: number): boolean {
  const until = snoozeMap[id];
  return typeof until === "number" && Number.isFinite(until) && until > nowMs;
}

export function findDueReleases(
  items: readonly ReleaseAlertInput[],
  nowMs: number,
  dismissedIds: Iterable<string>,
  snoozeMap: Readonly<Record<string, number>>,
  quietHours: QuietHoursConfig,
  localHour: number
): DueReleasesEvaluation {
  const dismissed = new Set(dismissedIds);
  const suppressedByQuietHours = isWithinQuietHours(localHour, quietHours);

  const active: EvaluatedReleaseAlert[] = items
    .filter((item) => !dismissed.has(item.id) && !isSnoozed(item.id, snoozeMap, nowMs))
    .map((item) => ({
      ...item,
      daysAway: daysUntilRelease(item.scheduledAtMs, nowMs),
      urgency: urgencyBucket(item.scheduledAtMs, nowMs),
    }))
    .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs || a.title.localeCompare(b.title));

  const due = suppressedByQuietHours
    ? []
    : active.filter((item) => item.urgency === "overdue" || item.urgency === "today");

  return {
    suppressedByQuietHours,
    due,
    upcomingSorted: active,
  };
}
