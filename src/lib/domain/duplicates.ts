/**
 * Pure domain helpers for detecting and merging duplicate library entries.
 * Zero framework or database imports.
 */

export interface DuplicateCandidateItem {
  id: string;
  mediaType: string;
  title: string;
  year: number | null;
  posterUrl: string | null;
  overview: string | null;
  genres: string | null;
  tags: string | null;
  status: string;
  rating: number | null;
  review: string | null;
  structuredRatings: string | null;
  formatTag: string | null;
  isFavorite: boolean;
  externalId: string | null;
  externalSource: string | null;
  totalEpisodes: number | null;
  watchedEpisodes: number | null;
  totalChapters: number | null;
  readChapters: number | null;
  hoursPlayed: number | null;
  startDate: Date | string | null;
  endDate: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface DuplicateGroup {
  key: string;
  mediaType: string;
  normalizedTitle: string;
  items: DuplicateCandidateItem[];
  suggestedPrimaryId: string;
}

const STATUS_RANK: Record<string, number> = {
  completed: 5,
  in_progress: 4,
  on_hold: 3,
  plan_to_consume: 2,
  dropped: 1,
};

export function normalizeDuplicateTitle(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function richnessScore(item: DuplicateCandidateItem): number {
  let score = 0;
  if (item.externalSource && item.externalSource !== "manual") score += 4;
  if (item.posterUrl) score += 3;
  if (item.overview) score += 2;
  if (item.rating !== null && item.rating > 0) score += 2;
  if (item.review) score += 2;
  if (item.isFavorite) score += 1;
  if (item.genres) score += 1;
  if (item.year) score += 1;
  score += (STATUS_RANK[item.status] ?? 0) * 0.5;
  return score;
}

function parseJsonStringArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
    }
  } catch {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function mergeJsonArrayUnion(a: string | null, b: string | null): string | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of [...parseJsonStringArray(a), ...parseJsonStringArray(b)]) {
    const k = val.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(val.trim());
  }
  return out.length > 0 ? JSON.stringify(out) : null;
}

function toTimestamp(v: Date | string | null): number | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

export function findDuplicateGroups(items: DuplicateCandidateItem[]): DuplicateGroup[] {
  const buckets = new Map<string, DuplicateCandidateItem[]>();

  for (const item of items) {
    const norm = normalizeDuplicateTitle(item.title);
    if (!norm || norm.length < 2) continue;
    const typeKey = item.mediaType === "book" ? "novel" : item.mediaType;
    const key = `${typeKey}|${norm}`;
    const list = buckets.get(key);
    if (list) list.push(item);
    else buckets.set(key, [item]);
  }

  const groups: DuplicateGroup[] = [];
  for (const [key, list] of buckets.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => richnessScore(b) - richnessScore(a));
    const [mediaType, normalizedTitle] = key.split("|");
    groups.push({
      key,
      mediaType,
      normalizedTitle,
      items: sorted,
      suggestedPrimaryId: sorted[0].id,
    });
  }

  return groups.sort((a, b) => b.items.length - a.items.length || a.normalizedTitle.localeCompare(b.normalizedTitle));
}

export function computeMergedFields(primary: DuplicateCandidateItem, duplicate: DuplicateCandidateItem) {
  const pRank = STATUS_RANK[primary.status] ?? 0;
  const dRank = STATUS_RANK[duplicate.status] ?? 0;
  const bestStatus = pRank >= dRank ? primary.status : duplicate.status;

  const pReview = primary.review?.trim() ?? "";
  const dReview = duplicate.review?.trim() ?? "";
  const mergedReview =
    pReview && dReview && pReview !== dReview
      ? `${pReview}\n\n---\n\n${dReview}`
      : pReview || dReview || null;

  const maxNullableInt = (a: number | null, b: number | null) => {
    if (a === null && b === null) return null;
    return Math.max(a ?? 0, b ?? 0);
  };

  const maxNullableFloat = (a: number | null, b: number | null) => {
    if (a === null && b === null) return null;
    return Math.max(a ?? 0, b ?? 0);
  };

  const pStart = toTimestamp(primary.startDate);
  const dStart = toTimestamp(duplicate.startDate);
  const startDate =
    pStart !== null && dStart !== null
      ? new Date(Math.min(pStart, dStart))
      : pStart !== null
        ? new Date(pStart)
        : dStart !== null
          ? new Date(dStart)
          : null;

  const pEnd = toTimestamp(primary.endDate);
  const dEnd = toTimestamp(duplicate.endDate);
  const endDate =
    pEnd !== null && dEnd !== null
      ? new Date(Math.max(pEnd, dEnd))
      : pEnd !== null
        ? new Date(pEnd)
        : dEnd !== null
          ? new Date(dEnd)
          : null;

  return {
    title: primary.title.trim() || duplicate.title.trim(),
    posterUrl: primary.posterUrl || duplicate.posterUrl || null,
    overview:
      (primary.overview?.length ?? 0) >= (duplicate.overview?.length ?? 0)
        ? primary.overview || duplicate.overview || null
        : duplicate.overview || primary.overview || null,
    year: primary.year ?? duplicate.year ?? null,
    genres: mergeJsonArrayUnion(primary.genres, duplicate.genres),
    tags: mergeJsonArrayUnion(primary.tags, duplicate.tags),
    status: bestStatus,
    rating: primary.rating ?? duplicate.rating ?? null,
    review: mergedReview,
    structuredRatings: primary.structuredRatings || duplicate.structuredRatings || null,
    formatTag: primary.formatTag || duplicate.formatTag || null,
    isFavorite: primary.isFavorite || duplicate.isFavorite,
    totalEpisodes: maxNullableInt(primary.totalEpisodes, duplicate.totalEpisodes),
    watchedEpisodes: maxNullableInt(primary.watchedEpisodes, duplicate.watchedEpisodes),
    totalChapters: maxNullableInt(primary.totalChapters, duplicate.totalChapters),
    readChapters: maxNullableInt(primary.readChapters, duplicate.readChapters),
    hoursPlayed: maxNullableFloat(primary.hoursPlayed, duplicate.hoursPlayed),
    startDate,
    endDate,
  };
}
