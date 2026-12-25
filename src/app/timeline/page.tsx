"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flag,
  MessageSquare,
  Play,
  RotateCcw,
  Sparkles,
  Star,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { usePosterFallback } from "@/lib/use-poster-fallback";
import { getCategoryColor } from "@/lib/domain/themes";
import { getMediaTypeLabel, normalizeMediaType } from "@/lib/media-display";
import type { TimelineEvent, TimelineEventKind } from "@/lib/domain/timeline";

interface KindMeta {
  label: string;
  filterLabel: string;
  color: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}

const KIND_META: Record<TimelineEventKind, KindMeta> = {
  completed: {
    label: "Completed",
    filterLabel: "Completed",
    color: "#34d399",
    icon: CheckCircle2,
  },
  started: {
    label: "Started",
    filterLabel: "Started",
    color: "var(--accent)",
    icon: Play,
  },
  rating: {
    label: "Rated",
    filterLabel: "Ratings",
    color: "#f59e0b",
    icon: Star,
  },
  review: {
    label: "Review",
    filterLabel: "Reviews",
    color: "#a78bfa",
    icon: MessageSquare,
  },
  journal: {
    label: "Journal",
    filterLabel: "Journal",
    color: "#60a5fa",
    icon: BookOpen,
  },
  session: {
    label: "Session",
    filterLabel: "Sessions",
    color: "#38bdf8",
    icon: Clock,
  },
  rewatch: {
    label: "Rewatch",
    filterLabel: "Rewatches",
    color: "#fb7185",
    icon: RotateCcw,
  },
  milestone: {
    label: "Milestone",
    filterLabel: "Milestones",
    color: "#facc15",
    icon: Flag,
  },
};

const FILTER_ORDER: TimelineEventKind[] = [
  "completed",
  "started",
  "rating",
  "session",
  "journal",
  "review",
  "rewatch",
  "milestone",
];

function formatDuration(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function formatEventDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function TimelinePoster({
  mediaId,
  posterUrl,
  title,
  accentColor,
}: {
  mediaId?: string;
  posterUrl?: string | null;
  title: string;
  accentColor: string;
}) {
  const poster = usePosterFallback(mediaId ?? "none", posterUrl ?? null);
  const initials = title
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div
      style={{
        position: "relative",
        width: "48px",
        height: "70px",
        borderRadius: "7px",
        overflow: "hidden",
        flexShrink: 0,
        background: `linear-gradient(145deg, color-mix(in srgb, ${accentColor} 22%, var(--bg-subtle)), var(--bg-card))`,
        border: "1px solid var(--border-subtle)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {poster.src ? (
        <Image
          key={poster.src}
          src={poster.src}
          alt={title}
          fill
          sizes="48px"
          style={{ objectFit: "cover" }}
          onError={poster.onError}
        />
      ) : (
        <span
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "0.72rem",
            fontWeight: 700,
            color: accentColor,
            letterSpacing: "0.04em",
          }}
        >
          {initials || "ML"}
        </span>
      )}
    </div>
  );
}

function TimelineEventCard({
  ev,
  revealed,
  onToggleSpoiler,
}: {
  ev: TimelineEvent;
  revealed: boolean;
  onToggleSpoiler: (id: string) => void;
}) {
  const meta = KIND_META[ev.kind] ?? KIND_META.journal;
  const Icon = meta.icon;
  const mediaType = ev.mediaType ? normalizeMediaType(ev.mediaType) : null;
  const catColor = mediaType ? getCategoryColor(mediaType) : meta.color;

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        gap: "14px",
        alignItems: "stretch",
      }}
    >
      {/* Spine Node */}
      <div
        style={{
          position: "relative",
          width: "30px",
          flexShrink: 0,
          display: "flex",
          justifyContent: "center",
          paddingTop: "16px",
        }}
        aria-hidden="true"
      >
        <div
          style={{
            width: "28px",
            height: "28px",
            borderRadius: "999px",
            background: `color-mix(in srgb, ${meta.color} 15%, var(--bg-card))`,
            border: `1px solid color-mix(in srgb, ${meta.color} 45%, transparent)`,
            color: meta.color,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1,
          }}
        >
          <Icon size={13} strokeWidth={2.2} />
        </div>
      </div>

      {/* Card */}
      <article
        className="surface-card"
        style={{
          flex: 1,
          minWidth: 0,
          padding: "12px 14px",
          display: "flex",
          gap: "14px",
          alignItems: "flex-start",
          borderLeft: `2px solid color-mix(in srgb, ${catColor} 55%, transparent)`,
          transition: "border-color 0.2s ease, transform 0.2s ease",
        }}
      >
        {ev.mediaId ? (
          <Link href={`/media/${ev.mediaId}`} aria-label={`Open ${ev.mediaTitle}`} style={{ flexShrink: 0 }}>
            <TimelinePoster
              mediaId={ev.mediaId}
              posterUrl={ev.posterUrl}
              title={ev.mediaTitle}
              accentColor={catColor}
            />
          </Link>
        ) : (
          <TimelinePoster
            posterUrl={ev.posterUrl}
            title={ev.mediaTitle}
            accentColor={catColor}
          />
        )}

        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "5px" }}>
          {/* Top badges row */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.66rem",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: meta.color,
                  background: `color-mix(in srgb, ${meta.color} 13%, transparent)`,
                  border: `1px solid color-mix(in srgb, ${meta.color} 32%, transparent)`,
                  padding: "2px 7px",
                  borderRadius: "4px",
                }}
              >
                {meta.label}
              </span>
              {mediaType && (
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.66rem",
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                    color: catColor,
                    opacity: 0.9,
                  }}
                >
                  {getMediaTypeLabel(mediaType)}
                </span>
              )}
              {typeof ev.rating === "number" && ev.rating > 0 && (
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    color: "var(--accent)",
                    background: "var(--accent-soft)",
                    border: "1px solid var(--accent-border)",
                    padding: "1px 6px",
                    borderRadius: "4px",
                  }}
                >
                  ★ {ev.rating}/10
                </span>
              )}
              {typeof ev.activeSeconds === "number" && ev.activeSeconds > 0 && (
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.68rem",
                    color: "#38bdf8",
                    background: "color-mix(in srgb, #38bdf8 12%, transparent)",
                    border: "1px solid color-mix(in srgb, #38bdf8 30%, transparent)",
                    padding: "1px 6px",
                    borderRadius: "4px",
                  }}
                >
                  {formatDuration(ev.activeSeconds)}
                </span>
              )}
            </div>

            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.71rem",
                color: "var(--text-muted)",
                whiteSpace: "nowrap",
              }}
            >
              {formatEventDate(ev.at)}
            </span>
          </div>

          {/* Title / headline */}
          <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--text-primary)", lineHeight: 1.3 }}>
            {ev.mediaId ? (
              <Link
                href={`/media/${ev.mediaId}`}
                style={{ color: "inherit", textDecoration: "none" }}
              >
                {ev.headline}
              </Link>
            ) : (
              ev.headline
            )}
          </div>

          {/* Detail / spoiler note */}
          {ev.detail && (
            ev.isSpoiler && !revealed ? (
              <button
                type="button"
                onClick={() => onToggleSpoiler(ev.id)}
                className="btn-secondary btn-sm"
                style={{ alignSelf: "flex-start", marginTop: "2px", gap: "6px" }}
              >
                <Eye size={13} />
                Reveal spoiler note
              </button>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <p
                  style={{
                    fontSize: "0.83rem",
                    lineHeight: 1.5,
                    color: "var(--text-secondary)",
                    margin: 0,
                  }}
                >
                  {ev.detail}
                </p>
                {ev.isSpoiler && (
                  <button
                    type="button"
                    onClick={() => onToggleSpoiler(ev.id)}
                    style={{
                      alignSelf: "flex-start",
                      background: "none",
                      border: "none",
                      padding: 0,
                      color: "var(--text-muted)",
                      fontSize: "0.72rem",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <EyeOff size={12} />
                    Hide spoiler
                  </button>
                )}
              </div>
            )
          )}
        </div>
      </article>
    </div>
  );
}

export default function TimelinePage() {
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [activeFilter, setActiveFilter] = useState<"all" | TimelineEventKind>("all");

  const { data, loading } = useApi<{
    events: TimelineEvent[];
    groups: { month: string; events: TimelineEvent[] }[];
  }>((signal) => apiFetch("/api/timeline", { signal }), []);

  const allGroups = useMemo(() => data?.groups ?? [], [data]);
  const allEvents = useMemo(() => allGroups.flatMap((g) => g.events), [allGroups]);

  const counts = useMemo(() => {
    const map: Partial<Record<TimelineEventKind, number>> = {};
    let totalSeconds = 0;
    for (const ev of allEvents) {
      map[ev.kind] = (map[ev.kind] ?? 0) + 1;
      if (typeof ev.activeSeconds === "number" && ev.activeSeconds > 0) {
        totalSeconds += ev.activeSeconds;
      }
    }
    return { byKind: map, totalSeconds };
  }, [allEvents]);

  const filteredGroups = useMemo(() => {
    if (activeFilter === "all") return allGroups;
    return allGroups
      .map((g) => ({
        month: g.month,
        events: g.events.filter((e) => e.kind === activeFilter),
      }))
      .filter((g) => g.events.length > 0);
  }, [allGroups, activeFilter]);

  const toggleSpoiler = (id: string) => {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="Universal Media Timeline"
        subtitle="Chronological diary of starts, completions, rewatches, rating changes, journal notes, and tracked sessions."
      />

      {loading && !data ? (
        <div className="surface-card" style={{ padding: "28px", textAlign: "center", color: "var(--text-muted)" }}>
          Loading timeline…
        </div>
      ) : allEvents.length === 0 ? (
        <div className="surface-card" style={{ padding: "36px 24px", textAlign: "center" }}>
          <Sparkles size={26} style={{ color: "var(--accent)", marginBottom: "10px" }} />
          <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: "4px" }}>
            Your diary is waiting for its first chapter
          </div>
          <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)", margin: 0 }}>
            Add, rate, journal, or track any title and it will appear here chronologically with its poster card.
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          {/* Summary Strip */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
              gap: "10px",
            }}
          >
            <div className="surface-card" style={{ padding: "12px 14px" }}>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Entries
              </div>
              <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "2px" }}>
                {allEvents.length}
              </div>
            </div>
            <div className="surface-card" style={{ padding: "12px 14px" }}>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Completed
              </div>
              <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#34d399", marginTop: "2px" }}>
                {counts.byKind.completed ?? 0}
              </div>
            </div>
            <div className="surface-card" style={{ padding: "12px 14px" }}>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Tracked Time
              </div>
              <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#38bdf8", marginTop: "2px" }}>
                {counts.totalSeconds > 0 ? formatDuration(counts.totalSeconds) : "0m"}
              </div>
            </div>
            <div className="surface-card" style={{ padding: "12px 14px" }}>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Ratings & Notes
              </div>
              <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "var(--accent)", marginTop: "2px" }}>
                {(counts.byKind.rating ?? 0) + (counts.byKind.journal ?? 0) + (counts.byKind.review ?? 0)}
              </div>
            </div>
          </div>

          {/* Filter Pills */}
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }} role="tablist" aria-label="Filter timeline events">
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === "all"}
              onClick={() => setActiveFilter("all")}
              className={activeFilter === "all" ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
            >
              All ({allEvents.length})
            </button>
            {FILTER_ORDER.filter((k) => (counts.byKind[k] ?? 0) > 0).map((kind) => {
              const meta = KIND_META[kind];
              const isSelected = activeFilter === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveFilter(kind)}
                  className={isSelected ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
                >
                  {meta.filterLabel} ({counts.byKind[kind]})
                </button>
              );
            })}
          </div>

          {/* Month Groups with Visual Spine */}
          <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
            {filteredGroups.map((group) => (
              <section key={group.month} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <h2
                    style={{
                      margin: 0,
                      fontSize: "0.78rem",
                      fontFamily: "var(--font-mono)",
                      fontWeight: 700,
                      textTransform: "uppercase",
                      letterSpacing: "0.08em",
                      color: "var(--accent)",
                      background: "var(--accent-soft)",
                      border: "1px solid var(--accent-border)",
                      padding: "4px 10px",
                      borderRadius: "999px",
                    }}
                  >
                    {group.month}
                  </h2>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {group.events.length} {group.events.length === 1 ? "entry" : "entries"}
                  </span>
                  <div style={{ flex: 1, height: "1px", background: "var(--border-subtle)" }} aria-hidden="true" />
                </div>

                <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: "10px" }}>
                  {/* Continuous vertical spine line */}
                  <div
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      left: "14px",
                      top: "20px",
                      bottom: "20px",
                      width: "2px",
                      background: "linear-gradient(180deg, var(--accent-border), var(--border-subtle))",
                      borderRadius: "999px",
                    }}
                  />

                  {group.events.map((ev) => (
                    <TimelineEventCard
                      key={ev.id}
                      ev={ev}
                      revealed={revealed.has(ev.id)}
                      onToggleSpoiler={toggleSpoiler}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
