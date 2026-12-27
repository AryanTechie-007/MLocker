import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getTrackingAuth } from "@/lib/device-auth";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  MediaStatusEnum,
  MediaTypeEnum,
} from "@/lib/domain/validation";
import {
  detectSourceType,
  extractNormalizedDomain,
  isCatalogueDomain,
  isValidSourceUrl,
  type SourceType,
} from "@/lib/domain/source-domain";
import { normalizeTitle, pickMatchingCandidate } from "@/lib/domain/cover-fallback";
import { searchCandidatesByType } from "@/lib/api/unified-search";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const QuickAddSchema = z.object({
  title: z.string().trim().min(1).max(500),
  mediaType: MediaTypeEnum,
  status: MediaStatusEnum.optional().default("in_progress"),
  url: z.string().trim().max(2000).optional(),
  name: z.string().trim().max(120).optional(),
  attachSource: z.boolean().optional().default(true),
});

function inferSourceTypeForMedia(url: string, mediaType: string): SourceType {
  const detected = detectSourceType(url);
  if (detected !== "web") return detected;
  if (mediaType === "manga" || mediaType === "novel") return "reader";
  if (mediaType === "game") return "game";
  if (mediaType === "movie" || mediaType === "tv" || mediaType === "anime") return "stream";
  return "web";
}

/**
 * POST /api/extension/quick-add
 * Creates (or reuses) a library title directly from the browser extension popup
 * using the scoped extension device token, optionally enriches metadata from
 * key-free catalogues, and attaches the active tab URL when trackable.
 */
export async function POST(req: Request) {
  try {
    const auth = await getTrackingAuth(req);
    if (!auth) return unauthorizedResponse();
    const { userId } = auth;

    const rawBody = await req.json().catch(() => null);
    const parsed = QuickAddSchema.safeParse(rawBody);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { title, mediaType, status, url, name, attachSource } = parsed.data;
    const normTitle = normalizeTitle(title);

    // Check existing title for this user & mediaType first so repeated clicks never duplicate.
    const existingCandidates = await prisma.userMedia.findMany({
      where: { userId, mediaType },
      select: { id: true, title: true, mediaType: true, status: true, posterUrl: true, year: true },
    });
    let media = existingCandidates.find((c) => normalizeTitle(c.title) === normTitle) ?? null;
    let created = false;

    if (!media) {
      let enriched: {
        externalId: string | null;
        externalSource: string;
        posterUrl: string | null;
        year: number | null;
        genres: string | null;
        overview: string | null;
      } = {
        externalId: null,
        externalSource: "manual",
        posterUrl: null,
        year: null,
        genres: null,
        overview: null,
      };

      const candidates = await searchCandidatesByType(title, mediaType).catch(() => []);
      const match = pickMatchingCandidate({ title, year: null, mediaType, posterUrl: null }, candidates);
      if (match) {
        const clash = match.externalId
          ? await prisma.userMedia.findFirst({
              where: { userId, mediaType, externalId: match.externalId },
              select: { id: true },
            })
          : null;
        enriched = {
          externalId: clash ? null : match.externalId ?? null,
          externalSource: clash ? "manual" : match.externalSource || "manual",
          posterUrl: match.posterUrl ?? null,
          year: match.year ?? null,
          genres: match.genres?.length ? JSON.stringify(match.genres.slice(0, 10)) : null,
          overview: match.overview ? match.overview.slice(0, 10000) : null,
        };
      }

      media = await prisma.userMedia.create({
        data: {
          userId,
          mediaType,
          title,
          status,
          externalId: enriched.externalId,
          externalSource: enriched.externalSource,
          posterUrl: enriched.posterUrl,
          year: enriched.year,
          genres: enriched.genres,
          overview: enriched.overview,
        },
        select: { id: true, title: true, mediaType: true, status: true, posterUrl: true, year: true },
      });
      created = true;
    }

    let sourceAttached = false;
    let sourceReason: string | null = null;
    if (attachSource && url && isValidSourceUrl(url)) {
      const normalizedDomain = extractNormalizedDomain(url);
      if (!normalizedDomain || isCatalogueDomain(normalizedDomain)) {
        sourceReason = "Catalogue site added without watch/read tracking link.";
      } else {
        const sourceType = inferSourceTypeForMedia(url, mediaType);
        if (sourceType === "store") {
          sourceReason = "Storefront link skipped for automatic tracking.";
        } else {
          const existingSrc = await prisma.mediaSource.findFirst({
            where: { userMediaId: media.id, url },
            select: { id: true },
          });
          if (!existingSrc) {
            await prisma.mediaSource.create({
              data: {
                userMediaId: media.id,
                name: name || normalizedDomain,
                url,
                normalizedDomain,
                sourceType,
              },
            });
          }
          sourceAttached = true;
        }
      }
    }

    if (created || sourceAttached) {
      emitSyncChanged(userId, { source: "local" });
    }

    return NextResponse.json(
      {
        media,
        created,
        sourceAttached,
        sourceReason,
      },
      { status: created ? 201 : 200 }
    );
  } catch (error) {
    console.error("POST /api/extension/quick-add error:", error);
    return internalErrorResponse("Failed to quick-add title");
  }
}
