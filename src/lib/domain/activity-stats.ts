/**
 * Pure helpers for tracked-time analytics: per-day totals in the user's own
 * time zone, a GitHub-style calendar heatmap, weekly/monthly totals and
 * streaks. Times are observed active time from sessions, not proof of
 * watching (see AGENTS.md).
 */

export interface SessionTime {
  startedAt: Date;
  activeSeconds: number;
}

/** "YYYY-MM-DD" for an instant, in the given IANA time zone. */
export function localDayKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** True when the runtime knows this IANA time zone. */
export function isValidTimeZone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Seconds per local day. A session counts on the day it started. */
export function secondsByDay(sessions: SessionTime[], timeZone: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessions) {
    if (!(s.activeSeconds > 0)) continue;
    const key = localDayKey(s.startedAt, timeZone);
    out.set(key, (out.get(key) ?? 0) + s.activeSeconds);
  }
  return out;
}

/** Calendar arithmetic on "YYYY-MM-DD" keys (UTC-based, so DST never shifts a day). */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d) + days * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

function weekday(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}

export interface HeatmapDay {
  date: string;
  seconds: number;
  /** 0 = none, 1–4 = increasing activity. */
  level: number;
  /** False for padding days after `today`. */
  inRange: boolean;
}

/** Levels by share of the busiest day, so one huge day doesn't wash the rest out. */
export function activityLevel(seconds: number, maxSeconds: number): number {
  if (seconds <= 0 || maxSeconds <= 0) return 0;
  const ratio = Math.sqrt(seconds / maxSeconds);
  if (ratio > 0.75) return 4;
  if (ratio > 0.5) return 3;
  if (ratio > 0.25) return 2;
  return 1;
}

/**
 * Columns of 7 days (Sunday first) ending with the week that contains
 * `today`, `weeks` columns in total.
 */
export function buildHeatmap(byDay: Map<string, number>, today: string, weeks = 53): HeatmapDay[][] {
  const lastSunday = addDays(today, -weekday(today));
  const firstSunday = addDays(lastSunday, -(weeks - 1) * 7);
  let max = 0;
  for (const [day, secs] of byDay) {
    if (day >= firstSunday && day <= today) max = Math.max(max, secs);
  }
  const columns: HeatmapDay[][] = [];
  for (let w = 0; w < weeks; w++) {
    const column: HeatmapDay[] = [];
    for (let d = 0; d < 7; d++) {
      const date = addDays(firstSunday, w * 7 + d);
      const inRange = date <= today;
      const seconds = inRange ? byDay.get(date) ?? 0 : 0;
      column.push({ date, seconds, level: activityLevel(seconds, max), inRange });
    }
    columns.push(column);
  }
  return columns;
}

export interface PeriodTotal {
  /** Week: the Monday it starts on. Month: "YYYY-MM". */
  period: string;
  seconds: number;
}

/** Totals for the last `count` weeks (Monday-based), oldest first. */
export function weeklyTotals(byDay: Map<string, number>, today: string, count = 12): PeriodTotal[] {
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  const out: PeriodTotal[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = addDays(monday, -i * 7);
    let seconds = 0;
    for (let d = 0; d < 7; d++) seconds += byDay.get(addDays(start, d)) ?? 0;
    out.push({ period: start, seconds });
  }
  return out;
}

/** Totals for the last `count` calendar months, oldest first. */
export function monthlyTotals(byDay: Map<string, number>, today: string, count = 12): PeriodTotal[] {
  const [y, m] = today.split("-").map(Number);
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const date = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push(date.toISOString().slice(0, 7));
  }
  const sums = new Map(months.map((k) => [k, 0]));
  for (const [day, secs] of byDay) {
    const key = day.slice(0, 7);
    if (sums.has(key)) sums.set(key, (sums.get(key) ?? 0) + secs);
  }
  return months.map((period) => ({ period, seconds: sums.get(period) ?? 0 }));
}

export interface Streaks {
  /** Days in a row with activity, ending today (or yesterday, if today has none yet). */
  current: number;
  longest: number;
}

export function streaks(byDay: Map<string, number>, today: string): Streaks {
  const active = [...byDay.entries()].filter(([, s]) => s > 0).map(([d]) => d).sort();
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const day of active) {
    run = prev !== null && addDays(prev, 1) === day ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = day;
  }
  const has = (d: string) => (byDay.get(d) ?? 0) > 0;
  let current = 0;
  let cursor = has(today) ? today : addDays(today, -1);
  while (has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return { current, longest };
}

/** Sum of days from `fromKey` to `toKey` inclusive. */
export function sumBetween(byDay: Map<string, number>, fromKey: string, toKey: string): number {
  let total = 0;
  for (const [day, secs] of byDay) if (day >= fromKey && day <= toKey) total += secs;
  return total;
}
