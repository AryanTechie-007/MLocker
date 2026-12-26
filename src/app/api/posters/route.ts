import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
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

    const rows = await prisma.userMedia.findMany({
      where: { userId, posterUrl: { not: null } },
      select: { posterUrl: true },
    });
    const urls = rows.map((r) => r.posterUrl).filter((u): u is string => Boolean(u));
    const stats = await warmPosterUrls(urls, 6);
    return NextResponse.json(stats);
  } catch (err) {
    console.error("POST /api/posters error:", err);
    return internalErrorResponse("Failed to cache library posters");
  }
}

export async function DELETE() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const { removed, freedBytes } = clearPosterCache();
    return NextResponse.json({
      removed,
      freedMb: Number((freedBytes / 1024 / 1024).toFixed(2)),
    });
  } catch (err) {
    console.error("DELETE /api/posters error:", err);
    return internalErrorResponse("Failed to clear poster cache");
  }
}
