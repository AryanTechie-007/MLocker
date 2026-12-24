import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import { buildBacklogOverview } from "@/lib/domain/backlog";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";

export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const mood = (url.searchParams.get("mood") ?? "").slice(0, 200);
    const rawMax = Number(url.searchParams.get("maxMinutes"));
    const maxMinutes = Number.isFinite(rawMax) && rawMax > 0 ? Math.min(2400, rawMax) : null;

    const ninetyDaysAgo = new Date(Date.now() - 90 * 86400000);
    const [items, recentAgg] = await Promise.all([
      loadUserMediaForDomain(userId),
      prisma.activitySession.aggregate({
        where: {
          userId,
          startedAt: { gte: ninetyDaysAgo },
          status: { notIn: ["active", "paused"] },
        },
        _sum: { activeSeconds: true },
      }),
    ]);

    const overview = buildBacklogOverview(items, recentAgg._sum.activeSeconds ?? 0, {
      mood,
      maxMinutes,
    });
    return NextResponse.json({ overview });
  } catch (err) {
    console.error("GET /api/backlog error:", err);
    return internalErrorResponse("Failed to compute backlog intelligence");
  }
}
