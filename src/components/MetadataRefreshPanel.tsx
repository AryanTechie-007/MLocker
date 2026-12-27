"use client";

import { useRef, useState } from "react";
import { RefreshCw, Square } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useToast } from "@/components/Toast";
import type { RefreshMode, RefreshableField } from "@/lib/domain/metadata-refresh";

const FIELD_LABELS: Record<RefreshableField, string> = {
  posterUrl: "Poster",
  year: "Year",
  genres: "Genres",
  overview: "Overview",
};

export default function MetadataRefreshPanel() {
  const { showToast } = useToast();
  const [mode, setMode] = useState<RefreshMode>("missing_only");
  const [fields, setFields] = useState<RefreshableField[]>(["posterUrl", "year", "genres", "overview"]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; updated: number; remaining: number } | null>(null);
  const cancelRef = useRef(false);

  const toggleField = (field: RefreshableField) => {
    setFields((prev) => {
      if (prev.includes(field)) {
        return prev.length > 1 ? prev.filter((f) => f !== field) : prev;
      }
      return [...prev, field];
    });
  };

  const runRefresh = async () => {
    cancelRef.current = false;
    setRunning(true);
    setProgress({ processed: 0, updated: 0, remaining: 0 });
    let cursor: string | null = null;
    let totalProcessed = 0;
    let totalUpdated = 0;

    try {
      for (let i = 0; i < 2000; i++) {
        if (cancelRef.current) break;
        const res: { processed: number; updated: number; nextCursor: string | null; remaining: number; done: boolean } =
          await apiFetch("/api/media/enrich", {
            method: "POST",
            body: { cursor, mode, fields, includeAll: true },
          });
        totalProcessed += res.processed;
        totalUpdated += res.updated;
        cursor = res.nextCursor;
        setProgress({ processed: totalProcessed, updated: totalUpdated, remaining: res.remaining });
        if (res.done || !cursor) break;
      }
      showToast(
        cancelRef.current
          ? `Stopped after updating ${totalUpdated} title(s)`
          : `Metadata refresh done — updated ${totalUpdated} title(s)`,
        "success"
      );
    } catch (err) {
      showToast(getErrorMessage(err, "Metadata refresh failed"), "error");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
        Re-fetch catalogue metadata selectively across your library. Never overwrites your ratings,
        reviews, progress, status, favorites, or history.
      </p>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <button
          type="button"
          disabled={running}
          onClick={() => setMode("missing_only")}
          className={mode === "missing_only" ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
        >
          Fill missing only
        </button>
        <button
          type="button"
          disabled={running}
          onClick={() => setMode("overwrite_selected")}
          className={mode === "overwrite_selected" ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
        >
          Overwrite selected fields
        </button>
      </div>

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", fontSize: "0.8rem" }}>
        {(Object.keys(FIELD_LABELS) as RefreshableField[]).map((f) => (
          <label key={f} style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", color: "var(--text-main)" }}>
            <input
              type="checkbox"
              checked={fields.includes(f)}
              disabled={running}
              onChange={() => toggleField(f)}
              style={{ accentColor: "var(--accent)" }}
            />
            {FIELD_LABELS[f]}
          </label>
        ))}
      </div>

      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        {running ? (
          <button
            type="button"
            onClick={() => {
              cancelRef.current = true;
            }}
            className="btn-secondary btn-sm"
          >
            <Square size={12} /> Stop
          </button>
        ) : (
          <button type="button" onClick={runRefresh} className="btn-primary btn-sm">
            <RefreshCw size={13} /> Refresh Metadata
          </button>
        )}
        {progress && (
          <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-muted)" }}>
            Checked {progress.processed} · Updated {progress.updated}
            {progress.remaining > 0 ? ` · ${progress.remaining} left` : ""}
          </span>
        )}
      </div>
    </div>
  );
}
