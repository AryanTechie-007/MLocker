/**
 * Pure Domain: MLocker v4.7 Metadata Refresh Manager.
 *
 * Selectively computes updates for `posterUrl`, `year`, `genres`, and `overview`.
 * Never touches user-authored fields (rating, review, status, progress, notes, favorites).
 *
 * ZERO Next.js, Electron, or Prisma imports. Mirrored 1:1 in Kotlin at
 * android/app/src/main/java/com/medialocker/app/core/domain/MetadataRefresh.kt.
 */

import { z } from "zod";

export const REFRESHABLE_FIELDS = ["posterUrl", "year", "genres", "overview"] as const;
export type RefreshableField = (typeof REFRESHABLE_FIELDS)[number];

export const REFRESH_MODES = ["missing_only", "overwrite_selected"] as const;
export type RefreshMode = (typeof REFRESH_MODES)[number];

export const RefreshModeSchema = z.enum(REFRESH_MODES);
export const RefreshFieldsSchema = z.array(z.enum(REFRESHABLE_FIELDS)).min(1).max(4);

export interface RefreshableMetadataSnapshot {
  posterUrl: string | null;
  year: number | null;
  genres: string[];
  overview: string | null;
}

export function isPlaceholderOverview(raw: string | null | undefined): boolean {
  if (!raw || !raw.trim()) return true;
  return /^By\s+/i.test(raw.trim());
}

export function computeMetadataPatch(
  existing: RefreshableMetadataSnapshot,
  incoming: RefreshableMetadataSnapshot,
  options: { mode: RefreshMode; fields: readonly RefreshableField[] }
): { patch: RefreshableMetadataSnapshot; updatedFields: RefreshableField[] } {
  const fieldSet = new Set<RefreshableField>(options.fields);
  const overwrite = options.mode === "overwrite_selected";
  const updatedFields: RefreshableField[] = [];
  const patch: RefreshableMetadataSnapshot = {
    posterUrl: existing.posterUrl,
    year: existing.year,
    genres: [...existing.genres],
    overview: existing.overview,
  };

  if (fieldSet.has("posterUrl") && incoming.posterUrl && incoming.posterUrl.trim()) {
    const clean = incoming.posterUrl.trim();
    const shouldApply = overwrite ? clean !== existing.posterUrl : !existing.posterUrl;
    if (shouldApply) {
      patch.posterUrl = clean;
      updatedFields.push("posterUrl");
    }
  }

  if (fieldSet.has("year") && incoming.year !== null && incoming.year > 1800) {
    const shouldApply = overwrite ? incoming.year !== existing.year : existing.year === null;
    if (shouldApply) {
      patch.year = incoming.year;
      updatedFields.push("year");
    }
  }

  if (fieldSet.has("genres") && incoming.genres.length > 0) {
    const cleanGenres = incoming.genres.map((g) => g.trim()).filter(Boolean).slice(0, 10);
    const same =
      cleanGenres.length === existing.genres.length &&
      cleanGenres.every((g, i) => g.toLowerCase() === existing.genres[i]?.toLowerCase());
    const shouldApply = overwrite ? cleanGenres.length > 0 && !same : existing.genres.length === 0;
    if (shouldApply) {
      patch.genres = cleanGenres;
      updatedFields.push("genres");
    }
  }

  if (fieldSet.has("overview") && incoming.overview && incoming.overview.trim()) {
    const cleanOv = incoming.overview.trim().slice(0, 10000);
    const shouldApply = overwrite
      ? cleanOv !== (existing.overview ?? "").trim()
      : isPlaceholderOverview(existing.overview);
    if (shouldApply) {
      patch.overview = cleanOv;
      updatedFields.push("overview");
    }
  }

  return { patch, updatedFields };
}
