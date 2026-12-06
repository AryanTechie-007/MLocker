"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { CalendarClock, Check, PlayCircle } from "lucide-react";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import type { ScheduleEntry } from "@/lib/domain/up-next";
import type { UpNextEntry } from "@/lib/db/up-next";

interface ScheduleResponse {
  upNext: UpNextEntry[];
  upcoming: ScheduleEntry[];
}

const MAX_ROWS = 6;

export function formatWhen(at: string | null, approximate: boolean, now: Date = new Date()): string {
  if (!at) return "Coming soon";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "Coming soon";
  if (approximate) {
    return d.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  }
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, now)) return d <= now ? `Out today, ${time}` : `Today, ${time}`;
  if (sameDay(d, tomorrow)) return `Tomorrow, ${time}`;
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) + `, ${time}`;
}

function Thumb({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      style={{
        width: 36,
        height: 54,
        flexShrink: 0,
        borderRadius: 4,
        overflow: "hidden",
        background: "var(--bg-subtle)",
        position: "relative",
      }}
    >
      {src && !failed && (
        <Image src={src} alt={alt} fill sizes="36px" style={{ objectFit: "cover" }} onError={() => setFailed(true)} />
      )}
    </div>
  );
}

const rowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "8px 0",
  borderTop: "1px solid var(--border-subtle)",
};

/** Next episodes to watch and upcoming releases, for the dashboard. */
export default function UpNextSection({ onProgress }: { onProgress?: () => void }) {
  const { showToast } = useToast();
  const [savingId, setSavingId] = useState<string | null>(null);
  // The dashboard still renders if the schedule lookup fails; this section just hides.
  const { data, refetch: load } = useApi<ScheduleResponse>(
    (signal) => apiFetch<ScheduleResponse>("/api/up-next", { signal }),
    []
  );

  const markWatched = async (entry: UpNextEntry) => {
    setSavingId(entry.itemId);
    try {
      await apiFetch(`/api/media/${entry.itemId}`, {
        method: "PATCH",
        body: { watchedEpisodes: entry.episodeIndex },
      });
      showToast(`${entry.title}: ${entry.label.split(" · ")[0]} marked watched`, "success");
      await load();
      onProgress?.();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to update progress"), "error");
    } finally {
      setSavingId(null);
    }
  };

  if (!data || (data.upNext.length === 0 && data.upcoming.length === 0)) return null;

  return (
    <section style={{ marginBottom: "40px" }}>
      <SectionHeader title="Up Next" subtitle="Your next episodes and what's coming out soon" />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: "16px",
        }}
      >
        {data.upNext.length > 0 && (
          <div className="surface-card" style={{ padding: "14px 16px" }}>
            <h3 style={{ fontSize: "0.85rem", fontWeight: 600, display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <PlayCircle size={15} style={{ color: "var(--accent)" }} /> Watch next
            </h3>
            {data.upNext.slice(0, MAX_ROWS).map((entry) => (
              <div key={entry.itemId} style={rowStyle}>
                <Thumb src={entry.posterUrl} alt={entry.title} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Link
                    href={`/media/${entry.itemId}`}
                    style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)", display: "block" }}
                    className="text-truncate"
                  >
                    {entry.title}
                  </Link>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }} className="text-truncate">
                    {entry.label}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: entry.aired === false ? "var(--text-muted)" : "var(--status-completed)" }}>
                    {entry.aired === false ? `Airs ${formatWhen(entry.at, false)}` : entry.aired ? "Available now" : ""}
                  </div>
                </div>
                {entry.aired !== false && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={savingId === entry.itemId}
                    onClick={() => void markWatched(entry)}
                    title={`Mark ${entry.label.split(" · ")[0]} as watched`}
                  >
                    <Check size={13} /> Watched
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {data.upcoming.length > 0 && (
          <div className="surface-card" style={{ padding: "14px 16px" }}>
            <h3 style={{ fontSize: "0.85rem", fontWeight: 600, display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <CalendarClock size={15} style={{ color: "var(--accent)" }} /> Coming up
            </h3>
            {data.upcoming.slice(0, MAX_ROWS).map((entry) => (
              <div key={`${entry.itemId}-${entry.label}-${entry.at}`} style={rowStyle}>
                <Thumb src={entry.posterUrl} alt={entry.title} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Link
                    href={`/media/${entry.itemId}`}
                    style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)", display: "block" }}
                    className="text-truncate"
                  >
                    {entry.title}
                  </Link>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }} className="text-truncate">
                    {entry.label}
                  </div>
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--text-main)", textAlign: "right", whiteSpace: "nowrap" }}>
                  {formatWhen(entry.at, entry.approximate)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
