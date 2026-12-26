import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { fetchTrendingMovies } from "@/lib/api/discover";
import {
  clearPosterCache,
  getOrFetchCachedPoster,
  warmPosterUrls,
} from "@/lib/poster-cache";
import {
  badRequestResponse,
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
} from "@/lib/api-response";

const ClearCacheScopeSchema = z.enum(["all", "non-library"]).default("all");

export async function GET(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorizedResponse();

  const { searchParams } = new URL(req.url);
  const target = searchParams.get("url") || "";
  if (!target.trim()) {
    return badRequestResponse("Missing poster url", "MISSING_URL");
  }

  const cached = await getOrFetchCachedPoster(target.trim());
  if (!cached) {
    return notFoundResponse("Poster unavailable");
  }

  return new NextResponse(new Uint8Array(cached.bytes), {
    status: 200,
    headers: {
      "Content-Type": cached.contentType,
      "Cache-Control": "private, max-age=604800, immutable",
      "X-MLocker-Poster-Cache": cached.cacheHit ? "HIT" : "MISS",
    },
  });
}

export async function POST() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const [rows, trending] = await Promise.all([
      prisma.userMedia.findMany({
        where: { userId, posterUrl: { not: null } },
        select: { posterUrl: true },
      }),
      fetchTrendingMovies(18).catch(() => []),
    ]);

    const libraryUrls = rows.map((r) => r.posterUrl).filter((u): u is string => Boolean(u));
    const trendingUrls = trending.map((m) => m.posterUrl).filter((u): u is string => Boolean(u));
    const stats = await warmPosterUrls([...libraryUrls, ...trendingUrls], 8);
    return NextResponse.json({
      ...stats,
      libraryCount: new Set(libraryUrls.map((u) => u.trim()).filter(Boolean)).size,
      trendingCount: new Set(trendingUrls.map((u) => u.trim()).filter(Boolean)).size,
    });
  } catch (err) {
    console.error("POST /api/posters error:", err);
    return internalErrorResponse("Failed to cache posters");
  }
}

export async function DELETE(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const { searchParams } = new URL(req.url);
    const rawScope = searchParams.get("scope") ?? "all";
    const parsedScope = ClearCacheScopeSchema.safeParse(rawScope);
    if (!parsedScope.success) {
      return badRequestResponse(
        'Invalid cache scope. Use "all" or "non-library".',
        parsedScope.error.issues,
        "INVALID_SCOPE"
      );
    }

    const scope = parsedScope.data;
    let preserveUrls: string[] | undefined;
    if (scope === "non-library") {
      const rows = await prisma.userMedia.findMany({
        where: { userId, posterUrl: { not: null } },
        select: { posterUrl: true },
      });
      preserveUrls = rows.map((r) => r.posterUrl).filter((u): u is string => Boolean(u));
    }

    const { removed, freedBytes, preserved } = clearPosterCache(
      preserveUrls ? { preserveUrls } : undefined
    );
    return NextResponse.json({
      scope,
      removed,
      preserved,
      freedMb: Number((freedBytes / 1024 / 1024).toFixed(2)),
    });
  } catch (err) {
    console.error("DELETE /api/posters error:", err);
    return internalErrorResponse("Failed to clear poster cache");
  }
}
