/**
 * Pure Domain: MLocker v4.2 Import Preview & Conflict Resolution.
 *
 * Computes diff fields between existing and incoming library records and
 * produces deterministic merged/overwritten field sets without mutating inputs.
 *
 * ZERO Next.js, Electron, or Prisma imports. Mirrored 1:1 in Kotlin at
 * android/app/src/main/java/com/medialocker/app/core/domain/ImportConflicts.kt.
 */

import { z } from "zod";

export const IMPORT_CONFLICT_STRATEGIES = ["skip", "merge", "overwrite"] as const;
export type ImportConflictStrategy = (typeof IMPORT_CONFLICT_STRATEGIES)[number];

export const IMPORT_ITEM_ACTIONS = ["add", "skip", "merge", "overwrite"] as const;
export type ImportItemAction = (typeof IMPORT_ITEM_ACTIONS)[number];

export const ImportResolutionMapSchema = z.record(
  z.string().trim().min(1).max(200),
  z.enum(IMPORT_ITEM_ACTIONS)
);

export const ImportConflictStrategySchema = z.enum(IMPORT_CONFLICT_STRATEGIES);

export const MAX_PREVIEW_CONFLICTS = 200;
export const MAX_PREVIEW_NEW_ITEMS = 200;
export const MAX_RESOLUTION_ENTRIES = 20000;

export interface ImportComparableMedia {
  title: string;
  mediaType: string;
  year: number | null;
  status: string;
  rating: number | null;
  review: string | null;
  isFavorite: boolean;
  posterUrl: string | null;
  overview: string | null;
  genres: string[];
  tags: string[];
  totalEpisodes: number | null;
  watchedEpisodes: number;
  totalChapters: number | null;
  readChapters: number;
  hoursPlayed: number;
}

export interface ImportConflictItem {
  ref: string;
  title: string;
  mediaType: string;
  existingId: string;
  existingTitle: string;
  existingYear: number | null;
  existingStatus: string;
  existingRating: number | null;
  existingProgress: string;
  incomingYear: number | null;
  incomingStatus: string;
  incomingRating: number | null;
  incomingProgress: string;
  diffFields: string[];
}

export interface ImportNewItemPreview {
  ref: string;
  title: string;
  mediaType: string;
  year: number | null;
  status: string;
  rating: number | null;
}

const STATUS_RANK: Record<string, number> = {
  plan_to_consume: 1,
  dropped: 2,
  on_hold: 3,
  in_progress: 4,
  completed: 5,
};

export function formatProgressLabel(item: Pick<
  ImportComparableMedia,
  "mediaType" | "watchedEpisodes" | "totalEpisodes" | "readChapters" | "totalChapters" | "hoursPlayed"
>): string {
  if (item.mediaType === "anime" || item.mediaType === "tv") {
    return item.totalEpisodes ? `Ep ${item.watchedEpisodes}/${item.totalEpisodes}` : `Ep ${item.watchedEpisodes}`;
  }
  if (item.mediaType === "manga" || item.mediaType === "novel") {
    return item.totalChapters ? `Ch ${item.readChapters}/${item.totalChapters}` : `Ch ${item.readChapters}`;
  }
  if (item.mediaType === "game") {
    return `${Math.round(item.hoursPlayed * 10) / 10}h`;
  }
  return "—";
}

function unionStrings(a: readonly string[], b: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...a, ...b]) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function listDiffers(a: readonly string[], b: readonly string[]): boolean {
  const normA = new Set(a.map((s) => s.trim().toLowerCase()).filter(Boolean));
  const normB = new Set(b.map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (normA.size !== normB.size) return true;
  for (const item of normA) {
    if (!normB.has(item)) return true;
  }
  return false;
}

export function computeConflictDiffFields(
  existing: ImportComparableMedia,
  incoming: ImportComparableMedia
): string[] {
  const diffs: string[] = [];
  if (existing.year !== incoming.year && incoming.year !== null) diffs.push("year");
  if (existing.status !== incoming.status) diffs.push("status");
  if (existing.rating !== incoming.rating && incoming.rating !== null) diffs.push("rating");
  if ((existing.review ?? "").trim() !== (incoming.review ?? "").trim() && (incoming.review ?? "").trim().length > 0) {
    diffs.push("review");
  }
  if (existing.isFavorite !== incoming.isFavorite) diffs.push("favorite");
  if (
    existing.watchedEpisodes !== incoming.watchedEpisodes ||
    existing.readChapters !== incoming.readChapters ||
    Math.abs(existing.hoursPlayed - incoming.hoursPlayed) > 0.01 ||
    (incoming.totalEpisodes !== null && existing.totalEpisodes !== incoming.totalEpisodes) ||
    (incoming.totalChapters !== null && existing.totalChapters !== incoming.totalChapters)
  ) {
    diffs.push("progress");
  }
  if (incoming.genres.length > 0 && listDiffers(existing.genres, incoming.genres)) diffs.push("genres");
  if (incoming.tags.length > 0 && listDiffers(existing.tags, incoming.tags)) diffs.push("tags");
  if (incoming.posterUrl && existing.posterUrl !== incoming.posterUrl) diffs.push("poster");
  return diffs;
}

export function pickConflictAction(
  ref: string,
  resolutions: Record<string, ImportItemAction>,
  defaultStrategy: ImportConflictStrategy
): ImportConflictStrategy {
  const explicit = resolutions[ref];
  if (explicit === "skip" || explicit === "merge" || explicit === "overwrite") return explicit;
  return defaultStrategy;
}

export function resolveConflictingMedia(
  existing: ImportComparableMedia,
  incoming: ImportComparableMedia,
  action: ImportConflictStrategy
): ImportComparableMedia | null {
  if (action === "skip") return null;

  if (action === "overwrite") {
    return {
      title: existing.title,
      mediaType: existing.mediaType,
      year: incoming.year ?? existing.year,
      status: incoming.status,
      rating: incoming.rating ?? existing.rating,
      review: incoming.review ?? existing.review,
      isFavorite: incoming.isFavorite,
      posterUrl: incoming.posterUrl ?? existing.posterUrl,
      overview: incoming.overview ?? existing.overview,
      genres: incoming.genres.length > 0 ? incoming.genres : existing.genres,
      tags: incoming.tags.length > 0 ? incoming.tags : existing.tags,
      totalEpisodes: incoming.totalEpisodes ?? existing.totalEpisodes,
      watchedEpisodes: incoming.watchedEpisodes,
      totalChapters: incoming.totalChapters ?? existing.totalChapters,
      readChapters: incoming.readChapters,
      hoursPlayed: incoming.hoursPlayed,
    };
  }

  // action === "merge": keep higher progress, richer metadata, union lists, promote higher status
  const existingRank = STATUS_RANK[existing.status] ?? 0;
  const incomingRank = STATUS_RANK[incoming.status] ?? 0;
  const mergedStatus = incomingRank > existingRank ? incoming.status : existing.status;

  return {
    title: existing.title,
    mediaType: existing.mediaType,
    year: existing.year ?? incoming.year,
    status: mergedStatus,
    rating: existing.rating ?? incoming.rating,
    review: existing.review?.trim() ? existing.review : incoming.review,
    isFavorite: existing.isFavorite || incoming.isFavorite,
    posterUrl: existing.posterUrl ?? incoming.posterUrl,
    overview: existing.overview?.trim() ? existing.overview : incoming.overview,
    genres: unionStrings(existing.genres, incoming.genres),
    tags: unionStrings(existing.tags, incoming.tags),
    totalEpisodes: existing.totalEpisodes ?? incoming.totalEpisodes,
    watchedEpisodes: Math.max(existing.watchedEpisodes, incoming.watchedEpisodes),
    totalChapters: existing.totalChapters ?? incoming.totalChapters,
    readChapters: Math.max(existing.readChapters, incoming.readChapters),
    hoursPlayed: Math.max(existing.hoursPlayed, incoming.hoursPlayed),
  };
}
