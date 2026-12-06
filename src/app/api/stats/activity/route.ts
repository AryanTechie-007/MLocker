import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";
import {
  addDays,
  buildHeatmap,
  isValidTimeZone,
  localDayKey,
  monthlyTotals,
  secondsByDay,
  streaks,
  sumBetween,
  weeklyTotals,
} from "@/lib/domain/activity-stats";

/** Heatmap covers 53 weeks; a little extra so the first column is complete. */
const LOOKBACK_DAYS = 380;

/**
 * GET /api/stats/activity?tz=Europe/London
 * Observed active time from tracked and manual sessions: calendar heatmap,
 * weekly and monthly totals, streaks and the titles with the most time.
 * Days are counted in the caller's time zone (falls back to UTC).
 */
export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const tzParam = new URL(req.url).searchParams.get("tz") || "UTC";
    const timeZone = isValidTimeZone(tzParam) ? tzParam : "UTC";
    const now = new Date();
    const counted = { userId, status: { not: "abandoned" }, activeSeconds: { gt: 0 } };

    const [recent, allTime, byTitle] = await Promise.all([
      prisma.activitySession.findMany({
        where: { ...counted, startedAt: { gte: new Date(now.getTime() - LOOKBACK_DAYS * 86400000) } },
        select: { startedAt: true, activeSeconds: true },
      }),
      prisma.activitySession.aggregate({
        where: counted,
        _sum: { activeSeconds: true },
        _count: { _all: true },
      }),
      prisma.activitySession.groupBy({
        by: ["userMediaId"],
        where: counted,
        _sum: { activeSeconds: true },
        _count: { _all: true },
        orderBy: { _sum: { activeSeconds: "desc" } },
        take: 8,
      }),
    ]);

    const titles = await prisma.userMedia.findMany({
      where: { userId, id: { in: byTitle.map((t) => t.userMediaId) } },
      select: { id: true, title: true, mediaType: true, posterUrl: true },
    });
    const titleById = new Map(titles.map((t) => [t.id, t]));

    const byDay = secondsByDay(recent, timeZone);
    const today = localDayKey(now, timeZone);
    const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));

    return NextResponse.json({
      timeZone,
      today,
      heatmap: buildHeatmap(byDay, today, 53),
      weekly: weeklyTotals(byDay, today, 12),
      monthly: monthlyTotals(byDay, today, 12),
      streaks: streaks(byDay, today),
      totals: {
        today: byDay.get(today) ?? 0,
        week: sumBetween(byDay, monday, today),
        month: sumBetween(byDay, `${today.slice(0, 7)}-01`, today),
        year: sumBetween(byDay, `${today.slice(0, 4)}-01-01`, today),
        allTime: allTime._sum.activeSeconds ?? 0,
        sessions: allTime._count._all,
      },
      topTitles: byTitle
        .filter((t) => titleById.has(t.userMediaId))
        .map((t) => ({
          ...titleById.get(t.userMediaId)!,
          seconds: t._sum.activeSeconds ?? 0,
          sessions: t._count._all,
        })),
    });
  } catch (error) {
    console.error("GET /api/stats/activity error:", error);
    return internalErrorResponse("Failed to calculate activity");
  }
}
