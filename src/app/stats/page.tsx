"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import { AlertCircle, BarChart3, Download, ImageDown } from "lucide-react";
import type { AnnualRecapSummary } from "@/lib/domain/annual-recap";
import { Skeleton, StatCardSkeleton } from "@/components/Skeleton";
import ActivitySection from "@/components/ActivitySection";
import AchievementsPanel from "@/components/AchievementsPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { apiFetch } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { StatsResponse, UserMediaItem } from "@/lib/types";
import { getMediaTypeLabel } from "@/lib/media-display";
import { CATEGORY_COLORS } from "@/lib/domain/themes";
import { downloadRecapCardPng, type ShareCardFormat } from "@/lib/share-cards";
import { useToast } from "@/components/Toast";

const TOOLTIP_STYLE = {
  backgroundColor: "var(--bg-elevated)",
  borderColor: "var(--border-strong)",
  borderRadius: "6px",
  color: "var(--text-primary)",
  fontSize: "0.8rem",
};

const emptySubscribe = () => () => {};

interface ApiStatsPayload extends Omit<StatsResponse, "averageRating" | "topGenres"> {
  averageRating: number | string;
  ratedCount?: number;
  ratingHistogram?: Record<string, number>;
  topGenres?: Array<{ genre?: string; name?: string; count: number }>;
}

interface StatsViewData {
  stats: ApiStatsPayload;
  topRated: UserMediaItem[];
}

export default function StatsPage() {
  const { showToast } = useToast();
  const [exportingRecap, setExportingRecap] = useState<string | null>(null);
  const [recapYear, setRecapYear] = useState<number>(() => new Date().getFullYear());
  const isClient = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const { data: recapData } = useApi<{ recap: AnnualRecapSummary; markdown: string }>(
    (signal) => apiFetch(`/api/stats/recap?year=${recapYear}`, { signal }),
    [recapYear]
  );

  const downloadTextFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const { data, loading, error, errorMessage, refetch } = useApi<StatsViewData>(
    async (signal) => {
      const [statsRes, topRatedRes] = await Promise.all([
        apiFetch<{ stats: ApiStatsPayload }>("/api/stats", { signal }),
        apiFetch<{ items: UserMediaItem[] }>(
          "/api/media?sortBy=rating&sortOrder=desc&limit=12",
          { signal }
        ),
      ]);
      const rated = (topRatedRes.items || [])
        .filter((i) => i.rating !== null && i.rating !== undefined && i.rating > 0)
        .slice(0, 6);
      return {
        stats: statsRes.stats,
        topRated: rated,
      };
    },
    [],
    {
      onError: (err) => {
        console.error("Stats fetch error:", err);
      },
    }
  );

  const stats = data?.stats ?? null;
  const topRated = data?.topRated ?? [];

  if (!isClient || (loading && !stats)) {
    return (
      <div className="page-shell">
        <div style={{ marginBottom: "24px" }}>
          <Skeleton width="180px" height="32px" style={{ marginBottom: "8px" }} />
          <Skeleton width="280px" height="16px" />
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "14px",
            marginBottom: "24px",
          }}
        >
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
        <div className="charts-grid">
          <div className="surface-card" style={{ padding: "22px", height: "320px" }}>
            <Skeleton width="160px" height="20px" style={{ marginBottom: "18px" }} />
            <Skeleton width="100%" height="230px" />
          </div>
          <div className="surface-card" style={{ padding: "22px", height: "320px" }}>
            <Skeleton width="160px" height="20px" style={{ marginBottom: "18px" }} />
            <Skeleton width="100%" height="230px" />
          </div>
        </div>
      </div>
    );
  }

  if (error && !stats) {
    return (
      <div className="page-shell">
        <PageHeader title="Statistics" subtitle="Collection overview and tracking metrics" />
        <EmptyState
          icon={<AlertCircle size={20} style={{ color: "var(--status-dropped)" }} />}
          title="Could not load statistics"
          description={errorMessage || "Unable to retrieve statistics right now."}
          action={
            <button type="button" onClick={() => refetch()} className="btn-secondary">
              Retry
            </button>
          }
        />
      </div>
    );
  }

  if (!stats || stats.totalTracked === 0) {
    return (
      <div className="page-shell">
        <PageHeader title="Statistics" subtitle="Collection overview and tracking metrics" />
        <EmptyState
          icon={<BarChart3 size={20} />}
          title="No statistics yet"
          description="Add titles to your library and record ratings or progress to see breakdowns here."
          action={
            <Link href="/search" className="btn-primary">
              Search &amp; Add Titles
            </Link>
          }
        />
      </div>
    );
  }

  const totalTracked = stats.totalTracked || 0;
  const completedCount = stats.statusCounts?.completed ?? 0;
  const inProgressCount = stats.statusCounts?.in_progress ?? 0;
  const completionRate = totalTracked > 0 ? Math.round((completedCount / totalTracked) * 100) : 0;
  const avgRatingDisplay =
    stats.ratedCount && stats.ratedCount > 0 && Number(stats.averageRating) > 0
      ? String(stats.averageRating)
      : Number(stats.averageRating) > 0
      ? String(stats.averageRating)
      : "—";

  const categoryChartData = [
    { name: "Movies", count: stats.mediaTypeCounts?.movie || 0, color: CATEGORY_COLORS.movie },
    { name: "TV Shows", count: stats.mediaTypeCounts?.tv || 0, color: CATEGORY_COLORS.tv },
    { name: "Anime", count: stats.mediaTypeCounts?.anime || 0, color: CATEGORY_COLORS.anime },
    { name: "Manga", count: stats.mediaTypeCounts?.manga || 0, color: CATEGORY_COLORS.manga },
    { name: "Games", count: stats.mediaTypeCounts?.game || 0, color: CATEGORY_COLORS.game },
    { name: "Books", count: stats.mediaTypeCounts?.novel || 0, color: CATEGORY_COLORS.novel },
  ].filter((c) => c.count > 0);

  const ratingHistogramData = stats.ratingHistogram
    ? Array.from({ length: 10 }, (_, idx) => {
        const score = String(idx + 1);
        return { score, count: stats.ratingHistogram?.[score] || 0 };
      })
    : [];
  const hasRatings = ratingHistogramData.some((r) => r.count > 0);

  const statusStackedData = [
    {
      category: "Movies",
      Completed: stats.statusByType?.movie?.completed || 0,
      "In Progress": stats.statusByType?.movie?.in_progress || 0,
      Planned: stats.statusByType?.movie?.plan_to_consume || 0,
    },
    {
      category: "TV",
      Completed: stats.statusByType?.tv?.completed || 0,
      "In Progress": stats.statusByType?.tv?.in_progress || 0,
      Planned: stats.statusByType?.tv?.plan_to_consume || 0,
    },
    {
      category: "Anime",
      Completed: stats.statusByType?.anime?.completed || 0,
      "In Progress": stats.statusByType?.anime?.in_progress || 0,
      Planned: stats.statusByType?.anime?.plan_to_consume || 0,
    },
    {
      category: "Manga",
      Completed: stats.statusByType?.manga?.completed || 0,
      "In Progress": stats.statusByType?.manga?.in_progress || 0,
      Planned: stats.statusByType?.manga?.plan_to_consume || 0,
    },
    {
      category: "Games",
      Completed: stats.statusByType?.game?.completed || 0,
      "In Progress": stats.statusByType?.game?.in_progress || 0,
      Planned: stats.statusByType?.game?.plan_to_consume || 0,
    },
    {
      category: "Books",
      Completed: stats.statusByType?.novel?.completed || 0,
      "In Progress": stats.statusByType?.novel?.in_progress || 0,
      Planned: stats.statusByType?.novel?.plan_to_consume || 0,
    },
  ];

  const topGenresData = (stats.topGenres || [])
    .map((g) => ({
      name: g.genre || g.name || "Other",
      count: g.count,
    }))
    .slice(0, 7);

  const summaryTiles = [
    { label: "Total Media", value: String(totalTracked), note: `${stats.favoriteCount ?? 0} favorited` },
    { label: "Completed", value: String(completedCount), note: `${completionRate}% completion rate` },
    { label: "In Progress", value: String(inProgressCount), note: "Active entries" },
    { label: "Average Rating", value: avgRatingDisplay, note: "Out of 10" },
    { label: "Gaming Hours", value: `${stats.totalHoursPlayed ?? 0}h`, note: "Tracked playtime" },
  ];

  return (
    <div className="page-shell">
      <PageHeader
        title="Statistics"
        subtitle="Overview of your library composition, completion rate, and ratings."
      />

      {/* Restrained Metric Summary */}
      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
          gap: "14px",
          marginBottom: "28px",
        }}
      >
        {summaryTiles.map((tile) => (
          <div key={tile.label} className="surface-card" style={{ padding: "16px 18px" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 500 }}>
              {tile.label}
            </div>
            <div
              style={{
                fontSize: "1.65rem",
                fontWeight: 700,
                color: "var(--text-main)",
                fontFamily: "var(--font-mono)",
                marginTop: "6px",
              }}
            >
              {tile.value}
            </div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginTop: "4px" }}>
              {tile.note}
            </div>
          </div>
        ))}
      </section>

      <ActivitySection />

      {/* Row 1: Category Distribution & Rating Histogram */}
      <div className="charts-grid">
        <div className="surface-card" style={{ padding: "22px" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "4px" }}>
            Category Distribution
          </h2>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: "16px" }}>
            Share of titles by media format
          </p>

          <div style={{ height: "250px", width: "100%" }}>
            {categoryChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categoryChartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={86}
                    paddingAngle={3}
                    dataKey="count"
                    nameKey="name"
                    stroke="var(--bg-card)"
                    strokeWidth={2}
                  >
                    {categoryChartData.map((entry) => (
                      <Cell key={`cell-${entry.name}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: "12px", color: "var(--text-secondary)" }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                No category data yet
              </div>
            )}
          </div>
        </div>

        <div className="surface-card" style={{ padding: "22px" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "4px" }}>
            Rating Distribution
          </h2>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: "16px" }}>
            Scores assigned on the 1–10 scale
          </p>

          <div style={{ height: "250px", width: "100%" }}>
            {hasRatings ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ratingHistogramData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <XAxis dataKey="score" stroke="var(--text-muted)" fontSize={12} tickLine={false} />
                  <YAxis stroke="var(--text-muted)" fontSize={12} allowDecimals={false} tickLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(234,229,219,0.04)" }} />
                  <Bar dataKey="count" name="Titles" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                Rate titles to populate your score distribution
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Status by Category & Top Genres */}
      <div className="charts-grid">
        <div className="surface-card" style={{ padding: "22px" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "4px" }}>
            Status by Category
          </h2>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: "16px" }}>
            Completed, in progress, and planned items
          </p>

          <div style={{ height: "250px", width: "100%" }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statusStackedData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <XAxis dataKey="category" stroke="var(--text-muted)" fontSize={12} tickLine={false} />
                <YAxis stroke="var(--text-muted)" fontSize={12} allowDecimals={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(234,229,219,0.04)" }} />
                <Legend wrapperStyle={{ fontSize: "12px", color: "var(--text-secondary)" }} />
                <Bar dataKey="Completed" stackId="a" fill="var(--success)" />
                <Bar dataKey="In Progress" stackId="a" fill="var(--accent)" />
                <Bar dataKey="Planned" stackId="a" fill="#5A554E" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="surface-card" style={{ padding: "22px" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "4px" }}>
            Top Genres
          </h2>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: "16px" }}>
            Most frequent genres in your library
          </p>

          <div style={{ height: "250px", width: "100%" }}>
            {topGenresData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={topGenresData}
                  margin={{ top: 4, right: 16, left: 32, bottom: 4 }}
                >
                  <XAxis type="number" stroke="var(--text-muted)" fontSize={11} allowDecimals={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" stroke="var(--text-secondary)" fontSize={12} width={88} tickLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(234,229,219,0.04)" }} />
                  <Bar dataKey="count" name="Titles" fill="var(--accent)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                Add genres to see your most common themes
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Top-Rated Titles */}
      {topRated.length > 0 && (
        <section style={{ marginBottom: "24px" }}>
          <h2 style={{ fontSize: "1.125rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "14px" }}>
            Top-Rated Titles
          </h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
              gap: "12px",
            }}
          >
            {topRated.map((item) => (
              <Link
                key={item.id}
                href={`/media/${item.id}`}
                className="surface-card surface-card-interactive"
                style={{
                  padding: "14px 16px",
                  textDecoration: "none",
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    minWidth: "46px",
                    height: "36px",
                    borderRadius: "6px",
                    background: "var(--accent-soft)",
                    border: "1px solid var(--accent-border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    color: "var(--accent)",
                    fontFamily: "var(--font-mono)",
                    flexShrink: 0,
                    padding: "0 8px",
                  }}
                >
                  ★ {item.rating}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: "0.9rem",
                      fontWeight: 600,
                      color: "var(--text-main)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {item.title}
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                    {getMediaTypeLabel(item.mediaType)}
                    {item.year ? ` · ${item.year}` : ""}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="surface-card" style={{ padding: "18px 20px", marginTop: "20px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div>
            <div style={{ fontSize: "0.72rem", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--accent)", fontWeight: 700 }}>
              Annual Recap · {recapYear}
            </div>
            <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "var(--text-secondary)" }}>
              Velocity, unit completions, rewatches, rating drift, and portable Markdown / JSON export.
            </p>
          </div>
          <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setRecapYear((y) => Math.max(2000, y - 1))}>
              {recapYear - 1}
            </button>
            <button type="button" className="btn-primary btn-sm" disabled>
              {recapYear}
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setRecapYear((y) => Math.min(2100, y + 1))}>
              {recapYear + 1}
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={!recapData}
              onClick={() => {
                if (!recapData) return;
                downloadTextFile(recapData.markdown, `mlocker-recap-${recapYear}.md`, "text/markdown");
                showToast(`Exported ${recapYear} Recap Markdown`, "success");
              }}
            >
              <Download size={12} /> Markdown
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={!recapData}
              onClick={() => {
                if (!recapData) return;
                downloadTextFile(JSON.stringify(recapData.recap, null, 2), `mlocker-recap-${recapYear}.json`, "application/json");
                showToast(`Exported ${recapYear} Recap JSON`, "success");
              }}
            >
              <Download size={12} /> JSON
            </button>
          </div>
        </div>
        {recapData && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))", gap: "8px" }}>
            <div style={{ padding: "10px", borderRadius: "6px", background: "var(--bg-subtle)" }}>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>COMPLETED</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--text-main)" }}>{recapData.recap.totalCompleted}</div>
              <div style={{ fontSize: "0.7rem", color: "var(--accent)" }}>{recapData.recap.completionVelocityPerMonth}/mo</div>
            </div>
            <div style={{ padding: "10px", borderRadius: "6px", background: "var(--bg-subtle)" }}>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>ACTIVE TIME</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--text-main)" }}>{recapData.recap.totalActiveHours}h</div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)" }}>{recapData.recap.unitCompletions} units</div>
            </div>
            <div style={{ padding: "10px", borderRadius: "6px", background: "var(--bg-subtle)" }}>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>REWATCHES</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--text-main)" }}>{recapData.recap.rewatchCount}</div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)" }}>
                Drift: {recapData.recap.ratingDriftAvg !== null ? `${recapData.recap.ratingDriftAvg >= 0 ? "+" : ""}${recapData.recap.ratingDriftAvg}` : "—"}
              </div>
            </div>
            <div style={{ padding: "10px", borderRadius: "6px", background: "var(--bg-subtle)" }}>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>TOP GENRE</div>
              <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>{recapData.recap.topGenres[0]?.genre ?? "—"}</div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)" }}>Peak mo: {recapData.recap.peakMonth ?? "—"}</div>
            </div>
          </div>
        )}
      </div>

      <div className="surface-card" style={{ padding: "18px 20px", marginTop: "20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <div style={{ fontSize: "0.72rem", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--accent)", fontWeight: 700 }}>
            Shareable Recap Cards
          </div>
          <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "var(--text-secondary)" }}>
            Generate a local Monthly or Yearly PNG summary styled with your active palette.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {(["monthly", "yearly"] as const).map((scope) => (
            <button
              key={scope}
              type="button"
              disabled={exportingRecap !== null || !stats}
              className={scope === "yearly" ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
              onClick={async () => {
                if (!stats) return;
                setExportingRecap(scope);
                try {
                  const now = new Date();
                  const periodLabel =
                    scope === "monthly"
                      ? now.toLocaleDateString(undefined, { month: "long", year: "numeric" })
                      : `${now.getFullYear()} Recap`;
                  const fmt: ShareCardFormat = scope === "monthly" ? "square" : "story";
                  const topGenre = stats.topGenres?.[0]?.genre ?? stats.topGenres?.[0]?.name ?? null;
                  const avg = Number(stats.averageRating);
                  await downloadRecapCardPng(
                    {
                      periodLabel,
                      totalTitles: stats.totalTracked ?? 0,
                      completedCount: stats.statusCounts?.completed ?? 0,
                      activeHours: stats.totalHoursPlayed ?? 0,
                      averageRating: Number.isFinite(avg) && avg > 0 ? avg : null,
                      topGenre,
                      highlights: topRated.map((t) => ({
                        title: t.title,
                        mediaType: t.mediaType,
                        rating: t.rating,
                      })),
                    },
                    fmt
                  );
                  showToast(`Saved ${periodLabel} PNG`, "success");
                } catch {
                  showToast("Failed to render recap PNG", "error");
                } finally {
                  setExportingRecap(null);
                }
              }}
            >
              <ImageDown size={13} />
              {exportingRecap === scope
                ? "Rendering…"
                : scope === "monthly"
                ? "Month Card (Square)"
                : "Year Card (Story)"}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "16px" }}>
        <Link href="/taste" className="btn-primary btn-sm" style={{ textDecoration: "none" }}>
          Open Taste Profile
        </Link>
        <Link href="/timeline" className="btn-secondary btn-sm" style={{ textDecoration: "none" }}>
          View Universal Timeline
        </Link>
      </div>

      <AchievementsPanel />
    </div>
  );
}
