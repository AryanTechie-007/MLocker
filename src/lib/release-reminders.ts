"use client";

import {
  computeSnoozeUntil,
  DEFAULT_QUIET_HOURS,
  sanitizeQuietHours,
  type QuietHoursConfig,
  type SnoozePreset,
} from "@/lib/domain/release-alerts";

/**
 * Release reminders are per device: notifications belong to the browser or
 * desktop app showing them, so preferences, snoozes, dismissed alerts, and the
 * "already told you" list live in localStorage rather than in the account.
 */
const ENABLED_KEY = "mlocker.reminders.enabled";
const SEEN_KEY = "mlocker.reminders.seen";
const QUIET_HOURS_KEY = "mlocker.reminders.quietHours";
const SNOOZE_KEY = "mlocker.reminders.snoozed";
const DISMISSED_KEY = "mlocker.reminders.dismissed";
const MAX_SEEN = 200;
export const REMINDERS_EVENT = "mlocker:reminders-changed";

function notifyChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(REMINDERS_EVENT));
  }
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function notificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function remindersEnabled(): boolean {
  return storage()?.getItem(ENABLED_KEY) === "1" && notificationsSupported() && Notification.permission === "granted";
}

/** Turns reminders on (asking for notification permission) or off. Returns the new state. */
export async function setRemindersEnabled(enabled: boolean): Promise<boolean> {
  const store = storage();
  if (!store) return false;
  if (enabled) {
    if (!notificationsSupported()) return false;
    const permission =
      Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") {
      store.removeItem(ENABLED_KEY);
      notifyChanged();
      return false;
    }
    store.setItem(ENABLED_KEY, "1");
  } else {
    store.removeItem(ENABLED_KEY);
  }
  notifyChanged();
  return enabled;
}

export function readQuietHoursRaw(): string {
  return storage()?.getItem(QUIET_HOURS_KEY) || "";
}

export function readQuietHours(): QuietHoursConfig {
  try {
    const raw = storage()?.getItem(QUIET_HOURS_KEY);
    if (!raw) return { ...DEFAULT_QUIET_HOURS };
    return sanitizeQuietHours(JSON.parse(raw) as Partial<QuietHoursConfig>);
  } catch {
    return { ...DEFAULT_QUIET_HOURS };
  }
}

export function saveQuietHours(next: Partial<QuietHoursConfig>): QuietHoursConfig {
  const safe = sanitizeQuietHours(next);
  storage()?.setItem(QUIET_HOURS_KEY, JSON.stringify(safe));
  notifyChanged();
  return safe;
}

export function readSnoozesRaw(): string {
  return storage()?.getItem(SNOOZE_KEY) || "{}";
}

export function readSnoozes(nowMs: number = Date.now()): Record<string, number> {
  try {
    const parsed = JSON.parse(storage()?.getItem(SNOOZE_KEY) || "{}");
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === "number" && Number.isFinite(val) && val > nowMs) {
        out[key] = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function snoozeAlert(id: string, preset: SnoozePreset, nowMs: number = Date.now()): void {
  const store = storage();
  if (!store || !id) return;
  const next = readSnoozes(nowMs);
  next[id] = computeSnoozeUntil(nowMs, preset);
  store.setItem(SNOOZE_KEY, JSON.stringify(next));
  notifyChanged();
}

export function clearAlertFilters(): void {
  const store = storage();
  if (!store) return;
  store.removeItem(SNOOZE_KEY);
  store.removeItem(DISMISSED_KEY);
  notifyChanged();
}

export function readDismissedRaw(): string {
  return storage()?.getItem(DISMISSED_KEY) || "[]";
}

export function readDismissedAlerts(): string[] {
  try {
    const parsed = JSON.parse(storage()?.getItem(DISMISSED_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

export function dismissAlert(id: string): void {
  const store = storage();
  if (!store || !id) return;
  const next = Array.from(new Set([...readDismissedAlerts(), id])).slice(-MAX_SEEN);
  store.setItem(DISMISSED_KEY, JSON.stringify(next));
  notifyChanged();
}

export function readSeen(): string[] {
  try {
    const parsed = JSON.parse(storage()?.getItem(SEEN_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

export function markSeen(keys: string[]): void {
  const store = storage();
  if (!store || keys.length === 0) return;
  const merged = [...readSeen().filter((k) => !keys.includes(k)), ...keys].slice(-MAX_SEEN);
  store.setItem(SEEN_KEY, JSON.stringify(merged));
}
