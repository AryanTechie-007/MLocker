"use client";

import { History } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";

interface ProgressLogEntry {
  id: string;
  field: string;
  previousValue: string | null;
  newValue: string | null;
  note: string | null;
  recordedAt: string;
}

function formatStatus(val: string | null): string {
  if (!val) return "—";
  return val.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function describeEntry(entry: ProgressLogEntry): string {
  if (entry.field === "status") {
    return `Status: ${formatStatus(entry.previousValue)} → ${formatStatus(entry.newValue)}`;
  }
  if (entry.field === "watchedEpisodes") {
    return `Episode: ${entry.previousValue ?? "0"} → ${entry.newValue ?? "0"}`;
  }
  if (entry.field === "readChapters") {
    return `Chapter: ${entry.previousValue ?? "0"} → ${entry.newValue ?? "0"}`;
  }
  if (entry.field === "hoursPlayed") {
    return `Hours: ${entry.previousValue ?? "0"}h → ${entry.newValue ?? "0"}h`;
  }
  return `${entry.field}: ${entry.previousValue ?? "—"} → ${entry.newValue ?? "—"}`;
}

export default function ProgressHistoryPanel({
  userMediaId,
  refreshKey = 0,
}: {
  userMediaId: string;
  refreshKey?: number;
}) {
  const { data, loading } = useApi<{ logs: ProgressLogEntry[] }>(
    (signal) => apiFetch(`/api/media/${userMediaId}/progress-log`, { signal }),
    [userMediaId, refreshKey]
  );

  const logs = data?.logs ?? [];

  return (
    <section className="surface-card" style={{ padding: "20px", marginBottom: "24px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
        <History size={16} style={{ color: "var(--accent)" }} />
        <h2 style={{ fontSize: "1rem", fontWeight: 600, color: "var(--text-main)", margin: 0 }}>
          Progress History
        </h2>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-muted)" }}>
          {logs.length}
        </span>
      </div>

      {loading && logs.length === 0 ? (
        <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-muted)" }}>Loading progress log…</p>
      ) : logs.length === 0 ? (
        <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-secondary)" }}>
          Episode, chapter, hour, and status changes will be date-stamped here automatically.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "240px", overflowY: "auto" }}>
          {logs.map((entry) => (
            <div
              key={entry.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                padding: "7px 10px",
                borderRadius: "6px",
                background: "var(--bg-subtle)",
                fontSize: "0.8rem",
              }}
            >
              <span style={{ color: "var(--text-primary)", fontWeight: 500 }}>{describeEntry(entry)}</span>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.7rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                {new Date(entry.recordedAt).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
