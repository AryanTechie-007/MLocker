"use client";

import { useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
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
  };
  generatedAt: string;
}

export default function DiagnosticsPanel() {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  const { data, loading, refetch } = useApi<{ diagnostics: DiagnosticsPayload }>(
    (signal) => apiFetch("/api/diagnostics", { signal }),
    []
  );

  const d = data?.diagnostics;

  const handleCopy = async () => {
    if (!d) return;
    const report = {
      ...d,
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
        Copies version, OS, DB schema, counts, and poster cache stats — never includes titles, usernames, tokens, or notes.
      </p>
      {d && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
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
            <div style={{ color: "var(--text-muted)" }}>SQLite Schema</div>
            <div style={{ color: "var(--text-primary)", fontWeight: 600 }}>v{d.schemaVersion}</div>
          </div>
          <div style={{ padding: "8px 10px", borderRadius: "6px", background: "var(--bg-primary)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ color: "var(--text-muted)" }}>Poster Cache</div>
            <div style={{ color: "var(--text-primary)", fontWeight: 600 }}>{d.posterCache.files} ({d.posterCache.sizeMb} MB)</div>
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <button type="button" disabled={!d} onClick={handleCopy} className="btn-secondary btn-sm">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy Diagnostic Info"}
        </button>
        <button type="button" disabled={loading} onClick={() => refetch()} className="btn-ghost btn-sm">
          <RefreshCw size={13} /> Refresh
        </button>
      </div>
    </div>
  );
}
