"use client";

import { useState, useSyncExternalStore } from "react";
import {
  notificationsSupported,
  remindersEnabled,
  setRemindersEnabled,
  REMINDERS_EVENT,
} from "@/lib/release-reminders";

function subscribe(onChange: () => void) {
  window.addEventListener(REMINDERS_EVENT, onChange);
  return () => window.removeEventListener(REMINDERS_EVENT, onChange);
}
import { useToast } from "@/components/Toast";

/** "Release reminders" switch for the Settings dialog. */
export default function ReminderSettings() {
  const { showToast } = useToast();
  const enabled = useSyncExternalStore(subscribe, remindersEnabled, () => false);
  const supported = useSyncExternalStore(subscribe, notificationsSupported, () => true);
  const [busy, setBusy] = useState(false);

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
    <label
      style={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: "14px",
        padding: "12px",
        borderRadius: "var(--radius-control)",
        background: "var(--bg-subtle)",
        border: "1px solid var(--border-subtle)",
        cursor: supported ? "pointer" : "default",
      }}
    >
      <div>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
          Release Reminders
        </div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
          {supported
            ? "Get a notification on this device when a new episode or game from your library comes out (while Media Locker is open)."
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
  );
}
