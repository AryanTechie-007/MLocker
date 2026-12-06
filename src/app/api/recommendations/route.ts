import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { unauthorizedResponse, validationErrorResponse, internalErrorResponse } from "@/lib/api-response";
import { parseGenres } from "@/lib/media-display";
import { RECOMMENDABLE_TYPES, type RecommendableType } from "@/lib/domain/recommendations";
import { buildRecommendations, recommendableTypes, type LibraryTasteItem } from "@/lib/db/recommendations";
import {
  discoverBooks,
  discoverGames,
  discoverKitsu,
  discoverMovies,
  kitsuCategories,
  tvShowPool,
} from "@/lib/api/discover";

/** Titles read to learn taste: the most recently touched ones that say something. */
const TASTE_SAMPLE = 1000;

const QuerySchema = z.object({
  type: z.enum(RECOMMENDABLE_TYPES as [RecommendableType, ...RecommendableType[]]).optional(),
});

/**
 * GET /api/recommendations?type=movie
 * Popular titles from free catalogues in the genres the user rates and
 * favourites most, minus what they already have. Without `type`, answers for
 * the type with the strongest taste signal. `types` lists every type that
 * has enough signal, strongest first.
 */
export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const parsed = QuerySchema.safeParse({ type: url.searchParams.get("type") || undefined });
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const rows = await prisma.userMedia.findMany({
      where: {
        userId,
        mediaType: { in: RECOMMENDABLE_TYPES },
        OR: [{ rating: { gt: 0 } }, { isFavorite: true }, { status: { in: ["completed", "in_progress", "dropped"] } }],
      },
      orderBy: { updatedAt: "desc" },
      take: TASTE_SAMPLE,
      select: {
        mediaType: true,
        genres: true,
        rating: true,
        isFavorite: true,
        status: true,
        externalId: true,
        externalSource: true,
      },
    });
    const items: LibraryTasteItem[] = rows.map((r) => ({ ...r, genres: parseGenres(r.genres) }));

    const types = recommendableTypes(items);
    const type = parsed.data.type ?? types[0];
    if (!type) {
      return NextResponse.json({ types: [], mediaType: null, because: [], items: [] });
    }

    const owned = await prisma.userMedia.findMany({
      where: { userId, mediaType: type },
      select: { mediaType: true, title: true, externalId: true },
    });

    const result = await buildRecommendations(type, items, owned, {
      kitsuCategories,
      discoverKitsu,
      discoverBooks,
      discoverMovies,
      tvShowPool: () => tvShowPool(),
      discoverGames: (genre) => discoverGames(genre),
    });

    return NextResponse.json({ types, ...result });
  } catch (error) {
    console.error("GET /api/recommendations error:", error);
    return internalErrorResponse("Failed to load recommendations");
  }
}
