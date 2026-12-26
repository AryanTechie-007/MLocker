"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Film } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { usePosterFallback } from "@/lib/use-poster-fallback";
import { getMediaTypeLabel } from "@/lib/media-display";
import { getCategoryColor } from "@/lib/domain/themes";
import type { BacklogEntry, BacklogOverview } from "@/lib/domain/backlog";

function BacklogPoster({
  item,
  width,
  height,
}: {
  item: Pick<BacklogEntry, "id" | "title" | "posterUrl">;
  width: number;
  height: number;
}) {
  const poster = usePosterFallback(item.id, item.posterUrl);
  return (
    <div
      style={{
        position: "relative",
        width: `${width}px`,
        height: `${height}px`,
        borderRadius: "6px",
        overflow: "hidden",
        flexShrink: 0,
        background: "var(--bg-elevated)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      {poster.src ? (
        <Image
          key={poster.src}
          src={poster.src}
          alt={item.title}
          fill
          sizes={`${width}px`}
          style={{ objectFit: "cover" }}
          onError={poster.onError}
        />
      ) : (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--text-muted)",
          }}
        >
          <Film size={Math.max(14, Math.round(width * 0.36))} />
        </div>
      )}
    </div>
  );
}

export default function BacklogPage() {
  const [mood, setMood] = useState("");
  const [maxHours, setMaxHours] = useState("");

  const qs = new URLSearchParams();
  if (mood.trim()) qs.set("mood", mood.trim());
  if (maxHours && Number(maxHours) > 0) qs.set("maxMinutes", String(Math.round(Number(maxHours) * 60)));

  const { data, loading } = useApi<{ overview: BacklogOverview }>(
    (signal) => apiFetch(`/api/backlog?${qs.toString()}`, { signal }),
    [mood, maxHours]
  );

  const ov = data?.overview;

  return (
    <div className="page-shell">
      <PageHeader
        title="Backlog Intelligence"
        subtitle="Estimated backlog hours, completion forecasts based on your observed pace, and a decisive next pick."
      />

      {loading && !ov ? (
        <p style={{ color: "var(--text-muted)" }}>Analyzing backlog…</p>
      ) : ov ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px", marginBottom: "20px" }}>
            <div className="surface-card" style={{ padding: "14px" }}>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Unstarted Titles</div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, fontFamily: "var(--font-mono)" }}>{ov.unstartedCount}</div>
            </div>
            <div className="surface-card" style={{ padding: "14px" }}>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Estimated Backlog</div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, fontFamily: "var(--font-mono)", color: "var(--accent)" }}>{ov.estimatedTotalHours}h</div>
            </div>
            <div className="surface-card" style={{ padding: "14px" }}>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>At Current Pace</div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, fontFamily: "var(--font-mono)" }}>
                {ov.estimatedMonthsToClear !== null ? `${ov.estimatedMonthsToClear} mo` : "—"}
              </div>
              {ov.monthlyPaceHours > 0 && (
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>~{ov.monthlyPaceHours}h/mo tracked</div>
              )}
            </div>
            <div className="surface-card" style={{ padding: "14px" }}>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Oldest Saved</div>
              <div style={{ fontSize: "1rem", fontWeight: 700 }}>{ov.oldestTitle ? `${ov.oldestTitle.ageDays}d` : "—"}</div>
              {ov.oldestTitle && <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>{ov.oldestTitle.title}</div>}
            </div>
          </div>

          <div className="surface-card" style={{ padding: "18px", marginBottom: "20px", borderColor: "var(--accent-border)" }}>
            <div style={{ fontSize: "0.72rem", letterSpacing: "0.08em", color: "var(--accent)", fontWeight: 700, marginBottom: "8px" }}>
              WHAT SHOULD I CONSUME NOW?
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
              <input value={mood} onChange={(e) => setMood(e.target.value)} placeholder="Mood / medium hint (e.g. anime, cozy)" className="input-control" style={{ flex: "1 1 220px" }} />
              <input type="number" min="0.5" step="0.5" value={maxHours} onChange={(e) => setMaxHours(e.target.value)} placeholder="Available hrs" className="input-control" style={{ width: "130px" }} />
            </div>
            {ov.suggestedNext ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "14px", minWidth: 0, flex: "1 1 240px" }}>
                  <BacklogPoster item={ov.suggestedNext} width={58} height={87} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "1.2rem", fontWeight: 700, color: "var(--text-main)" }}>{ov.suggestedNext.title}</div>
                    <div style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                      {getMediaTypeLabel(ov.suggestedNext.mediaType)} · {ov.suggestedNext.reason}
                    </div>
                  </div>
                </div>
                <Link href={`/media/${ov.suggestedNext.id}`} className="btn-primary btn-sm">Start Now</Link>
              </div>
            ) : ov.activeQuery ? (
              <p style={{ color: "var(--text-muted)", margin: 0 }}>
                No backlog title matched &ldquo;{ov.activeQuery}&rdquo;. Try another keyword, genre, or clear the filter.
              </p>
            ) : (
              <p style={{ color: "var(--text-muted)", margin: 0 }}>Your backlog is empty — nice work!</p>
            )}
          </div>

          <h2 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "10px" }}>Smart Priority Queue</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "24px" }}>
            {ov.smartQueue.slice(0, 20).map((item, idx) => (
              <Link
                key={item.id}
                href={`/media/${item.id}`}
                className="surface-card surface-card-interactive"
                style={{
                  padding: "10px 14px",
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  textDecoration: "none",
                  color: "inherit",
                }}
              >
                <strong
                  style={{
                    color: "var(--accent)",
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.86rem",
                    minWidth: "28px",
                    flexShrink: 0,
                  }}
                >
                  #{idx + 1}
                </strong>
                <BacklogPoster item={item} width={44} height={66} />
                <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: "3px" }}>
                  <strong
                    className="text-truncate"
                    style={{ color: "var(--text-primary)", fontSize: "0.94rem", lineHeight: 1.25 }}
                  >
                    {item.title}
                  </strong>
                  <span style={{ color: "var(--text-secondary)", fontSize: "0.78rem" }}>
                    {item.reason}
                  </span>
                </div>
                <span
                  style={{
                    color: getCategoryColor(item.mediaType),
                    fontSize: "0.72rem",
                    fontFamily: "var(--font-mono)",
                    flexShrink: 0,
                  }}
                >
                  {getMediaTypeLabel(item.mediaType)}
                </span>
              </Link>
            ))}
          </div>

          {ov.abandonedRecovery.length > 0 && (
            <>
              <h2 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "10px" }}>Abandoned Title Recovery</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {ov.abandonedRecovery.map((item) => (
                  <Link key={item.id} href={`/media/${item.id}`} className="btn-secondary btn-sm" style={{ textDecoration: "none" }}>
                    {item.title}
                  </Link>
                ))}
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
