import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";
import { buildSchedule } from "@/lib/db/up-next";
import { fetchAnimeSchedule, fetchGameRelease, fetchTvSchedule } from "@/lib/api/schedule";

/** Cap on provider lookups per request (most recently updated titles first). */
const MAX_ITEMS = 60;

/**
 * GET /api/up-next
 * The next episode to watch for shows in progress, and upcoming episodes and
 * releases for titles in the user's library.
 */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const items = await prisma.userMedia.findMany({
      where: {
        userId,
        externalId: { not: null },
        status: { not: "dropped" },
        OR: [
          { mediaType: "tv", externalSource: "tvmaze" },
          { mediaType: "anime", externalSource: "kitsu" },
          { mediaType: "game", externalSource: "steam" },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: MAX_ITEMS,
      select: {
        id: true,
        title: true,
        posterUrl: true,
        mediaType: true,
        externalId: true,
        externalSource: true,
        status: true,
        watchedEpisodes: true,
      },
    });

    const schedule = await buildSchedule(items, {
      tv: fetchTvSchedule,
      anime: fetchAnimeSchedule,
      game: fetchGameRelease,
    });

    return NextResponse.json(schedule);
  } catch (error) {
    console.error("GET /api/up-next error:", error);
    return internalErrorResponse("Failed to load upcoming episodes");
  }
}
