"use client";

/**
 * Release reminders are per device: notifications belong to the browser or
 * desktop app showing them, so the switch and the "already told you" list live
 * in localStorage rather than in the account.
 */
const ENABLED_KEY = "mlocker.reminders.enabled";
const SEEN_KEY = "mlocker.reminders.seen";
const MAX_SEEN = 200;
export const REMINDERS_EVENT = "mlocker:reminders-changed";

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
      window.dispatchEvent(new Event(REMINDERS_EVENT));
      return false;
    }
    store.setItem(ENABLED_KEY, "1");
  } else {
    store.removeItem(ENABLED_KEY);
  }
  window.dispatchEvent(new Event(REMINDERS_EVENT));
  return enabled;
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
