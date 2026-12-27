/**
 * Pure Domain: MLocker v5.3 Franchise Intelligence & Relationship Mapping.
 * Exact Kotlin parity in `FranchiseEngine.kt`, verified against `shared/fixtures/franchise-v53.json`.
 */

import { z } from "zod";

export const RELATION_TYPES = [
  "main",
  "prequel",
  "sequel",
  "spinoff",
  "adaptation",
  "side_story",
] as const;

export type FranchiseRelationType = (typeof RELATION_TYPES)[number];
export type FranchiseOrderMode = "recommended" | "chronological" | "release";

export const FranchiseEntryInputSchema = z.object({
  title: z.string().trim().min(1).max(300),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "game", "novel"]).default("movie"),
  relationType: z.enum(RELATION_TYPES).default("main"),
  isCanon: z.boolean().default(true),
  chronologicalOrder: z.number().int().min(0).max(10000).default(0),
  releaseOrder: z.number().int().min(0).max(10000).default(0),
  recommendedOrder: z.number().int().min(0).max(10000).default(0),
  userMediaId: z.string().trim().max(128).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export interface FranchiseEntryLike {
  id: string;
  title: string;
  mediaType: string;
  relationType: string;
  isCanon: boolean;
  chronologicalOrder: number;
  releaseOrder: number;
  recommendedOrder: number;
  userMediaId: string | null;
}

export interface FranchiseProgress {
  totalEntries: number;
  canonEntries: number;
  linkedEntries: number;
  completedEntries: number;
  completionPercent: number;
  nextUnfinishedTitle: string | null;
}

export function sortFranchiseEntries<T extends FranchiseEntryLike>(
  entries: readonly T[],
  mode: FranchiseOrderMode = "recommended"
): T[] {
  return entries.slice().sort((a, b) => {
    const ka = mode === "chronological" ? a.chronologicalOrder : mode === "release" ? a.releaseOrder : a.recommendedOrder;
    const kb = mode === "chronological" ? b.chronologicalOrder : mode === "release" ? b.releaseOrder : b.recommendedOrder;
    return ka - kb || a.title.localeCompare(b.title);
  });
}

export function computeFranchiseProgress(
  entries: readonly FranchiseEntryLike[],
  statusesByMediaId: Readonly<Record<string, string>>
): FranchiseProgress {
  const ordered = sortFranchiseEntries(entries, "recommended");
  const canon = ordered.filter((e) => e.isCanon);
  const linked = ordered.filter((e) => Boolean(e.userMediaId));
  const denominator = canon.length > 0 ? canon : ordered;
  const completedInDenom = denominator.filter((e) => e.userMediaId && statusesByMediaId[e.userMediaId] === "completed").length;
  const completedAll = linked.filter((e) => statusesByMediaId[e.userMediaId!] === "completed").length;
  const completionPercent = denominator.length > 0 ? Math.round((completedInDenom / denominator.length) * 100) : 0;

  const nextUnfinished = ordered.find(
    (e) => e.isCanon && (!e.userMediaId || statusesByMediaId[e.userMediaId] !== "completed")
  ) ?? ordered.find((e) => !e.userMediaId || statusesByMediaId[e.userMediaId] !== "completed") ?? null;

  return {
    totalEntries: ordered.length,
    canonEntries: canon.length,
    linkedEntries: linked.length,
    completedEntries: completedAll,
    completionPercent,
    nextUnfinishedTitle: nextUnfinished?.title ?? null,
  };
}
