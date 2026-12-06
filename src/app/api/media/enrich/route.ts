import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SafeIdSchema, MediaTypeEnum } from "@/lib/domain/validation";
import { pickMatchingCandidate } from "@/lib/domain/cover-fallback";
import { searchCandidatesByType } from "@/lib/api/unified-search";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/** Titles imported from other services, which arrive without posters or catalogue ids. */
export const ENRICHABLE_SOURCES = ["letterboxd", "goodreads", "myanimelist"];
/** Catalogue ids worth adopting (they power Up Next and recommendations). */
const CATALOGUE_SOURCES = new Set(["tmdb", "tvmaze", "kitsu", "steam", "itunes", "openlibrary", "wikipedia"]);
const BATCH = 4;

const BodySchema = z
  .object({ cursor: SafeIdSchema.nullish() })
  .nullish()
  .transform((v) => ({ cursor: v?.cursor ?? null }));

/**
 * POST /api/media/enrich  { cursor?: string }
 * Looks up posters (and, when missing, year, genres, description and a
 * catalogue id) for the user's imported titles that have no poster yet, a few
 * at a time. Call again with nextCursor until done is true. Each title is tried
 * once per pass; only exact title matches (year within one) are used, and
 * nothing the user entered is overwritten.
 */
export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse(parsed.error);
    const { cursor } = parsed.data;

    const where = {
      userId,
      posterUrl: null,
      externalId: null,
      externalSource: { in: ENRICHABLE_SOURCES },
    };
    const batch = await prisma.userMedia.findMany({
      where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: "asc" },
      take: BATCH,
      select: {
        id: true,
        title: true,
        year: true,
        mediaType: true,
        posterUrl: true,
        overview: true,
        genres: true,
        updatedAt: true,
      },
    });

    let updated = 0;
    for (const item of batch) {
      const type = MediaTypeEnum.safeParse(item.mediaType);
      if (!type.success) continue;
      const candidates = await searchCandidatesByType(item.title, type.data).catch(() => []);
      const match = pickMatchingCandidate(item, candidates);
      if (!match?.posterUrl) continue;

      const data: Record<string, unknown> = { posterUrl: match.posterUrl, updatedAt: item.updatedAt };
      if (item.year === null && match.year) data.year = match.year;
      if (!item.genres && match.genres?.length) data.genres = JSON.stringify(match.genres.slice(0, 10));
      if ((!item.overview || /^By /.test(item.overview)) && match.overview) {
        data.overview = match.overview.slice(0, 10000);
      }
      if (match.externalId && CATALOGUE_SOURCES.has(match.externalSource)) {
        // Respect the (userId, mediaType, externalId) unique key: skip if another title has it.
        const clash = await prisma.userMedia.findFirst({
          where: { userId, mediaType: item.mediaType, externalId: match.externalId },
          select: { id: true },
        });
        if (!clash) {
          data.externalId = match.externalId;
          data.externalSource = match.externalSource;
        }
      }

      const result = await prisma.userMedia.updateMany({ where: { id: item.id, userId, posterUrl: null }, data });
      updated += result.count;
    }

    const nextCursor = batch.length > 0 ? batch[batch.length - 1].id : cursor;
    const remaining = nextCursor
      ? await prisma.userMedia.count({ where: { ...where, id: { gt: nextCursor } } })
      : 0;

    return NextResponse.json({
      processed: batch.length,
      updated,
      nextCursor,
      remaining,
      done: batch.length < BATCH || remaining === 0,
    });
  } catch (error) {
    console.error("POST /api/media/enrich error:", error);
    return internalErrorResponse("Failed to look up covers");
  }
}
