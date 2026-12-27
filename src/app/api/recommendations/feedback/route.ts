import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { getUserEcosystemPreferences } from "@/lib/db/ecosystem-data";
import {
  DECISION_FEEDBACK_KINDS,
  DEFAULT_SNOOZE_MS,
  buildFeedbackKey,
  summarizeDecisionFeedback,
  upsertDecisionFeedback,
} from "@/lib/domain/decision-engine";
import {
  internalErrorResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const FeedbackPostSchema = z.object({
  id: z.string().trim().max(128).nullable().optional(),
  title: z.string().trim().max(200).default(""),
  mediaType: z.string().trim().max(32).default(""),
  kind: z.enum(DECISION_FEEDBACK_KINDS),
  genres: z.array(z.string().trim().max(60)).max(20).optional().default([]),
  snoozeDays: z.number().int().min(1).max(90).optional(),
});

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const prefs = await getUserEcosystemPreferences(userId);
    const feedback = prefs.recommendationFeedback ?? [];
    return NextResponse.json({
      feedback,
      summary: summarizeDecisionFeedback(feedback, Date.now()),
    });
  } catch (err) {
    console.error("GET /api/recommendations/feedback error:", err);
    return internalErrorResponse("Failed to load recommendation feedback");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = FeedbackPostSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const nowMs = Date.now();
    const d = parsed.data;
    const key =
      d.kind === "want_shorter" && !d.id && !d.title
        ? "pref:short"
        : buildFeedbackKey({ id: d.id ?? null, title: d.title || "preference", mediaType: d.mediaType });

    const snoozeUntilMs =
      d.kind === "not_in_mood"
        ? nowMs + (d.snoozeDays ? d.snoozeDays * 24 * 60 * 60 * 1000 : DEFAULT_SNOOZE_MS)
        : null;

    const current = await getUserEcosystemPreferences(userId);
    const updatedFeedback = upsertDecisionFeedback(current.recommendationFeedback ?? [], {
      key,
      title: d.title,
      mediaType: d.mediaType,
      kind: d.kind,
      genres: d.genres,
      updatedAtMs: nowMs,
      snoozeUntilMs,
    });

    const nextPrefs = { ...current, recommendationFeedback: updatedFeedback };
    await prisma.user.update({
      where: { id: userId },
      data: { ecosystemPreferences: JSON.stringify(nextPrefs) },
    });

    return NextResponse.json({
      feedback: updatedFeedback,
      summary: summarizeDecisionFeedback(updatedFeedback, nowMs),
    });
  } catch (err) {
    console.error("POST /api/recommendations/feedback error:", err);
    return internalErrorResponse("Failed to save recommendation feedback");
  }
}

export async function DELETE(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const clearAll = url.searchParams.get("all") === "1";
    const key = url.searchParams.get("key");

    const current = await getUserEcosystemPreferences(userId);
    const updatedFeedback = clearAll
      ? []
      : key
        ? (current.recommendationFeedback ?? []).filter((f) => f.key !== key)
        : current.recommendationFeedback ?? [];

    const nextPrefs = { ...current, recommendationFeedback: updatedFeedback };
    await prisma.user.update({
      where: { id: userId },
      data: { ecosystemPreferences: JSON.stringify(nextPrefs) },
    });

    return NextResponse.json({
      feedback: updatedFeedback,
      summary: summarizeDecisionFeedback(updatedFeedback, Date.now()),
    });
  } catch (err) {
    console.error("DELETE /api/recommendations/feedback error:", err);
    return internalErrorResponse("Failed to clear recommendation feedback");
  }
}
