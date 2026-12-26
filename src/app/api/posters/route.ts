import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { clearPosterCache, getOrFetchCachedPoster } from "@/lib/poster-cache";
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
