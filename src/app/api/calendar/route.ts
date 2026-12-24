import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { isValidTimeZone } from "@/lib/domain/activity-stats";
import { buildIcsCalendar, groupEventsByDay, type CalendarEvent } from "@/lib/domain/calendar";
import { SafeIdSchema } from "@/lib/domain/validation";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const CreatePlannedEntrySchema = z.object({
  userMediaId: SafeIdSchema.nullable().optional(),
  title: z.string().trim().min(1).max(200),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "game", "novel"]).default("movie"),
  scheduledAt: z.string().datetime(),
  label: z.string().trim().max(120).optional().nullable(),
  kind: z.enum(["session", "release"]).default("session"),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const format = url.searchParams.get("format") ?? "json";
    const rawTz = url.searchParams.get("tz") ?? "UTC";
    const timeZone = isValidTimeZone(rawTz) ? rawTz : "UTC";

    const [planned, completedMedia] = await Promise.all([
      prisma.plannedEntry.findMany({
        where: { userId },
        orderBy: { scheduledAt: "asc" },
      }),
      prisma.userMedia.findMany({
        where: { userId, status: "completed", endDate: { not: null } },
        select: { id: true, title: true, mediaType: true, endDate: true },
        orderBy: { endDate: "desc" },
        take: 200,
      }),
    ]);

    const events: CalendarEvent[] = [
      ...planned.map((p) => ({
        id: p.id,
        title: p.title,
        mediaType: p.mediaType,
        at: p.scheduledAt.toISOString(),
        label: p.label || (p.kind === "release" ? "Release" : "Planned session"),
        kind: p.kind === "release" ? ("release" as const) : ("session" as const),
        completed: p.completed,
        userMediaId: p.userMediaId,
      })),
      ...completedMedia
        .filter((m): m is typeof m & { endDate: Date } => m.endDate !== null)
        .map((m) => ({
          id: `comp-${m.id}`,
          title: m.title,
          mediaType: m.mediaType,
          at: m.endDate.toISOString(),
          label: "Completed",
          kind: "completed" as const,
          userMediaId: m.id,
        })),
    ].sort((a, b) => a.at.localeCompare(b.at));

    if (format === "ics") {
      return new NextResponse(buildIcsCalendar(events), {
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": 'attachment; filename="mlocker-calendar.ics"',
        },
      });
    }

    return NextResponse.json({ events, byDay: groupEventsByDay(events, timeZone) });
  } catch (err) {
    console.error("GET /api/calendar error:", err);
    return internalErrorResponse("Failed to load calendar");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = CreatePlannedEntrySchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    if (parsed.data.userMediaId) {
      const owned = await prisma.userMedia.findFirst({
        where: { id: parsed.data.userMediaId, userId },
        select: { id: true },
      });
      if (!owned) return notFoundResponse("Media item not found");
    }

    const entry = await prisma.plannedEntry.create({
      data: {
        userId,
        userMediaId: parsed.data.userMediaId ?? null,
        title: parsed.data.title,
        mediaType: parsed.data.mediaType,
        scheduledAt: new Date(parsed.data.scheduledAt),
        label: parsed.data.label ?? null,
        kind: parsed.data.kind,
        notes: parsed.data.notes ?? null,
      },
    });
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    console.error("POST /api/calendar error:", err);
    return internalErrorResponse("Failed to create calendar entry");
  }
}

export async function DELETE(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const check = SafeIdSchema.safeParse(id);
    if (!check.success) return validationErrorResponse(check.error);

    const existing = await prisma.plannedEntry.findFirst({ where: { id, userId } });
    if (!existing) return notFoundResponse("Calendar entry not found");
    await prisma.plannedEntry.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/calendar error:", err);
    return internalErrorResponse("Failed to delete calendar entry");
  }
}
