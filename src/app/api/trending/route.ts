import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { fetchTrendingMovies } from "@/lib/api/discover";
import { internalErrorResponse, unauthorizedResponse } from "@/lib/api-response";

/**
 * GET /api/trending
 * Returns top trending movies from the key-free iTunes chart so Search & Add
 * shows live movie posters instead of an empty blank screen.
 */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const movies = await fetchTrendingMovies(18);
    return NextResponse.json({ movies });
  } catch (err) {
    console.error("GET /api/trending error:", err);
    return internalErrorResponse("Failed to fetch trending movies");
  }
}
