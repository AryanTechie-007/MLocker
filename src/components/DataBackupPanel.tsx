"use client";

import { useEffect, useState } from "react";
import { Download, FolderOpen, ShieldCheck, Upload } from "lucide-react";
import { useToast } from "@/components/Toast";
import { getErrorMessage } from "@/lib/api-client";
import type { DesktopPreferences } from "@/lib/launch-url";
import { LibraryImportBody, useLibraryImport } from "@/components/LibraryImport";

const boxStyle: React.CSSProperties = {
  padding: "12px",
  borderRadius: "var(--radius-control)",
  background: "var(--bg-subtle)",
  border: "1px solid var(--border-subtle)",
};

function filenameFromDisposition(header: string | null): string | null {
  const match = header?.match(/filename="?([^";]+)"?/i);
  return match ? match[1] : null;
}

export default function DataBackupPanel() {
  const { showToast } = useToast();
  const [exporting, setExporting] = useState(false);
  const [deskPrefs, setDeskPrefs] = useState<DesktopPreferences | null>(null);
  const [runningBackup, setRunningBackup] = useState(false);
  const importState = useLibraryImport();

  useEffect(() => {
    const api = typeof window !== "undefined" ? window.electronAPI?.desktop : undefined;
    if (!api) return;
    let active = true;
    api.getPreferences().then((p) => { if (active) setDeskPrefs(p); }).catch(() => {});
    const unsub = api.onPreferencesChanged((p) => { if (active) setDeskPrefs(p); });
    return () => { active = false; unsub(); };
  }, []);

  const updateBackupPref = async (patch: Partial<Omit<DesktopPreferences, "isPackaged" | "lastAutoBackupAt">>) => {
    const api = window.electronAPI?.desktop;
    if (!api) return;
    try {
      const next = await api.setPreferences(patch);
      setDeskPrefs(next);
      showToast("Auto-backup settings saved", "success");
    } catch {
      showToast("Could not save auto-backup settings", "error");
    }
  };

  const handlePickBackupDir = async () => {
    const picked = await window.electronAPI?.desktop?.pickBackupDir?.();
    if (picked) await updateBackupPref({ autoBackupDir: picked });
  };

  const handleRunBackupNow = async () => {
    setRunningBackup(true);
    try {
      const res = await window.electronAPI?.desktop?.runAutoBackupNow?.();
      if (res && !res.skipped) {
        showToast("Snapshot backup saved", "success");
      } else {
        showToast(`Backup skipped (${res?.reason || "unavailable"})`, "info");
      }
    } catch {
      showToast("Failed to run automatic backup", "error");
    } finally {
      setRunningBackup(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch("/api/data/export", { headers: { Accept: "application/zip" } });
      if (!res.ok) {
        let message = `Export failed (${res.status})`;
        try {
          const body = (await res.json()) as { error?: string };
          if (body?.error) message = body.error;
        } catch {
          // non-JSON error body
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const filename =
        filenameFromDisposition(res.headers.get("Content-Disposition")) ?? "mlocker-export.zip";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast("Library exported", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Export failed"), "error");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={boxStyle}>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
          Export library
        </div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "2px 0 10px" }}>
          Download everything (items, links, collections, sessions) as a .zip (with a spreadsheet),
          or export a lightweight .json taste file to compare with friends. Keep backups private;
          they aren&apos;t encrypted.
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="btn-secondary btn-sm"
          >
            <Download size={13} />
            {exporting ? "Preparing…" : "Export as .zip"}
          </button>
          <a
            href="/api/taste-profile?download=1"
            className="btn-secondary btn-sm"
            style={{ textDecoration: "none" }}
          >
            <Download size={13} />
            Export taste (.json)
          </a>
        </div>
      </div>

      <div style={boxStyle}>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
          Import library
        </div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "2px 0 10px" }}>
          Add items from an MLocker backup or connected services — preview every new title and
          resolve conflicts (<strong>Skip</strong>, <strong>Smart merge</strong>, or{" "}
          <strong>Overwrite</strong>) before anything is written. Importing the same file twice
          won&apos;t create duplicates.
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: "8px",
            marginBottom: "12px",
          }}
        >
          {[
            {
              name: "AniList",
              ext: ".json",
              steps: "Account Settings → Apps / Export list JSON (or GDPR export).",
              fields: "Anime/manga, scores, progress, notes, covers, dates, rewatches.",
            },
            {
              name: "Trakt",
              ext: ".json",
              steps: "Account Settings → Export Data (watched movies/shows, ratings, watchlist).",
              fields: "Movies/TV, ratings, watched dates, watchlist & Trakt links.",
            },
            {
              name: "Steam",
              ext: ".json / .csv",
              steps: "Steam Web API GetOwnedGames JSON or CSV (AppID, Name, Hours).",
              fields: "Games, playtime hours, status & Steam store links.",
            },
            {
              name: "StoryGraph",
              ext: ".csv",
              steps: "Manage Account → Export StoryGraph Library CSV.",
              fields: "Books, authors, star ratings, reviews, moods & reread count.",
            },
          ].map((svc) => (
            <div
              key={svc.name}
              style={{
                padding: "9px 10px",
                borderRadius: "8px",
                background: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-main)" }}>{svc.name}</span>
                <span style={{ fontSize: "0.66rem", fontFamily: "var(--font-mono)", color: "var(--accent)" }}>
                  {svc.ext}
                </span>
              </div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)", lineHeight: 1.35 }}>
                {svc.steps}
              </div>
              <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", lineHeight: 1.3 }}>
                Imports: {svc.fields}
              </div>
            </div>
          ))}
        </div>

        {importState.fileInput}

        {importState.phase === "idle" ? (
          <button type="button" onClick={importState.openPicker} className="btn-secondary btn-sm">
            <Upload size={13} />
            Choose file
          </button>
        ) : (
          <LibraryImportBody
            state={importState}
            doneActions={
              <>
                {(importState.result?.mediaAdded ?? 0) > 0 && (
                  <button
                    type="button"
                    // Full reload on purpose so every page re-fetches the newly imported items.
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                    onClick={() => window.location.assign("/library")}
                    className="btn-primary btn-sm"
                  >
                    Open library
                  </button>
                )}
                <button type="button" onClick={importState.reset} className="btn-secondary btn-sm">
                  Done
                </button>
              </>
            }
          />
        )}
      </div>

      {deskPrefs && (
        <div style={boxStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
              <ShieldCheck size={14} style={{ color: "var(--accent)" }} />
              Scheduled automatic local backups
            </div>
            <input
              type="checkbox"
              checked={Boolean(deskPrefs.autoBackupEnabled)}
              onChange={(e) => void updateBackupPref({ autoBackupEnabled: e.target.checked })}
              style={{ width: "16px", height: "16px", accentColor: "var(--accent)" }}
              aria-label="Enable scheduled automatic local backups"
            />
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginBottom: "10px" }}>
            Saves rolling compressed .zip snapshots of your local SQLite database and keeps the latest N copies.
            {deskPrefs.lastAutoBackupAt
              ? ` Last snapshot: ${new Date(deskPrefs.lastAutoBackupAt).toLocaleString()}.`
              : ""}
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <select
              className="select-control"
              value={deskPrefs.autoBackupInterval || "daily"}
              onChange={(e) =>
                void updateBackupPref({ autoBackupInterval: e.target.value as "daily" | "weekly" })
              }
              style={{ width: "auto", height: "32px", fontSize: "0.78rem", padding: "4px 8px" }}
              aria-label="Automatic backup interval"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
            <select
              className="select-control"
              value={deskPrefs.autoBackupKeepCount || 7}
              onChange={(e) => void updateBackupPref({ autoBackupKeepCount: Number(e.target.value) })}
              style={{ width: "auto", height: "32px", fontSize: "0.78rem", padding: "4px 8px" }}
              aria-label="Number of snapshots to keep"
            >
              {[3, 5, 7, 14, 30].map((n) => (
                <option key={n} value={n}>Keep last {n}</option>
              ))}
            </select>
            <button type="button" onClick={handlePickBackupDir} className="btn-secondary btn-sm">
              <FolderOpen size={13} />
              {deskPrefs.autoBackupDir ? "Change folder" : "Choose folder"}
            </button>
            <button type="button" onClick={handleRunBackupNow} disabled={runningBackup} className="btn-secondary btn-sm">
              {runningBackup ? "Backing up…" : "Backup now"}
            </button>
          </div>
          {deskPrefs.autoBackupDir && (
            <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "8px", wordBreak: "break-all" }}>
              {deskPrefs.autoBackupDir}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
