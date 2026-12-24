import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { buildUniversalTimeline, groupTimelineByMonth } from "@/lib/domain/timeline";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const [media, ratingHistory, journalEntries, sessions] = await Promise.all([
      prisma.userMedia.findMany({
        where: { userId },
        select: {
          id: true,
          title: true,
          mediaType: true,
          posterUrl: true,
          status: true,
          rating: true,
          review: true,
          startDate: true,
          endDate: true,
          createdAt: true,
        },
        take: 1000,
      }),
      prisma.ratingHistory.findMany({
        where: { userId },
        orderBy: { recordedAt: "desc" },
        take: 300,
      }),
      prisma.journalEntry.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      prisma.activitySession.findMany({
        where: { userId, isPrivate: false },
        orderBy: { startedAt: "desc" },
        take: 300,
        select: {
          id: true,
          userMediaId: true,
          startedAt: true,
          activeSeconds: true,
          status: true,
          isPrivate: true,
          notes: true,
        },
      }),
    ]);

    const events = buildUniversalTimeline({ media, ratingHistory, journalEntries, sessions }, 150);
    return NextResponse.json({ events, groups: groupTimelineByMonth(events) });
  } catch (err) {
    console.error("GET /api/timeline error:", err);
    return internalErrorResponse("Failed to load timeline");
  }
}
