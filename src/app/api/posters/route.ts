import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { getOrFetchCachedPoster } from "@/lib/poster-cache";
import {
  badRequestResponse,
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
