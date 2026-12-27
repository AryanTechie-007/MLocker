import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { computeAnnualRecap, formatRecapMarkdown, type RatingDriftPair } from "@/lib/domain/annual-recap";
import {
  internalErrorResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const QuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

function parseGenres(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === "string");
  } catch {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const parsed = QuerySchema.safeParse({
      year: url.searchParams.get("year") ?? undefined,
    });
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const year = parsed.data.year ?? new Date().getFullYear();
    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year + 1, 0, 1));

    const [mediaRows, sessionRows, unitCompletions, rewatchEvents, ratingRows] = await Promise.all([
      prisma.userMedia.findMany({
        where: { userId },
        select: {
          id: true,
          title: true,
          mediaType: true,
          status: true,
          rating: true,
          genres: true,
          repeatCount: true,
          updatedAt: true,
          endDate: true,
        },
      }),
      prisma.activitySession.findMany({
        where: {
          userId,
          status: { in: ["completed", "recovered", "abandoned"] },
          startedAt: { gte: start, lt: end },
        },
        select: { startedAt: true, activeSeconds: true },
      }),
      prisma.mediaEvent.count({
        where: {
          userId,
          type: "completed",
          deletedAt: null,
          occurredAt: { gte: start, lt: end },
        },
      }),
      prisma.mediaEvent.count({
        where: {
          userId,
          type: "restarted",
          deletedAt: null,
          occurredAt: { gte: start, lt: end },
        },
      }),
      prisma.ratingHistory.findMany({
        where: { userId },
        orderBy: { recordedAt: "asc" },
        select: { userMediaId: true, rating: true },
      }),
    ]);

    const ratingsByMedia = new Map<string, number[]>();
    for (const r of ratingRows) {
      if (typeof r.rating !== "number") continue;
      const list = ratingsByMedia.get(r.userMediaId) ?? [];
      list.push(r.rating);
      ratingsByMedia.set(r.userMediaId, list);
    }
    const ratingDrifts: RatingDriftPair[] = [];
    for (const list of ratingsByMedia.values()) {
      if (list.length >= 2) {
        ratingDrifts.push({ firstRating: list[0], latestRating: list[list.length - 1] });
      }
    }

    const recap = computeAnnualRecap(
      year,
      mediaRows.map((m) => {
        const dt = m.endDate ?? m.updatedAt;
        return {
          id: m.id,
          title: m.title,
          mediaType: m.mediaType,
          status: m.status,
          rating: m.rating,
          genres: parseGenres(m.genres),
          repeatCount: m.repeatCount,
          updatedYear: dt.getUTCFullYear(),
          updatedMonth: dt.getUTCMonth() + 1,
        };
      }),
      sessionRows.map((s) => ({
        year: s.startedAt.getUTCFullYear(),
        month: s.startedAt.getUTCMonth() + 1,
        activeSeconds: s.activeSeconds,
      })),
      unitCompletions,
      rewatchEvents,
      ratingDrifts
    );

    return NextResponse.json({ recap, markdown: formatRecapMarkdown(recap) });
  } catch (err) {
    console.error("GET /api/stats/recap error:", err);
    return internalErrorResponse("Failed to compute annual recap");
  }
}
