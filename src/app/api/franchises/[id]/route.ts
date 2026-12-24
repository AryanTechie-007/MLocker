import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { RELATION_TYPES } from "@/lib/domain/franchises";
import { SafeIdSchema } from "@/lib/domain/validation";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const AddEntrySchema = z.object({
  title: z.string().trim().min(1).max(200),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "game", "novel"]).default("movie"),
  relationType: z.enum(RELATION_TYPES).default("main"),
  isCanon: z.boolean().default(true),
  chronologicalOrder: z.number().int().min(0).max(10000).default(1),
  releaseOrder: z.number().int().min(0).max(10000).default(1),
  recommendedOrder: z.number().int().min(0).max(10000).default(1),
  userMediaId: SafeIdSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const idCheck = SafeIdSchema.safeParse(id);
    if (!idCheck.success) return validationErrorResponse(idCheck.error);
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const franchise = await prisma.franchise.findFirst({ where: { id, userId } });
    if (!franchise) return notFoundResponse("Franchise not found");

    const raw = await req.json().catch(() => null);
    const parsed = AddEntrySchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    if (parsed.data.userMediaId) {
      const owned = await prisma.userMedia.findFirst({
        where: { id: parsed.data.userMediaId, userId },
        select: { id: true },
      });
      if (!owned) return notFoundResponse("Media item not found");
    }

    const entry = await prisma.franchiseEntry.create({
      data: {
        franchiseId: id,
        title: parsed.data.title,
        mediaType: parsed.data.mediaType,
        relationType: parsed.data.relationType,
        isCanon: parsed.data.isCanon,
        chronologicalOrder: parsed.data.chronologicalOrder,
        releaseOrder: parsed.data.releaseOrder,
        recommendedOrder: parsed.data.recommendedOrder,
        userMediaId: parsed.data.userMediaId ?? null,
        notes: parsed.data.notes ?? null,
      },
    });
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    console.error("POST /api/franchises/[id] error:", err);
    return internalErrorResponse("Failed to add franchise entry");
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const idCheck = SafeIdSchema.safeParse(id);
    if (!idCheck.success) return validationErrorResponse(idCheck.error);
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const franchise = await prisma.franchise.findFirst({ where: { id, userId } });
    if (!franchise) return notFoundResponse("Franchise not found");

    const entryId = new URL(req.url).searchParams.get("entryId");
    if (entryId) {
      const e = await prisma.franchiseEntry.findFirst({
        where: { id: entryId, franchiseId: id },
      });
      if (!e) return notFoundResponse("Entry not found");
      await prisma.franchiseEntry.delete({ where: { id: entryId } });
      return NextResponse.json({ success: true });
    }

    await prisma.franchise.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/franchises/[id] error:", err);
    return internalErrorResponse("Failed to delete franchise");
  }
}
