"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  clearAlertFilters,
  notificationsSupported,
  readDismissedRaw,
  readQuietHoursRaw,
  readSnoozesRaw,
  remindersEnabled,
  saveQuietHours,
  setRemindersEnabled,
  REMINDERS_EVENT,
} from "@/lib/release-reminders";
import { DEFAULT_QUIET_HOURS, sanitizeQuietHours } from "@/lib/domain/release-alerts";
import { useToast } from "@/components/Toast";

function subscribe(onChange: () => void) {
  window.addEventListener(REMINDERS_EVENT, onChange);
  return () => window.removeEventListener(REMINDERS_EVENT, onChange);
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

function fmtHour(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

/** "Release reminders" switch + quiet-hours & snooze reset for Settings. */
export default function ReminderSettings() {
  const { showToast } = useToast();
  const enabled = useSyncExternalStore(subscribe, remindersEnabled, () => false);
  const supported = useSyncExternalStore(subscribe, notificationsSupported, () => true);
  const quietRaw = useSyncExternalStore(subscribe, readQuietHoursRaw, () => "");
  const snoozesRaw = useSyncExternalStore(subscribe, readSnoozesRaw, () => "{}");
  const dismissedRaw = useSyncExternalStore(subscribe, readDismissedRaw, () => "[]");
  const [busy, setBusy] = useState(false);

  const quietHours = useMemo(() => {
    try {
      return quietRaw ? sanitizeQuietHours(JSON.parse(quietRaw)) : { ...DEFAULT_QUIET_HOURS };
    } catch {
      return { ...DEFAULT_QUIET_HOURS };
    }
  }, [quietRaw]);

  const filterCounts = useMemo(() => {
    let snoozed = 0;
    let dismissed = 0;
    try {
      const s = JSON.parse(snoozesRaw || "{}") as Record<string, unknown>;
      snoozed = Object.keys(s).length;
    } catch {
      snoozed = 0;
    }
    try {
      const d = JSON.parse(dismissedRaw || "[]") as unknown;
      dismissed = Array.isArray(d) ? d.length : 0;
    } catch {
      dismissed = 0;
    }
    return { snoozed, dismissed };
  }, [snoozesRaw, dismissedRaw]);

  const onChange = async (next: boolean) => {
    setBusy(true);
    try {
      const result = await setRemindersEnabled(next);
      if (next && !result) {
        showToast("Notifications are blocked. Allow them for Media Locker to get reminders.", "error");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        padding: "12px",
        borderRadius: "var(--radius-control)",
        background: "var(--bg-subtle)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <label
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: "14px",
          cursor: supported ? "pointer" : "default",
        }}
      >
        <div>
          <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
            Release Reminders
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
            {supported
              ? "Get a notification on this device when a new episode, chapter, or game from your library or release calendar comes out."
              : "This browser doesn't support notifications."}
          </div>
        </div>
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy || !supported}
          onChange={(e) => void onChange(e.target.checked)}
          style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px" }}
        />
      </label>

      <div
        style={{
          borderTop: "1px solid var(--border-subtle)",
          paddingTop: "10px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", cursor: "pointer" }}>
          <div>
            <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-main)" }}>
              Quiet Hours
            </div>
            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
              Suppress desktop/browser alert popups overnight (or any chosen window).
            </div>
          </div>
          <input
            type="checkbox"
            checked={quietHours.enabled}
            onChange={(e) => saveQuietHours({ ...quietHours, enabled: e.target.checked })}
            style={{ width: "15px", height: "15px", accentColor: "var(--accent)" }}
          />
        </label>

        {quietHours.enabled && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            <span>From</span>
            <select
              aria-label="Quiet hours start"
              className="input-control"
              style={{ width: "92px", padding: "4px 6px" }}
              value={quietHours.startHour}
              onChange={(e) => saveQuietHours({ ...quietHours, startHour: Number(e.target.value) })}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>{fmtHour(h)}</option>
              ))}
            </select>
            <span>until</span>
            <select
              aria-label="Quiet hours end"
              className="input-control"
              style={{ width: "92px", padding: "4px 6px" }}
              value={quietHours.endHour}
              onChange={(e) => saveQuietHours({ ...quietHours, endHour: Number(e.target.value) })}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>{fmtHour(h)}</option>
              ))}
            </select>
          </div>
        )}

        {(filterCounts.snoozed > 0 || filterCounts.dismissed > 0) && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", fontSize: "0.75rem", color: "var(--text-muted)" }}>
            <span>
              {filterCounts.snoozed} snoozed · {filterCounts.dismissed} dismissed alerts
            </span>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => {
                clearAlertFilters();
                showToast("Snoozed and dismissed release alerts reset", "info");
              }}
            >
              Reset Alerts
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
