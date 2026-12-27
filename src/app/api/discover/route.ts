import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { getUserEcosystemPreferences, loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import {
  DISCOVERY_MODES,
  DISCOVERY_MODE_LABELS,
  runDiscoveryMode,
  type DiscoveryMode,
} from "@/lib/domain/discovery";
import {
  MOOD_PRESETS,
  TIME_BUDGET_PRESETS,
  applyDecisionRanking,
  buildFeedbackKey,
  summarizeDecisionFeedback,
} from "@/lib/domain/decision-engine";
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
    const mood = (url.searchParams.get("mood") ?? "").trim().toLowerCase() || null;
    const query = (url.searchParams.get("q") ?? "").slice(0, 200);
    const rawMax = Number(url.searchParams.get("maxMinutes"));
    const maxMinutes = Number.isFinite(rawMax) && rawMax > 0 ? Math.min(2400, rawMax) : null;
    const seedParam = Number(url.searchParams.get("seed"));
    const seed = Number.isFinite(seedParam) ? seedParam : undefined;

    const [items, prefs] = await Promise.all([
      loadUserMediaForDomain(userId),
      getUserEcosystemPreferences(userId),
    ]);

    const rawResults = runDiscoveryMode(items, mode, {
      query,
      maxMinutes,
      seed,
      limit: 60,
    });
    const genresById = new Map(items.map((i) => [i.id, i.genres]));
    const nowMs = Date.now();
    const feedback = prefs.recommendationFeedback ?? [];

    const ranked = applyDecisionRanking(
      rawResults.map((r, idx) => ({
        ...r,
        genres: r.id ? genresById.get(r.id) ?? [] : [],
        baseScore: 40 - idx,
      })),
      {
        feedback,
        mood,
        maxMinutes,
        nowMs,
      }
    ).slice(0, 18);

    const results = ranked.map(({ item, reasons, liked }) => ({
      id: item.id,
      title: item.title,
      mediaType: item.mediaType,
      posterUrl: item.posterUrl,
      year: item.year,
      rating: item.rating,
      estimatedHours: item.estimatedHours,
      reason: item.reason,
      reasons,
      genres: item.genres,
      liked,
      feedbackKey: buildFeedbackKey({ id: item.id ?? null, title: item.title, mediaType: item.mediaType }),
      inLibrary: item.inLibrary,
    }));

    return NextResponse.json({
      mode,
      mood,
      modes: DISCOVERY_MODES.map((id) => ({ id, ...DISCOVERY_MODE_LABELS[id] })),
      moods: MOOD_PRESETS.map((m) => ({ id: m.id, label: m.label })),
      timeBudgets: TIME_BUDGET_PRESETS,
      feedbackSummary: summarizeDecisionFeedback(feedback, nowMs),
      results,
    });
  } catch (err) {
    console.error("GET /api/discover error:", err);
    return internalErrorResponse("Failed to run discovery mode");
  }
}
