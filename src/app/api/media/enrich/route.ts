import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SafeIdSchema, MediaTypeEnum } from "@/lib/domain/validation";
import { pickMatchingCandidate } from "@/lib/domain/cover-fallback";
import {
  REFRESHABLE_FIELDS,
  RefreshFieldsSchema,
  RefreshModeSchema,
  computeMetadataPatch,
} from "@/lib/domain/metadata-refresh";
import { searchCandidatesByType } from "@/lib/api/unified-search";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/** Catalogue ids worth adopting (they power Up Next and recommendations). */
const CATALOGUE_SOURCES = new Set([
  "tmdb",
  "tvmaze",
  "kitsu",
  "anilist",
  "jikan",
  "steam",
  "itunes",
  "openlibrary",
  "wikipedia",
]);
const BATCH = 10;

const BodySchema = z
  .object({
    cursor: SafeIdSchema.nullish(),
    mediaId: SafeIdSchema.nullish(),
    mode: RefreshModeSchema.optional(),
    fields: RefreshFieldsSchema.optional(),
    includeAll: z.boolean().optional(),
  })
  .nullish()
  .transform((v) => ({
    cursor: v?.cursor ?? null,
    mediaId: v?.mediaId ?? null,
    mode: v?.mode ?? "missing_only",
    fields: v?.fields ?? [...REFRESHABLE_FIELDS],
    includeAll: v?.includeAll ?? false,
  }));

function parseGenreList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const arr: unknown = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String).filter(Boolean) : [];
  } catch {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
}

/**
 * POST /api/media/enrich
 * { cursor?, mediaId?, mode?: "missing_only" | "overwrite_selected", fields?, includeAll? }
 *
 * Refreshes catalogue metadata (`posterUrl`, `year`, `genres`, `overview`)
 * without ever overwriting user ratings, reviews, progress, status, or notes.
 */
export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse(parsed.error);
    const { cursor, mediaId, mode, fields, includeAll } = parsed.data;

    const selectShape = {
      id: true,
      title: true,
      year: true,
      mediaType: true,
      posterUrl: true,
      overview: true,
      genres: true,
      externalId: true,
      updatedAt: true,
    } as const;

    const scanAll = Boolean(mediaId) || includeAll || mode === "overwrite_selected";
    const where = scanAll ? { userId } : { userId, posterUrl: null };

    let batch;
    if (mediaId) {
      const single = await prisma.userMedia.findFirst({
        where: { id: mediaId, userId },
        select: selectShape,
      });
      if (!single) return notFoundResponse("Media item not found");
      batch = [single];
    } else {
      batch = await prisma.userMedia.findMany({
        where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: "asc" },
        take: BATCH,
        select: selectShape,
      });
    }

    let updated = 0;
    const updatedFieldsSummary: string[] = [];
    const lookups = await Promise.allSettled(
      batch.map(async (item) => {
        const type = MediaTypeEnum.safeParse(item.mediaType);
        if (!type.success) return null;
        const candidates = await searchCandidatesByType(item.title, type.data).catch(() => []);
        const match = pickMatchingCandidate(item, candidates);
        if (!match) return null;
        return { item, match };
      })
    );

    for (const outcome of lookups) {
      if (outcome.status !== "fulfilled" || !outcome.value) continue;
      const { item, match } = outcome.value;

      const { patch, updatedFields } = computeMetadataPatch(
        {
          posterUrl: item.posterUrl,
          year: item.year,
          genres: parseGenreList(item.genres),
          overview: item.overview,
        },
        {
          posterUrl: match.posterUrl ?? null,
          year: match.year ?? null,
          genres: match.genres ?? [],
          overview: match.overview ?? null,
        },
        { mode, fields }
      );

      const data: Record<string, unknown> = { updatedAt: item.updatedAt };
      if (updatedFields.includes("posterUrl")) data.posterUrl = patch.posterUrl;
      if (updatedFields.includes("year")) data.year = patch.year;
      if (updatedFields.includes("genres")) data.genres = JSON.stringify(patch.genres);
      if (updatedFields.includes("overview")) data.overview = patch.overview;

      let adoptedExternalId = false;
      if (!item.externalId && match.externalId && CATALOGUE_SOURCES.has(match.externalSource)) {
        const clash = await prisma.userMedia.findFirst({
          where: { userId, mediaType: item.mediaType, externalId: match.externalId },
          select: { id: true },
        });
        if (!clash) {
          data.externalId = match.externalId;
          data.externalSource = match.externalSource;
          adoptedExternalId = true;
        }
      }

      if (updatedFields.length === 0 && !adoptedExternalId) continue;

      const result = await prisma.userMedia.updateMany({ where: { id: item.id, userId }, data });
      if (result.count > 0) {
        updated += result.count;
        for (const f of updatedFields) {
          if (!updatedFieldsSummary.includes(f)) updatedFieldsSummary.push(f);
        }
      }
    }

    if (mediaId) {
      return NextResponse.json({
        processed: batch.length,
        updated,
        updatedFields: updatedFieldsSummary,
        nextCursor: null,
        remaining: 0,
        done: true,
      });
    }

    const nextCursor = batch.length > 0 ? batch[batch.length - 1].id : cursor;
    const remaining = nextCursor
      ? await prisma.userMedia.count({ where: { ...where, id: { gt: nextCursor } } })
      : 0;

    return NextResponse.json({
      processed: batch.length,
      updated,
      updatedFields: updatedFieldsSummary,
      nextCursor,
      remaining,
      done: batch.length < BATCH || remaining === 0,
    });
  } catch (error) {
    console.error("POST /api/media/enrich error:", error);
    return internalErrorResponse("Failed to enrich library metadata");
  }
}
