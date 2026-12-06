"use client";

import { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import type { DesktopUpdateStatus } from "@/lib/launch-url";

function describe(status: DesktopUpdateStatus): string {
  switch (status.state) {
    case "checking":
      return "Checking for updates…";
    case "downloading":
      return `Downloading ${status.version ?? "update"}${
        typeof status.percent === "number" ? ` (${status.percent}%)` : ""
      }…`;
    case "ready":
      return `Version ${status.version ?? ""} is ready. It installs when you restart or close the app.`;
    case "up-to-date":
      return "You're on the latest version.";
    case "error":
      return "Couldn't check for updates. Check your connection and try again.";
    default:
      return status.enabled
        ? "Updates are checked automatically from GitHub releases."
        : "Automatic updates are available in the installed app.";
  }
}

/** Version and update controls; renders only inside the desktop app. */
export default function AppUpdatePanel() {
  const [status, setStatus] = useState<DesktopUpdateStatus | null>(null);

  useEffect(() => {
    const api = typeof window !== "undefined" ? window.electronAPI?.updates : undefined;
    if (!api) return;
    let active = true;
    api
      .getStatus()
      .then((s) => {
        if (active) setStatus(s);
      })
      .catch(() => {});
    const unsubscribe = api.onStatus((s) => {
      if (active) setStatus(s);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!status) return null;
  const api = window.electronAPI?.updates;
  const busy = status.state === "checking" || status.state === "downloading";

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        padding: "12px",
        borderRadius: "var(--radius-control)",
        background: "var(--bg-subtle)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
          Media Locker {status.currentVersion}
        </div>
        <div
          role="status"
          style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}
        >
          {describe(status)}
        </div>
      </div>
      {status.enabled && api && (
        status.state === "ready" ? (
          <button type="button" className="btn-primary btn-sm" onClick={() => void api.install()}>
            <Download size={13} /> Restart to update
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={busy}
            onClick={() => void api.check().then(setStatus).catch(() => {})}
          >
            <RefreshCw size={13} /> Check now
          </button>
        )
      )}
    </div>
  );
}
