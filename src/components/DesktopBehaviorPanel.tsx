"use client";

import { useEffect, useState } from "react";
import {
  getPreferredLinkOpenMode,
  setPreferredLinkOpenMode,
  type DesktopPreferences,
  type LinkOpenMode,
} from "@/lib/launch-url";
import { useToast } from "@/components/Toast";

/** Desktop background & tray behavior controls; renders only inside Electron. */
export default function DesktopBehaviorPanel() {
  const { showToast } = useToast();
  const [prefs, setPrefs] = useState<DesktopPreferences | null>(null);
  const [saving, setSaving] = useState(false);
  const [linkMode, setLinkMode] = useState<LinkOpenMode>(() => getPreferredLinkOpenMode());

  useEffect(() => {
    const api = typeof window !== "undefined" ? window.electronAPI?.desktop : undefined;
    if (!api) return;
    let active = true;
    api
      .getPreferences()
      .then((loaded) => {
        if (active) setPrefs(loaded);
      })
      .catch(() => {});
    const unsubscribe = api.onPreferencesChanged((next) => {
      if (active) setPrefs(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!prefs) return null;
  const api = window.electronAPI?.desktop;

  const update = async (
    patch: Partial<Pick<DesktopPreferences, "closeToTray" | "openAtLogin" | "quickLogHotkeyEnabled">>
  ) => {
    if (!api) return;
    const prev = prefs;
    setPrefs({ ...prefs, ...patch });
    setSaving(true);
    try {
      const saved = await api.setPreferences(patch);
      setPrefs(saved);
      showToast("Desktop behavior updated", "success");
    } catch {
      setPrefs(prev);
      showToast("Failed to update desktop behavior", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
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
          cursor: "pointer",
        }}
      >
        <div>
          <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
            Keep Running in System Tray
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
            Closing the window minimizes Media Locker to the system tray so extension tracking and local sync stay active.
          </div>
        </div>
        <input
          type="checkbox"
          checked={prefs.closeToTray}
          disabled={saving}
          onChange={(e) => void update({ closeToTray: e.target.checked })}
          style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px" }}
        />
      </label>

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
          cursor: prefs.isPackaged ? "pointer" : "default",
          opacity: prefs.isPackaged ? 1 : 0.7,
        }}
      >
        <div>
          <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
            Start Media Locker on Login
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
            {prefs.isPackaged
              ? "Launch Media Locker automatically when you sign in to your computer."
              : "Available in the installed desktop app."}
          </div>
        </div>
        <input
          type="checkbox"
          checked={prefs.openAtLogin}
          disabled={saving || !prefs.isPackaged}
          onChange={(e) => void update({ openAtLogin: e.target.checked })}
          style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px" }}
        />
      </label>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "14px",
          padding: "12px",
          borderRadius: "var(--radius-control)",
          background: "var(--bg-subtle)",
          border: "1px solid var(--border-subtle)",
          flexWrap: "wrap",
        }}
      >
        <div style={{ flex: 1, minWidth: "200px" }}>
          <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
            Quick-Log Global Hotkey (Ctrl+Shift+M)
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
            Open the compact always-on-top Quick-Log window from anywhere to log progress or pause tracking.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {api?.toggleWidget && (
            <button
              type="button"
              onClick={() => void api.toggleWidget?.()}
              className="btn-secondary btn-sm"
            >
              Open Quick-Log
            </button>
          )}
          <input
            type="checkbox"
            checked={prefs.quickLogHotkeyEnabled !== false}
            disabled={saving}
            onChange={(e) => void update({ quickLogHotkeyEnabled: e.target.checked })}
            style={{ width: "16px", height: "16px", accentColor: "var(--accent)" }}
            aria-label="Enable Quick-Log global hotkey"
          />
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "14px",
          padding: "12px",
          borderRadius: "var(--radius-control)",
          background: "var(--bg-subtle)",
          border: "1px solid var(--border-subtle)",
          flexWrap: "wrap",
        }}
      >
        <div style={{ flex: 1, minWidth: "200px" }}>
          <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
            Default Link / Resume Behavior
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
            Choose whether Resume opens in your external OS browser or inside MLocker&apos;s built-in reader window.
          </div>
        </div>
        <select
          value={linkMode}
          onChange={(e) => {
            const next = e.target.value === "in_app" ? "in_app" : "external";
            setLinkMode(next);
            setPreferredLinkOpenMode(next);
            showToast(
              next === "in_app"
                ? "Resume will open in the in-app browser window"
                : "Resume will open in your external browser",
              "success"
            );
          }}
          className="select-control"
          style={{ width: "auto", minWidth: "180px" }}
          aria-label="Default link open mode"
        >
          <option value="external">External Browser</option>
          <option value="in_app">In-App Browser Window</option>
        </select>
      </div>
    </div>
  );
}
