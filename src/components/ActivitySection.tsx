"use client";

import Link from "next/link";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { Activity, Flame } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { getMediaTypeLabel } from "@/lib/media-display";
import type { HeatmapDay, PeriodTotal, Streaks } from "@/lib/domain/activity-stats";

interface ActivityResponse {
  timeZone: string;
  today: string;
  heatmap: HeatmapDay[][];
  weekly: PeriodTotal[];
  monthly: PeriodTotal[];
  streaks: Streaks;
  totals: { today: number; week: number; month: number; year: number; allTime: number; sessions: number };
  topTitles: { id: string; title: string; mediaType: string; posterUrl: string | null; seconds: number; sessions: number }[];
}

export function formatDurationShort(seconds: number): string {
  const mins = Math.round(Math.max(0, seconds) / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 100) return `${h}h`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

const CELL = 11;
const GAP = 3;
const LEVEL_OPACITY = [0, 0.3, 0.5, 0.75, 1];
const TOOLTIP_STYLE = {
  backgroundColor: "var(--bg-elevated)",
  borderColor: "var(--border-strong)",
  borderRadius: "6px",
  color: "var(--text-primary)",
  fontSize: "0.8rem",
};

function Heatmap({ columns }: { columns: HeatmapDay[][] }) {
  const labelHeight = 14;
  const width = columns.length * (CELL + GAP);
  const height = labelHeight + 7 * (CELL + GAP);
  const monthLabels: { x: number; label: string }[] = [];
  let lastMonth = "";
  columns.forEach((col, i) => {
    const month = col[0].date.slice(0, 7);
    if (month !== lastMonth) {
      lastMonth = month;
      if (i < columns.length - 2) {
        const label = new Date(`${col[0].date}T00:00:00Z`).toLocaleDateString(undefined, {
          month: "short",
          timeZone: "UTC",
        });
        monthLabels.push({ x: i * (CELL + GAP), label });
      }
    }
  });

  return (
    <div style={{ overflowX: "auto", paddingBottom: 4 }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Calendar of tracked time over the last year"
        style={{ display: "block" }}
      >
        {monthLabels.map((m) => (
          <text key={`${m.x}-${m.label}`} x={m.x} y={10} fontSize="9" fill="var(--text-muted)">
            {m.label}
          </text>
        ))}
        {columns.map((col, i) =>
          col.map((day, d) =>
            day.inRange ? (
              <rect
                key={day.date}
                x={i * (CELL + GAP)}
                y={labelHeight + d * (CELL + GAP)}
                width={CELL}
                height={CELL}
                rx={2}
                fill={day.level === 0 ? "var(--bg-subtle)" : "var(--accent)"}
                fillOpacity={day.level === 0 ? 1 : LEVEL_OPACITY[day.level]}
                stroke="var(--border-subtle)"
                strokeWidth={day.level === 0 ? 1 : 0}
              >
                <title>
                  {new Date(`${day.date}T00:00:00Z`).toLocaleDateString(undefined, {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    timeZone: "UTC",
                  })}
                  {": "}
                  {day.seconds > 0 ? formatDurationShort(day.seconds) : "no tracked time"}
                </title>
              </rect>
            ) : null
          )
        )}
      </svg>
      <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 6 }}>
        Less
        {LEVEL_OPACITY.map((o, i) => (
          <span
            key={i}
            style={{
              width: CELL,
              height: CELL,
              borderRadius: 2,
              display: "inline-block",
              background: i === 0 ? "var(--bg-subtle)" : "var(--accent)",
              opacity: i === 0 ? 1 : o,
              border: i === 0 ? "1px solid var(--border-subtle)" : undefined,
            }}
          />
        ))}
        More
      </div>
    </div>
  );
}

/** "Tracked Time" block for the Stats page. */
export default function ActivitySection() {
  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
  const { data } = useApi<ActivityResponse>(
    (signal) => apiFetch<ActivityResponse>(`/api/stats/activity?tz=${encodeURIComponent(tz)}`, { signal }),
    [tz]
  );

  if (!data) return null;
  const { totals, streaks } = data;

  const tiles = [
    { label: "Today", value: formatDurationShort(totals.today) },
    { label: "This week", value: formatDurationShort(totals.week) },
    { label: "This month", value: formatDurationShort(totals.month) },
    { label: "This year", value: formatDurationShort(totals.year) },
    { label: "All time", value: formatDurationShort(totals.allTime), note: `${totals.sessions} sessions` },
  ];

  const weeklyData = data.weekly.map((w) => ({
    week: new Date(`${w.period}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" }),
    hours: Math.round((w.seconds / 3600) * 10) / 10,
  }));

  return (
    <section style={{ marginBottom: "28px" }} aria-labelledby="tracked-time-heading">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 id="tracked-time-heading" style={{ fontSize: "1.125rem", fontWeight: 600, color: "var(--text-main)", display: "flex", gap: 8, alignItems: "center" }}>
          <Activity size={17} style={{ color: "var(--accent)" }} /> Tracked Time
        </h2>
        <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
          Observed active time from your sessions, not proof of watching.
        </span>
      </div>

      {totals.allTime === 0 ? (
        <div className="surface-card" style={{ padding: "18px", fontSize: "0.85rem", color: "var(--text-secondary)" }}>
          No tracked time yet. Start a session or log a manual one on any title&apos;s page, and your activity calendar fills in here.
        </div>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "12px", marginBottom: "14px" }}>
            {tiles.map((t) => (
              <div key={t.label} className="surface-card" style={{ padding: "12px 14px" }}>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{t.label}</div>
                <div style={{ fontSize: "1.3rem", fontWeight: 700, fontFamily: "var(--font-mono)", color: "var(--text-main)", marginTop: 4 }}>
                  {t.value}
                </div>
                {t.note && <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)", marginTop: 2 }}>{t.note}</div>}
              </div>
            ))}
            <div className="surface-card" style={{ padding: "12px 14px" }}>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", display: "flex", gap: 4, alignItems: "center" }}>
                <Flame size={12} /> Streak
              </div>
              <div style={{ fontSize: "1.3rem", fontWeight: 700, fontFamily: "var(--font-mono)", color: "var(--text-main)", marginTop: 4 }}>
                {streaks.current} {streaks.current === 1 ? "day" : "days"}
              </div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)", marginTop: 2 }}>Longest: {streaks.longest}</div>
            </div>
          </div>

          <div className="surface-card" style={{ padding: "18px 20px", marginBottom: "14px" }}>
            <h3 style={{ fontSize: "0.9rem", fontWeight: 600, marginBottom: 10 }}>Activity calendar</h3>
            <Heatmap columns={data.heatmap} />
          </div>

          <div className="charts-grid">
            <div className="surface-card" style={{ padding: "18px 20px" }}>
              <h3 style={{ fontSize: "0.9rem", fontWeight: 600, marginBottom: 10 }}>Hours per week</h3>
              <div style={{ height: 200 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyData} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                    <XAxis dataKey="week" tick={{ fontSize: 10, fill: "var(--text-muted)" }} interval={1} />
                    <YAxis tick={{ fontSize: 10, fill: "var(--text-muted)" }} allowDecimals={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(255,255,255,0.04)" }} formatter={(v) => [`${v} h`, "Tracked"]} />
                    <Bar dataKey="hours" fill="var(--accent)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="surface-card" style={{ padding: "18px 20px" }}>
              <h3 style={{ fontSize: "0.9rem", fontWeight: 600, marginBottom: 10 }}>Most time spent</h3>
              {data.topTitles.map((t) => (
                <Link
                  key={t.id}
                  href={`/media/${t.id}`}
                  style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "6px 0", borderTop: "1px solid var(--border-subtle)", textDecoration: "none" }}
                >
                  <span style={{ minWidth: 0 }}>
                    <span className="text-truncate" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }}>
                      {t.title}
                    </span>
                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                      {getMediaTypeLabel(t.mediaType)} · {t.sessions} {t.sessions === 1 ? "session" : "sessions"}
                    </span>
                  </span>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.85rem", color: "var(--accent)", whiteSpace: "nowrap" }}>
                    {formatDurationShort(t.seconds)}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
