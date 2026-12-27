/**
 * Pure domain helpers for detecting and merging duplicate library entries.
 * Zero framework or database imports.
 */

export interface DuplicateProviderRef {
  provider: string;
  externalId: string;
}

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
  repeatCount?: number;
  lastActivityAt?: Date | string | null;
  providerRefs?: DuplicateProviderRef[];
  startDate: Date | string | null;
  endDate: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export type DuplicateMatchReason = "title" | "provider_ref" | "both";

export interface DuplicateGroup {
  key: string;
  mediaType: string;
  normalizedTitle: string;
  items: DuplicateCandidateItem[];
  suggestedPrimaryId: string;
  matchReason: DuplicateMatchReason;
  sharedProviderKeys: string[];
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

function providerRefKeys(item: DuplicateCandidateItem): string[] {
  const keys = new Set<string>();
  const typeKey = item.mediaType === "book" ? "novel" : item.mediaType;
  if (item.externalSource && item.externalSource !== "manual" && item.externalId && item.externalId.trim()) {
    keys.add(`${typeKey}|${item.externalSource.trim().toLowerCase()}:${item.externalId.trim()}`);
  }
  for (const ref of item.providerRefs ?? []) {
    const prov = ref.provider.trim().toLowerCase();
    const ext = ref.externalId.trim();
    if (prov && prov !== "manual" && ext) {
      keys.add(`${typeKey}|${prov}:${ext}`);
    }
  }
  return [...keys];
}

export function findDuplicateGroups(items: DuplicateCandidateItem[]): DuplicateGroup[] {
  if (items.length < 2) return [];
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let cur = id;
    while (parent.get(cur) !== cur) {
      const p = parent.get(cur)!;
      parent.set(cur, parent.get(p)!);
      cur = p;
    }
    return cur;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const item of items) parent.set(item.id, item.id);

  const byTitle = new Map<string, string>();
  const byProvider = new Map<string, string>();

  for (const item of items) {
    const typeKey = item.mediaType === "book" ? "novel" : item.mediaType;
    const norm = normalizeDuplicateTitle(item.title);
    if (norm && norm.length >= 2) {
      const tk = `${typeKey}|${norm}`;
      const prev = byTitle.get(tk);
      if (prev) union(prev, item.id);
      else byTitle.set(tk, item.id);
    }
    for (const pk of providerRefKeys(item)) {
      const prev = byProvider.get(pk);
      if (prev) union(prev, item.id);
      else byProvider.set(pk, item.id);
    }
  }

  const clusters = new Map<string, DuplicateCandidateItem[]>();
  for (const item of items) {
    const root = find(item.id);
    const list = clusters.get(root);
    if (list) list.push(item);
    else clusters.set(root, [item]);
  }

  const groups: DuplicateGroup[] = [];
  for (const list of clusters.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => richnessScore(b) - richnessScore(a));
    const primary = sorted[0];
    const mediaType = primary.mediaType === "book" ? "novel" : primary.mediaType;
    const normalizedTitle = normalizeDuplicateTitle(primary.title);

    // Determine why items matched
    const titleSet = new Set(list.map((i) => normalizeDuplicateTitle(i.title)));
    const titleMatched = titleSet.size < list.length;

    const refCounts = new Map<string, number>();
    for (const item of list) {
      for (const pk of providerRefKeys(item)) {
        refCounts.set(pk, (refCounts.get(pk) ?? 0) + 1);
      }
    }
    const sharedProviderKeys = [...refCounts.entries()]
      .filter(([, count]) => count >= 2)
      .map(([k]) => k.split("|")[1] ?? k)
      .sort();
    const providerMatched = sharedProviderKeys.length > 0;
    const matchReason: DuplicateMatchReason =
      titleMatched && providerMatched ? "both" : providerMatched ? "provider_ref" : "title";

    const key = providerMatched
      ? `${mediaType}|ref:${sharedProviderKeys[0]}`
      : `${mediaType}|${normalizedTitle}`;

    groups.push({
      key,
      mediaType,
      normalizedTitle,
      items: sorted,
      suggestedPrimaryId: primary.id,
      matchReason,
      sharedProviderKeys,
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

  const pLast = toTimestamp(primary.lastActivityAt ?? null);
  const dLast = toTimestamp(duplicate.lastActivityAt ?? null);
  const lastActivityAt =
    pLast !== null && dLast !== null
      ? new Date(Math.max(pLast, dLast))
      : pLast !== null
        ? new Date(pLast)
        : dLast !== null
          ? new Date(dLast)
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
    repeatCount: Math.max(primary.repeatCount ?? 0, duplicate.repeatCount ?? 0),
    lastActivityAt,
    startDate,
    endDate,
  };
}
