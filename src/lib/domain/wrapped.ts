/**
 * Pure Domain: MLocker Wrapped (Monthly / Quarterly / Yearly recap generator).
 * Excludes private sessions (isPrivate = true) and never sends data anywhere.
 */

import { genreKey } from "./recommendations";
import { localDayKey, streaks } from "./activity-stats";

export type WrappedPeriodKind = "year" | "quarter" | "month";

export interface WrappedMediaItem {
  id: string;
  mediaType: string;
  title: string;
  posterUrl: string | null;
  genres: string[];
  status: string;
  rating: number | null;
  isFavorite: boolean;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  createdAt: Date | string;
}

export interface WrappedSessionItem {
  userMediaId: string;
  startedAt: Date | string;
  activeSeconds: number;
  isPrivate?: boolean;
  status: string;
}

export interface WrappedSummary {
  periodKind: WrappedPeriodKind;
  periodLabel: string;
  rangeStart: string;
  rangeEnd: string;
  countsByType: Record<string, number>;
  totalCompleted: number;
  totalAdded: number;
  totalTrackedSeconds: number;
  totalTrackedHours: number;
  mostActiveMonth: string | null;
  favouriteGenre: string | null;
  highestRated: { id: string; title: string; mediaType: string; rating: number; posterUrl: string | null } | null;
  longestStreakDays: number;
  topTimeTitles: { id: string; title: string; mediaType: string; seconds: number; posterUrl: string | null }[];
  collageTitles: { id: string; title: string; posterUrl: string | null; mediaType: string }[];
  slides: { id: string; eyebrow: string; headline: string; subline: string }[];
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function getWrappedRange(
  kind: WrappedPeriodKind,
  year: number,
  value = 1
): { start: Date; end: Date; label: string } {
  const safeYear = Math.min(2100, Math.max(1990, Math.floor(year)));
  if (kind === "month") {
    const m = Math.min(12, Math.max(1, Math.floor(value)));
    const start = new Date(Date.UTC(safeYear, m - 1, 1, 0, 0, 0));
    const end = new Date(Date.UTC(safeYear, m, 0, 23, 59, 59, 999));
    const monthName = start.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
    return { start, end, label: `${monthName} ${safeYear}` };
  }
  if (kind === "quarter") {
    const q = Math.min(4, Math.max(1, Math.floor(value)));
    const start = new Date(Date.UTC(safeYear, (q - 1) * 3, 1, 0, 0, 0));
    const end = new Date(Date.UTC(safeYear, q * 3, 0, 23, 59, 59, 999));
    return { start, end, label: `Q${q} ${safeYear}` };
  }
  return {
    start: new Date(Date.UTC(safeYear, 0, 1, 0, 0, 0)),
    end: new Date(Date.UTC(safeYear, 11, 31, 23, 59, 59, 999)),
    label: `${safeYear} in Media`,
  };
}

function titleCase(key: string): string {
  return key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function buildWrappedSummary(
  items: WrappedMediaItem[],
  sessions: WrappedSessionItem[],
  kind: WrappedPeriodKind,
  year: number,
  value = 1,
  timeZone = "UTC"
): WrappedSummary {
  const { start, end, label } = getWrappedRange(kind, year, value);
  const startMs = start.getTime();
  const endMs = end.getTime();
  const inRange = (d: Date | null) => d !== null && d.getTime() >= startMs && d.getTime() <= endMs;

  const byId = new Map(items.map((i) => [i.id, i]));
  const countsByType: Record<string, number> = {};
  const genreCounts = new Map<string, number>();

  const completedInPeriod: WrappedMediaItem[] = [];
  let totalAdded = 0;

  for (const item of items) {
    const created = toDate(item.createdAt);
    if (inRange(created)) totalAdded++;

    const completedAt = item.status === "completed" ? toDate(item.endDate ?? item.createdAt) : null;
    if (inRange(completedAt)) {
      completedInPeriod.push(item);
      countsByType[item.mediaType] = (countsByType[item.mediaType] ?? 0) + 1;
      for (const g of item.genres) {
        const k = genreKey(g);
        if (k) genreCounts.set(k, (genreCounts.get(k) ?? 0) + 1);
      }
    }
  }

  // Sessions (exclude private & unsealed)
  const dayTotals = new Map<string, number>();
  const monthTotals = new Map<string, number>();
  const mediaSeconds = new Map<string, number>();
  let totalTrackedSeconds = 0;

  for (const s of sessions) {
    if (s.isPrivate) continue;
    if (s.status === "active" || s.status === "paused") continue;
    const sd = toDate(s.startedAt);
    if (!inRange(sd) || !(s.activeSeconds > 0)) continue;
    totalTrackedSeconds += s.activeSeconds;
    const dayKey = localDayKey(sd!, timeZone);
    dayTotals.set(dayKey, (dayTotals.get(dayKey) ?? 0) + s.activeSeconds);
    const mKey = dayKey.slice(0, 7);
    monthTotals.set(mKey, (monthTotals.get(mKey) ?? 0) + s.activeSeconds);
    mediaSeconds.set(s.userMediaId, (mediaSeconds.get(s.userMediaId) ?? 0) + s.activeSeconds);
  }

  const mostActiveMonthKey = [...monthTotals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const mostActiveMonth = mostActiveMonthKey
    ? new Date(`${mostActiveMonthKey}-15T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
    : null;

  const favGenreKey = [...genreCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const favouriteGenre = favGenreKey ? titleCase(favGenreKey) : null;

  const ratedPool = completedInPeriod.length > 0 ? completedInPeriod : items.filter((i) => inRange(toDate(i.createdAt)));
  const highest = ratedPool
    .filter((i): i is WrappedMediaItem & { rating: number } => typeof i.rating === "number" && i.rating > 0)
    .sort((a, b) => b.rating - a.rating)[0];

  const todayKey = localDayKey(end, timeZone);
  const longestStreakDays = streaks(dayTotals, todayKey).longest;
  const totalTrackedHours = Math.round((totalTrackedSeconds / 3600) * 10) / 10;

  const topTimeTitles = [...mediaSeconds.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, seconds]) => {
      const m = byId.get(id);
      return m ? { id: m.id, title: m.title, mediaType: m.mediaType, seconds, posterUrl: m.posterUrl } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const collageSource = [...completedInPeriod].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const collageTitles = collageSource.slice(0, 9).map((m) => ({
    id: m.id,
    title: m.title,
    posterUrl: m.posterUrl,
    mediaType: m.mediaType,
  }));

  const slides: WrappedSummary["slides"] = [
    {
      id: "intro",
      eyebrow: "MLOCKER WRAPPED",
      headline: label,
      subline: `${completedInPeriod.length} completed · ${totalAdded} added to your archive`,
    },
    {
      id: "time",
      eyebrow: "OBSERVED ACTIVE TIME",
      headline: `${totalTrackedHours} hours`,
      subline: mostActiveMonth ? `Most active month: ${mostActiveMonth}` : "Start tracking sessions to light up your calendar",
    },
    {
      id: "genre",
      eyebrow: "SIGNATURE GENRE",
      headline: favouriteGenre ?? "Still Exploring",
      subline: longestStreakDays > 0 ? `Longest streak: ${longestStreakDays} days` : "Every day adds to your archive",
    },
    {
      id: "top",
      eyebrow: "HIGHEST RATED",
      headline: highest ? highest.title : "No Rated Titles Yet",
      subline: highest ? `${highest.rating}/10 · ${highest.mediaType}` : "Rate titles to crown your standout pick",
    },
  ];

  return {
    periodKind: kind,
    periodLabel: label,
    rangeStart: start.toISOString(),
    rangeEnd: end.toISOString(),
    countsByType,
    totalCompleted: completedInPeriod.length,
    totalAdded,
    totalTrackedSeconds,
    totalTrackedHours,
    mostActiveMonth,
    favouriteGenre,
    highestRated: highest
      ? { id: highest.id, title: highest.title, mediaType: highest.mediaType, rating: highest.rating, posterUrl: highest.posterUrl }
      : null,
    longestStreakDays,
    topTimeTitles,
    collageTitles,
    slides,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generates a crisp archival-themed SVG share card (Story 1080x1920 or Square 1080x1080)
 * rendered 100% client-side or server-side with zero external assets.
 */
export function buildWrappedSvgCard(summary: WrappedSummary, layout: "story" | "square" = "square"): string {
  const width = 1080;
  const height = layout === "story" ? 1920 : 1080;
  const topY = layout === "story" ? 300 : 150;
  const rowGap = layout === "story" ? 150 : 105;

  const typeRows = Object.entries(summary.countsByType)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([t, c]) => `${c} ${t}`)
    .join(" · ") || "No completions logged yet";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#17191B"/>
  <rect x="56" y="56" width="${width - 112}" height="${height - 112}" rx="28" fill="#1D201F" stroke="#464B43" stroke-width="2"/>
  <text x="110" y="${topY - 70}" fill="#C7A96B" font-family="sans-serif" font-size="24" font-weight="700" letter-spacing="5">MLOCKER WRAPPED</text>
  <text x="110" y="${topY + 12}" fill="#EAE7DF" font-family="sans-serif" font-size="68" font-weight="800">${escapeXml(summary.periodLabel)}</text>
  <line x1="110" y1="${topY + 56}" x2="${width - 110}" y2="${topY + 56}" stroke="#2A2D28" stroke-width="2"/>

  <text x="110" y="${topY + rowGap + 30}" fill="#8A8E85" font-family="sans-serif" font-size="20" font-weight="600" letter-spacing="3">COMPLETED</text>
  <text x="110" y="${topY + rowGap + 94}" fill="#EAE7DF" font-family="monospace" font-size="60" font-weight="700">${summary.totalCompleted}</text>

  <text x="540" y="${topY + rowGap + 30}" fill="#8A8E85" font-family="sans-serif" font-size="20" font-weight="600" letter-spacing="3">OBSERVED TIME</text>
  <text x="540" y="${topY + rowGap + 94}" fill="#C7A96B" font-family="monospace" font-size="60" font-weight="700">${summary.totalTrackedHours}h</text>

  <text x="110" y="${topY + rowGap * 2 + 60}" fill="#A7A79E" font-family="sans-serif" font-size="26">${escapeXml(typeRows)}</text>

  <text x="110" y="${topY + rowGap * 3 + 40}" fill="#8A8E85" font-family="sans-serif" font-size="20" font-weight="600" letter-spacing="3">SIGNATURE GENRE</text>
  <text x="110" y="${topY + rowGap * 3 + 96}" fill="#EAE7DF" font-family="sans-serif" font-size="42" font-weight="700">${escapeXml(summary.favouriteGenre ?? "Exploring")}</text>

  <text x="110" y="${topY + rowGap * 4 + 50}" fill="#8A8E85" font-family="sans-serif" font-size="20" font-weight="600" letter-spacing="3">HIGHEST RATED</text>
  <text x="110" y="${topY + rowGap * 4 + 106}" fill="#EAE7DF" font-family="sans-serif" font-size="38" font-weight="700">${escapeXml((summary.highestRated?.title ?? "—").slice(0, 36))}</text>
  <text x="110" y="${topY + rowGap * 4 + 150}" fill="#C7A96B" font-family="monospace" font-size="26">${summary.highestRated ? `${summary.highestRated.rating}/10` : ""}  ${summary.longestStreakDays > 0 ? `· ${summary.longestStreakDays}-day streak` : ""}</text>

  <text x="110" y="${height - 104}" fill="#8A8E85" font-family="sans-serif" font-size="20">Local-first archive · MLocker</text>
</svg>`;
}
