import { z } from "zod";
import { estimateItemHours, type DiscoveryItem } from "./discovery";

/**
 * Pure Domain: Smart Collections Filter DSL + Typo-Tolerant Search Matcher
 * (also powers the Universal Command Palette Ctrl+K).
 */

export const SmartFilterSchema = z.object({
  mediaTypes: z.array(z.string()).optional(),
  statuses: z.array(z.string()).optional(),
  genres: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  formatTags: z.array(z.string()).optional(),
  minYear: z.number().int().min(1800).max(2200).nullable().optional(),
  maxYear: z.number().int().min(1800).max(2200).nullable().optional(),
  minRating: z.number().min(0).max(10).nullable().optional(),
  maxRating: z.number().min(0).max(10).nullable().optional(),
  maxEpisodes: z.number().int().min(0).max(10000).nullable().optional(),
  maxHours: z.number().min(0).max(1000).nullable().optional(),
  favoriteOnly: z.boolean().optional(),
  textQuery: z.string().max(200).optional(),
});

export type SmartFilter = z.infer<typeof SmartFilterSchema>;

export interface FilterableMediaItem extends DiscoveryItem {
  review?: string | null;
  formatTag?: string | null;
}

export function applySmartFilter(items: FilterableMediaItem[], filter: SmartFilter): FilterableMediaItem[] {
  const types = filter.mediaTypes?.length ? new Set(filter.mediaTypes) : null;
  const statuses = filter.statuses?.length ? new Set(filter.statuses) : null;
  const genres = filter.genres?.length ? filter.genres.map((g) => g.toLowerCase()) : null;
  const tags = filter.tags?.length ? filter.tags.map((t) => t.toLowerCase()) : null;
  const formats = filter.formatTags?.length ? new Set(filter.formatTags) : null;
  const needle = filter.textQuery?.trim().toLowerCase() ?? "";

  return items.filter((item) => {
    if (types && !types.has(item.mediaType)) return false;
    if (statuses && !statuses.has(item.status)) return false;
    if (filter.favoriteOnly && !item.isFavorite) return false;
    if (formats && (!item.formatTag || !formats.has(item.formatTag))) return false;
    if (filter.minYear != null && (item.year === null || item.year < filter.minYear)) return false;
    if (filter.maxYear != null && (item.year === null || item.year > filter.maxYear)) return false;
    if (filter.minRating != null && (item.rating === null || item.rating < filter.minRating)) return false;
    if (filter.maxRating != null && (item.rating === null || item.rating > filter.maxRating)) return false;
    if (filter.maxEpisodes != null && (item.totalEpisodes === null || item.totalEpisodes > filter.maxEpisodes)) return false;
    if (filter.maxHours != null && estimateItemHours(item) > filter.maxHours) return false;

    if (genres) {
      const lowerGenres = item.genres.map((g) => g.toLowerCase());
      if (!genres.some((g) => lowerGenres.some((ig) => ig.includes(g)))) return false;
    }
    if (tags) {
      const lowerTags = item.tags.map((t) => t.toLowerCase());
      if (!tags.some((t) => lowerTags.some((it) => it.includes(t)))) return false;
    }
    if (needle) {
      const hay = `${item.title} ${item.overview ?? ""} ${item.review ?? ""} ${item.tags.join(" ")} ${item.genres.join(" ")}`.toLowerCase();
      if (!hay.includes(needle) && !fuzzyIncludes(item.title.toLowerCase(), needle)) return false;
    }
    return true;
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
