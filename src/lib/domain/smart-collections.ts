import { z } from "zod";
import { estimateItemHours, type DiscoveryItem } from "./discovery";

/**
 * Pure Domain: Smart Collections Filter DSL + Typo-Tolerant Search Matcher
 * (also powers the Universal Command Palette Ctrl+K).
 */

export const SmartFilterSchema = z.object({
  logicMode: z.enum(["all", "any"]).optional(),
  mediaTypes: z.array(z.string()).optional(),
  statuses: z.array(z.string()).optional(),
  genres: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  formatTags: z.array(z.string()).optional(),
  minYear: z.number().int().min(1800).max(2200).nullable().optional(),
  maxYear: z.number().int().min(1800).max(2200).nullable().optional(),
  minRating: z.number().min(0).max(10).nullable().optional(),
  maxRating: z.number().min(0).max(10).nullable().optional(),
  minRepeatCount: z.number().int().min(0).max(1000).nullable().optional(),
  maxEpisodes: z.number().int().min(0).max(10000).nullable().optional(),
  maxHours: z.number().min(0).max(1000).nullable().optional(),
  hasProviderRef: z.boolean().nullable().optional(),
  inactiveDaysMin: z.number().int().min(1).max(3650).nullable().optional(),
  favoriteOnly: z.boolean().optional(),
  textQuery: z.string().max(200).optional(),
});

export type SmartFilter = z.infer<typeof SmartFilterSchema>;

export interface FilterableMediaItem extends DiscoveryItem {
  review?: string | null;
  formatTag?: string | null;
  repeatCount?: number;
  hasProviderRef?: boolean;
  lastActivityAtMs?: number | null;
}

const MS_PER_DAY = 86_400_000;

export function applySmartFilter(
  items: FilterableMediaItem[],
  filter: SmartFilter,
  nowMs: number = Date.now()
): FilterableMediaItem[] {
  const mode = filter.logicMode === "any" ? "any" : "all";
  const types = filter.mediaTypes?.length ? new Set(filter.mediaTypes) : null;
  const statuses = filter.statuses?.length ? new Set(filter.statuses) : null;
  const genres = filter.genres?.length ? filter.genres.map((g) => g.toLowerCase()) : null;
  const tags = filter.tags?.length ? filter.tags.map((t) => t.toLowerCase()) : null;
  const formats = filter.formatTags?.length ? new Set(filter.formatTags) : null;
  const needle = filter.textQuery?.trim().toLowerCase() ?? "";

  return items.filter((item) => {
    const checks: boolean[] = [];

    if (types) checks.push(types.has(item.mediaType));
    if (statuses) checks.push(statuses.has(item.status));
    if (filter.favoriteOnly) checks.push(Boolean(item.isFavorite));
    if (formats) checks.push(Boolean(item.formatTag && formats.has(item.formatTag)));
    if (filter.minYear != null) checks.push(item.year !== null && item.year >= filter.minYear);
    if (filter.maxYear != null) checks.push(item.year !== null && item.year <= filter.maxYear);
    if (filter.minRating != null) checks.push(item.rating !== null && item.rating >= filter.minRating);
    if (filter.maxRating != null) checks.push(item.rating !== null && item.rating <= filter.maxRating);
    if (filter.minRepeatCount != null) checks.push((item.repeatCount ?? 0) >= filter.minRepeatCount);
    if (filter.maxEpisodes != null) checks.push(item.totalEpisodes !== null && item.totalEpisodes <= filter.maxEpisodes);
    if (filter.maxHours != null) checks.push(estimateItemHours(item) <= filter.maxHours);
    if (filter.hasProviderRef != null) checks.push(Boolean(item.hasProviderRef) === filter.hasProviderRef);
    if (filter.inactiveDaysMin != null) {
      const refMs =
        item.lastActivityAtMs ??
        (item.updatedAt instanceof Date ? item.updatedAt.getTime() : Date.parse(String(item.updatedAt)));
      const daysIdle = Number.isFinite(refMs) ? (nowMs - refMs) / MS_PER_DAY : 0;
      checks.push(daysIdle >= filter.inactiveDaysMin);
    }

    if (genres) {
      const lowerGenres = item.genres.map((g) => g.toLowerCase());
      checks.push(genres.some((g) => lowerGenres.some((ig) => ig.includes(g))));
    }
    if (tags) {
      const lowerTags = item.tags.map((t) => t.toLowerCase());
      checks.push(tags.some((t) => lowerTags.some((it) => it.includes(t))));
    }
    if (needle) {
      const hay = `${item.title} ${item.overview ?? ""} ${item.review ?? ""} ${item.tags.join(" ")} ${item.genres.join(" ")}`.toLowerCase();
      checks.push(hay.includes(needle) || fuzzyIncludes(item.title.toLowerCase(), needle));
    }

    if (checks.length === 0) return true;
    return mode === "any" ? checks.some(Boolean) : checks.every(Boolean);
  });
}

/** Simple bounded Levenshtein distance for typo-tolerant Command Palette search. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function fuzzyIncludes(text: string, query: string): boolean {
  if (!query) return true;
  if (text.includes(query)) return true;
  if (query.length < 3 || query.length > 24) return false;
  const maxDist = query.length <= 4 ? 1 : 2;
  const words = text.split(/\s+/);
  return words.some((w) => Math.abs(w.length - query.length) <= maxDist && editDistance(w, query) <= maxDist);
}
