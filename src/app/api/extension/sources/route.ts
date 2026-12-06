import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTrackingAuth } from "@/lib/device-auth";
import { getTrackingPreferences } from "@/lib/db/tracking-preferences";
import { isCatalogueDomain } from "@/lib/domain/source-domain";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";

const MAX_SOURCES = 2000;

/**
 * GET /api/extension/sources
 * The sites the extension may track: the "Where to watch / read / play"
 * links on the user's titles (dropped titles, shops and catalogue pages such
 * as IMDb or Letterboxd left out), plus whether
 * tracking is turned on. The extension only ever looks at tabs on these
 * domains.
 */
export async function GET(req: Request) {
  try {
    const auth = await getTrackingAuth(req);
    if (!auth) return unauthorizedResponse();
    const { userId } = auth;

    const [prefs, sources] = await Promise.all([
      getTrackingPreferences(prisma, userId),
      prisma.mediaSource.findMany({
        where: { userMedia: { userId, status: { not: "dropped" } }, sourceType: { not: "store" } },
        orderBy: { userMedia: { updatedAt: "desc" } },
        take: MAX_SOURCES,
        select: {
          id: true,
          url: true,
          normalizedDomain: true,
          name: true,
          userMedia: { select: { id: true, title: true, mediaType: true, posterUrl: true } },
        },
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
        posterUrl: s.userMedia.posterUrl,
      })),
    });
  } catch (error) {
    console.error("GET /api/extension/sources error:", error);
    return internalErrorResponse("Failed to load sources");
  }
}
