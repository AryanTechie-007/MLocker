import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import {
  DISCOVERY_MODES,
  DISCOVERY_MODE_LABELS,
  runDiscoveryMode,
  type DiscoveryMode,
} from "@/lib/domain/discovery";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";

export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const rawMode = url.searchParams.get("mode") ?? "similar_to_favourites";
    const mode: DiscoveryMode = (DISCOVERY_MODES as readonly string[]).includes(rawMode)
      ? (rawMode as DiscoveryMode)
      : "similar_to_favourites";
    const query = (url.searchParams.get("q") ?? "").slice(0, 200);
    const rawMax = Number(url.searchParams.get("maxMinutes"));
    const maxMinutes = Number.isFinite(rawMax) && rawMax > 0 ? Math.min(2400, rawMax) : null;
    const seedParam = Number(url.searchParams.get("seed"));
    const seed = Number.isFinite(seedParam) ? seedParam : undefined;

    const items = await loadUserMediaForDomain(userId);
    const results = runDiscoveryMode(items, mode, { query, maxMinutes, seed, limit: 18 });

    return NextResponse.json({
      mode,
      modes: DISCOVERY_MODES.map((id) => ({ id, ...DISCOVERY_MODE_LABELS[id] })),
      results,
    });
  } catch (err) {
    console.error("GET /api/discover error:", err);
    return internalErrorResponse("Failed to run discovery mode");
  }
}
