import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const CreateReleaseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  scheduledAt: z.string().datetime(),
  notes: z.string().trim().max(500).nullable().optional(),
  userMediaId: z.string().trim().max(128).nullable().optional(),
});

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const entries = await prisma.plannedEntry.findMany({
      where: { userId, kind: "release", completed: false },
      orderBy: { scheduledAt: "asc" },
      take: 25,
    });
    return NextResponse.json({ releases: entries });
  } catch (err) {
    console.error("GET /api/releases error:", err);
    return internalErrorResponse("Failed to load release calendar");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = CreateReleaseSchema.safeParse(raw);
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
        scheduledAt: new Date(parsed.data.scheduledAt),
        kind: "release",
        notes: parsed.data.notes ?? null,
      },
    });
    return NextResponse.json({ release: entry }, { status: 201 });
  } catch (err) {
    console.error("POST /api/releases error:", err);
    return internalErrorResponse("Failed to save release reminder");
  }
}

export async function DELETE(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const id = new URL(req.url).searchParams.get("id");
    if (!id) return notFoundResponse("Release reminder not found");

    const existing = await prisma.plannedEntry.findFirst({
      where: { id, userId, kind: "release" },
      select: { id: true },
    });
    if (!existing) return notFoundResponse("Release reminder not found");

    await prisma.plannedEntry.delete({ where: { id: existing.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/releases error:", err);
    return internalErrorResponse("Failed to delete release reminder");
  }
}
