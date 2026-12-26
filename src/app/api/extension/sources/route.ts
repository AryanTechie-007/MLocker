import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTrackingAuth } from "@/lib/device-auth";
import { emitSyncChanged } from "@/lib/sync-events";
import { getTrackingPreferences } from "@/lib/db/tracking-preferences";
import {
  detectSourceType,
  extractNormalizedDomain,
  isCatalogueDomain,
  type SourceType,
} from "@/lib/domain/source-domain";
import { ExtensionLinkSourceSchema } from "@/lib/domain/validation";
import {
  unauthorizedResponse,
  notFoundResponse,
  badRequestResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const MAX_SOURCES = 2000;
const MAX_TITLES = 2000;

function inferSourceTypeForMedia(url: string, mediaType: string): SourceType {
  const detected = detectSourceType(url);
  if (detected !== "web") return detected;
  if (mediaType === "manga" || mediaType === "novel") return "reader";
  if (mediaType === "game") return "game";
  if (mediaType === "movie" || mediaType === "tv" || mediaType === "anime") return "stream";
  return "web";
}

/**
 * GET /api/extension/sources
 * The sites the extension may track: the "Where to watch / read / play"
 * links on the user's active/uncompleted titles (dropped and completed titles,
 * shops and catalogue pages such as IMDb or Letterboxd left out), plus whether
 * tracking is turned on and the user's trackable library titles for
 * quick 1-click linking from the extension popup.
 */
export async function GET(req: Request) {
  try {
    const auth = await getTrackingAuth(req);
    if (!auth) return unauthorizedResponse();
    const { userId } = auth;

    const [prefs, sources, titles] = await Promise.all([
      getTrackingPreferences(prisma, userId),
      prisma.mediaSource.findMany({
        where: {
          userMedia: { userId, status: { notIn: ["dropped", "completed"] } },
          sourceType: { not: "store" },
        },
        orderBy: { userMedia: { updatedAt: "desc" } },
        take: MAX_SOURCES,
        select: {
          id: true,
          url: true,
          normalizedDomain: true,
          name: true,
          userMedia: { select: { id: true, title: true, mediaType: true, status: true, posterUrl: true } },
        },
      }),
      prisma.userMedia.findMany({
        where: { userId, status: { notIn: ["dropped", "completed"] } },
        orderBy: { updatedAt: "desc" },
        take: MAX_TITLES,
        select: { id: true, title: true, mediaType: true, status: true },
      }),
    ]);

    return NextResponse.json({
      tracking: { enabled: prefs.enabled },
      sources: sources
        .filter((s) => s.normalizedDomain && !isCatalogueDomain(s.normalizedDomain))
        .map((s) => ({
          sourceId: s.id,
          sourceName: s.name,
          url: s.url,
          domain: s.normalizedDomain,
          userMediaId: s.userMedia.id,
          title: s.userMedia.title,
          mediaType: s.userMedia.mediaType,
          status: s.userMedia.status,
          posterUrl: s.userMedia.posterUrl,
        })),
      titles: titles.map((t) => ({
        userMediaId: t.id,
        title: t.title,
        mediaType: t.mediaType,
        status: t.status,
      })),
    });
  } catch (error) {
    console.error("GET /api/extension/sources error:", error);
    return internalErrorResponse("Failed to load sources");
  }
}

/**
 * POST /api/extension/sources
 * Links the current tab's URL/domain to one of the user's titles directly from
 * the extension popup, using the scoped extension device token.
 */
export async function POST(req: Request) {
  try {
    const auth = await getTrackingAuth(req);
    if (!auth) return unauthorizedResponse();
    const { userId } = auth;

    const rawBody = await req.json().catch(() => null);
    const parsed = ExtensionLinkSourceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return validationErrorResponse(parsed.error);
    }

    const { userMediaId, url, name } = parsed.data;
    const normalizedDomain = extractNormalizedDomain(url);
    if (!normalizedDomain) {
      return badRequestResponse(
        "Could not determine a valid website domain from that URL.",
        undefined,
        "INVALID_DOMAIN"
      );
    }
    if (isCatalogueDomain(normalizedDomain)) {
      return badRequestResponse(
        "Catalogue and reference sites (such as IMDb or Letterboxd) cannot be tracked as watch/read sources.",
        undefined,
        "UNTRACKABLE_DOMAIN"
      );
    }

    const mediaItem = await prisma.userMedia.findFirst({
      where: { id: userMediaId, userId },
      select: { id: true, title: true, mediaType: true, status: true },
    });
    if (!mediaItem) {
      return notFoundResponse("Media item not found or access denied");
    }

    const sourceType = inferSourceTypeForMedia(url, mediaItem.mediaType);
    if (sourceType === "store") {
      return badRequestResponse(
        "Storefront pages cannot be tracked as watch/read sources.",
        undefined,
        "UNTRACKABLE_DOMAIN"
      );
    }

    const existing = await prisma.mediaSource.findFirst({
      where: { userMediaId: mediaItem.id, url },
    });
    if (existing) {
      return NextResponse.json({ source: existing, deduplicated: true });
    }

    const source = await prisma.mediaSource.create({
      data: {
        userMediaId: mediaItem.id,
        name: name || normalizedDomain,
        url,
        normalizedDomain,
        sourceType,
      },
    });

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ source }, { status: 201 });
  } catch (error) {
    console.error("POST /api/extension/sources error:", error);
    return internalErrorResponse("Failed to link source");
  }
}
