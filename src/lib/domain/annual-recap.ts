/**
 * Pure Domain: MLocker v5.2 Advanced Personal Analytics & Annual Recap.
 * Exact Kotlin parity in `AnnualRecap.kt`, verified against `shared/fixtures/annual-recap-v52.json`.
 */

export interface RecapMediaItem {
  id: string;
  title: string;
  mediaType: string;
  status: string;
  rating: number | null;
  genres: string[];
  repeatCount: number;
  updatedYear: number;
  updatedMonth: number; // 1..12
}

export interface RecapSessionItem {
  year: number;
  month: number; // 1..12
  activeSeconds: number;
}

export interface RatingDriftPair {
  firstRating: number;
  latestRating: number;
}

export interface AnnualRecapSummary {
  year: number;
  totalCompleted: number;
  totalActiveHours: number;
  completionVelocityPerMonth: number;
  peakMonth: number | null;
  rewatchCount: number;
  unitCompletions: number;
  ratingDriftAvg: number | null;
  byCategory: Record<string, number>;
  topGenres: { genre: string; count: number }[];
  highlights: { id: string; title: string; mediaType: string; rating: number | null }[];
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function computeAnnualRecap(
  year: number,
  media: readonly RecapMediaItem[],
  sessions: readonly RecapSessionItem[],
  unitCompletions: number,
  rewatchEvents: number,
  ratingDrifts: readonly RatingDriftPair[]
): AnnualRecapSummary {
  const yearMedia = media.filter((m) => m.updatedYear === year);
  const completed = yearMedia.filter((m) => m.status === "completed");
  const totalActiveSeconds = sessions
    .filter((s) => s.year === year)
    .reduce((sum, s) => sum + Math.max(0, s.activeSeconds), 0);

  const byCategory: Record<string, number> = {};
  const genreCounts = new Map<string, number>();
  const monthCounts = new Map<number, number>();
  let repeatSum = 0;

  for (const m of completed) {
    const key = m.mediaType === "book" ? "novel" : m.mediaType;
    byCategory[key] = (byCategory[key] ?? 0) + 1;
    repeatSum += Math.max(0, m.repeatCount);
    if (m.updatedMonth >= 1 && m.updatedMonth <= 12) {
      monthCounts.set(m.updatedMonth, (monthCounts.get(m.updatedMonth) ?? 0) + 1);
    }
    for (const g of m.genres) {
      const clean = g.trim();
      if (!clean) continue;
      genreCounts.set(clean, (genreCounts.get(clean) ?? 0) + 1);
    }
  }

  let peakMonth: number | null = null;
  let peakCount = 0;
  for (const [month, count] of [...monthCounts.entries()].sort((a, b) => a[0] - b[0])) {
    if (count > peakCount) {
      peakCount = count;
      peakMonth = month;
    }
  }

  const topGenres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([genre, count]) => ({ genre, count }));

  const validDrifts = ratingDrifts.map((d) => d.latestRating - d.firstRating);
  const ratingDriftAvg = validDrifts.length > 0
    ? round1(validDrifts.reduce((s, d) => s + d, 0) / validDrifts.length)
    : null;

  const highlights = completed
    .slice()
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title))
    .slice(0, 5)
    .map((m) => ({ id: m.id, title: m.title, mediaType: m.mediaType, rating: m.rating }));

  return {
    year,
    totalCompleted: completed.length,
    totalActiveHours: round1(totalActiveSeconds / 3600),
    completionVelocityPerMonth: round1(completed.length / 12),
    peakMonth,
    rewatchCount: Math.max(repeatSum, rewatchEvents),
    unitCompletions: Math.max(0, unitCompletions),
    ratingDriftAvg,
    byCategory,
    topGenres,
    highlights,
  };
}

const MONTH_NAMES = [
  "",
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatRecapMarkdown(recap: AnnualRecapSummary): string {
  const lines = [
    `# MLocker ${recap.year} Annual Recap`,
    "",
    `- **Completed:** ${recap.totalCompleted} title(s) (${recap.completionVelocityPerMonth}/mo)`,
    `- **Active Tracked Time:** ${recap.totalActiveHours}h`,
    `- **Unit Completions:** ${recap.unitCompletions}`,
    `- **Rewatches / Repeats:** ${recap.rewatchCount}`,
    `- **Peak Month:** ${recap.peakMonth ? MONTH_NAMES[recap.peakMonth] : "—"}`,
  ];
  if (recap.ratingDriftAvg !== null) {
    lines.push(`- **Rating Drift on Rewatches:** ${recap.ratingDriftAvg >= 0 ? "+" : ""}${recap.ratingDriftAvg}`);
  }
  if (recap.topGenres.length > 0) {
    lines.push("", "## Top Genres", ...recap.topGenres.map((g) => `- ${g.genre} (${g.count})`));
  }
  if (recap.highlights.length > 0) {
    lines.push("", "## Highlights", ...recap.highlights.map((h) => `- **${h.title}** (${h.mediaType}${h.rating != null ? ` · ${h.rating}/10` : ""})`));
  }
  return lines.join("\n");
}
