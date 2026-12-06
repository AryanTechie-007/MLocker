import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import {
  unauthorizedResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const MEDIA_TYPES = ["movie", "tv", "anime", "manga", "game", "novel"] as const;
const STATUSES = ["plan_to_consume", "in_progress", "completed", "on_hold", "dropped"] as const;

function zeroStatuses(): Record<string, number> {
  return Object.fromEntries(STATUSES.map((s) => [s, 0]));
}

/** Genres are stored as a JSON array (older rows: a comma-separated string). */
function parseGenres(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map((g) => String(g).trim()).filter(Boolean);
  } catch {
    // fall through to comma-separated
  }
  return raw.split(",").map((g) => g.trim()).filter(Boolean);
}

/**
 * GET /api/stats
 * Library composition. Counts and sums run as database aggregations; only the
 * genres column is read per row (it's JSON, so it can't be grouped in SQL).
 */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) {
      return unauthorizedResponse();
    }

    const where = { userId };
    const [byTypeStatus, sums, rated, favoriteCount, ratingGroups, genreRows] = await Promise.all([
      prisma.userMedia.groupBy({ by: ["mediaType", "status"], where, _count: { _all: true } }),
      prisma.userMedia.aggregate({
        where,
        _sum: { hoursPlayed: true, watchedEpisodes: true, readChapters: true },
      }),
      prisma.userMedia.aggregate({
        where: { ...where, rating: { not: null } },
        _avg: { rating: true },
        _count: { rating: true },
      }),
      prisma.userMedia.count({ where: { ...where, isFavorite: true } }),
      prisma.userMedia.groupBy({
        by: ["rating"],
        where: { ...where, rating: { not: null } },
        _count: { _all: true },
      }),
      prisma.userMedia.findMany({
        where: { ...where, genres: { not: null } },
        select: { genres: true },
      }),
    ]);

    const mediaTypeCounts: Record<string, number> = Object.fromEntries(MEDIA_TYPES.map((t) => [t, 0]));
    const statusCounts = zeroStatuses();
    const statusByType: Record<string, Record<string, number>> = Object.fromEntries(
      MEDIA_TYPES.map((t) => [t, zeroStatuses()])
    );
    let totalTracked = 0;

    for (const row of byTypeStatus) {
      const n = row._count._all;
      totalTracked += n;
      if (row.mediaType in mediaTypeCounts) mediaTypeCounts[row.mediaType] += n;
      if (row.status in statusCounts) statusCounts[row.status] += n;
      if (statusByType[row.mediaType] && row.status in statusByType[row.mediaType]) {
        statusByType[row.mediaType][row.status] += n;
      }
    }

    const ratingHistogram: Record<number, number> = {
      1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0,
    };
    for (const row of ratingGroups) {
      const rounded = Math.round(row.rating ?? 0);
      if (rounded >= 1 && rounded <= 10) ratingHistogram[rounded] += row._count._all;
    }

    const genreCounts = new Map<string, number>();
    for (const row of genreRows) {
      for (const genre of parseGenres(row.genres ?? "")) {
        genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
      }
    }
    const topGenres = [...genreCounts.entries()]
      .map(([genre, count]) => ({ genre, count }))
      .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre))
      .slice(0, 8);

    const ratedCount = rated._count.rating;
    const averageRating =
      ratedCount > 0 && rated._avg.rating !== null
        ? parseFloat(rated._avg.rating.toFixed(1))
        : 0;

    const stats = {
      totalTracked,
      mediaTypeCounts,
      statusCounts,
      statusByType,
      totalHoursPlayed: Math.round((sums._sum.hoursPlayed ?? 0) * 10) / 10,
      totalEpisodesWatched: sums._sum.watchedEpisodes ?? 0,
      totalChaptersRead: sums._sum.readChapters ?? 0,
      averageRating,
      ratedCount,
      favoriteCount,
      ratingHistogram,
      topGenres,
    };

    return NextResponse.json({ stats });
  } catch (error) {
    console.error("GET /api/stats error:", error);
    return internalErrorResponse("Failed to calculate media statistics");
  }
}
