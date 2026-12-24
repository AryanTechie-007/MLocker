import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { parseJsonStringArray } from "@/lib/db/ecosystem-data";
import { isValidTimeZone } from "@/lib/domain/activity-stats";
import {
  buildWrappedSummary,
  buildWrappedSvgCard,
  type WrappedPeriodKind,
} from "@/lib/domain/wrapped";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";

export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const rawKind = url.searchParams.get("period") ?? "year";
    const kind: WrappedPeriodKind =
      rawKind === "month" || rawKind === "quarter" ? rawKind : "year";
    const year = Number(url.searchParams.get("year") ?? new Date().getUTCFullYear()) || new Date().getUTCFullYear();
    const value = Number(url.searchParams.get("value") ?? 1) || 1;
    const rawTz = url.searchParams.get("tz") ?? "UTC";
    const timeZone = isValidTimeZone(rawTz) ? rawTz : "UTC";

    const [mediaRows, sessions] = await Promise.all([
      prisma.userMedia.findMany({
        where: { userId },
        select: {
          id: true,
          mediaType: true,
          title: true,
          posterUrl: true,
          genres: true,
          status: true,
          rating: true,
          isFavorite: true,
          startDate: true,
          endDate: true,
          createdAt: true,
        },
      }),
      prisma.activitySession.findMany({
        where: { userId, isPrivate: false },
        select: {
          userMediaId: true,
          startedAt: true,
          activeSeconds: true,
          isPrivate: true,
          status: true,
        },
      }),
    ]);

    const items = mediaRows.map((m) => ({
      ...m,
      genres: parseJsonStringArray(m.genres),
    }));
    const summary = buildWrappedSummary(items, sessions, kind, year, value, timeZone);

    const svgLayout = url.searchParams.get("svg");
    if (svgLayout === "story" || svgLayout === "square") {
      const svg = buildWrappedSvgCard(summary, svgLayout);
      return new NextResponse(svg, {
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Content-Disposition": `attachment; filename="mlocker-wrapped-${kind}-${year}-${svgLayout}.svg"`,
        },
      });
    }

    return NextResponse.json({ summary });
  } catch (err) {
    console.error("GET /api/wrapped error:", err);
    return internalErrorResponse("Failed to generate wrapped recap");
  }
}
