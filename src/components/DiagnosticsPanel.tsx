"use client";

import { useState } from "react";
import { Check, Copy, RefreshCw, Trash2 } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";

interface DiagnosticsPayload {
  appVersion: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  schemaVersion: number;
  counts: {
    media: number;
    collections: number;
    sessions: number;
    activeDevices: number;
  };
  posterCache: {
    files: number;
    sizeMb: number;
    libraryFiles?: number;
    librarySizeMb?: number;
    otherFiles?: number;
    otherSizeMb?: number;
  };
  generatedAt: string;
}

export default function DiagnosticsPanel() {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const [clearingScope, setClearingScope] = useState<"all" | "non-library" | null>(null);
  const [warming, setWarming] = useState(false);

  const { data, loading, refetch } = useApi<{ diagnostics: DiagnosticsPayload }>(
    (signal) => apiFetch("/api/diagnostics", { signal }),
    []
  );

  const d = data?.diagnostics;

  const handleCopy = async () => {
    if (!d) return;
    const report = {
      appVersion: d.appVersion,
      platform: d.platform,
      arch: d.arch,
      nodeVersion: d.nodeVersion,
      counts: d.counts,
      posterCache: d.posterCache,
      generatedAt: d.generatedAt,
      theme: typeof document !== "undefined" ? document.documentElement.dataset.theme : "unknown",
      viewport: typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "unknown",
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopied(true);
      showToast("Copied privacy-safe diagnostics report", "success");
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      showToast(getErrorMessage(err, "Clipboard copy failed"), "error");
    }
  };

  const handleWarmCache = async () => {
    setWarming(true);
    try {
      const res = await apiFetch<{ checked: number; cachedNow: number; alreadyCached: number }>("/api/posters", {
        method: "POST",
      });
      showToast(`Cached ${res.cachedNow + res.alreadyCached}/${res.checked} posters for offline use`, "success");
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to cache posters"), "error");
    } finally {
      setWarming(false);
    }
  };

  const handleClearCache = async (scope: "all" | "non-library") => {
    setClearingScope(scope);
    try {
      const res = await apiFetch<{ removed: number; preserved: number; freedMb: number }>(
        `/api/posters?scope=${encodeURIComponent(scope)}`,
        { method: "DELETE" }
      );
      if (scope === "non-library") {
        showToast(
          `Cleared ${res.removed} non-library poster(s) (${res.freedMb} MB freed · kept ${res.preserved} library poster(s))`,
          "success"
        );
      } else {
        showToast(`Cleared all ${res.removed} cached poster(s) (${res.freedMb} MB freed)`, "success");
      }
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to clear poster cache"), "error");
    } finally {
      setClearingScope(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
        Copies version, OS, counts, and poster cache stats — never includes titles, usernames, tokens, or notes.
      </p>
      {d && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            gap: "8px",
            fontFamily: "var(--font-mono)",
            fontSize: "0.75rem",
          }}
        >
          <div style={{ padding: "8px 10px", borderRadius: "6px", background: "var(--bg-primary)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ color: "var(--text-muted)" }}>Version</div>
            <div style={{ color: "var(--text-primary)", fontWeight: 600 }}>v{d.appVersion}</div>
          </div>
          <div style={{ padding: "8px 10px", borderRadius: "6px", background: "var(--bg-primary)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ color: "var(--text-muted)" }}>Total Cache</div>
            <div style={{ color: "var(--text-primary)", fontWeight: 600 }}>{d.posterCache.files} ({d.posterCache.sizeMb} MB)</div>
          </div>
          {typeof d.posterCache.libraryFiles === "number" && (
            <div style={{ padding: "8px 10px", borderRadius: "6px", background: "var(--bg-primary)", border: "1px solid var(--border-subtle)" }}>
              <div style={{ color: "var(--text-muted)" }}>Library Posters</div>
              <div style={{ color: "var(--text-primary)", fontWeight: 600 }}>{d.posterCache.libraryFiles} ({d.posterCache.librarySizeMb ?? 0} MB)</div>
            </div>
          )}
          {typeof d.posterCache.otherFiles === "number" && (
            <div style={{ padding: "8px 10px", borderRadius: "6px", background: "var(--bg-primary)", border: "1px solid var(--border-subtle)" }}>
              <div style={{ color: "var(--text-muted)" }}>Non-Library Cache</div>
              <div style={{ color: "var(--text-primary)", fontWeight: 600 }}>{d.posterCache.otherFiles} ({d.posterCache.otherSizeMb ?? 0} MB)</div>
            </div>
          )}
        </div>
      )}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <button type="button" disabled={!d} onClick={handleCopy} className="btn-secondary btn-sm">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy Diagnostic Info"}
        </button>
        <button
          type="button"
          disabled={warming || clearingScope !== null}
          onClick={() => void handleWarmCache()}
          className="btn-secondary btn-sm"
        >
          {warming ? "Caching…" : "Cache All Posters"}
        </button>
        <button
          type="button"
          disabled={clearingScope !== null || warming}
          onClick={() => void handleClearCache("non-library")}
          className="btn-secondary btn-sm"
        >
          <Trash2 size={13} /> {clearingScope === "non-library" ? "Clearing…" : "Clear Non-Library Cache"}
        </button>
        <button
          type="button"
          disabled={clearingScope !== null || warming}
          onClick={() => void handleClearCache("all")}
          className="btn-secondary btn-sm"
          style={{ color: "var(--status-dropped)", borderColor: "var(--status-dropped-border)" }}
        >
          <Trash2 size={13} /> {clearingScope === "all" ? "Clearing…" : "Clear All Cache"}
        </button>
        <button type="button" disabled={loading} onClick={() => refetch()} className="btn-ghost btn-sm">
          <RefreshCw size={13} /> Refresh
        </button>
      </div>
    </div>
  );
}
