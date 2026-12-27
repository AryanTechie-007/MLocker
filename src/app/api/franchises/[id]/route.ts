import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { FranchiseEntryInputSchema } from "@/lib/domain/franchise-engine";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const PatchFranchiseSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  addEntry: FranchiseEntryInputSchema.optional(),
  removeEntryId: z.string().trim().max(128).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const franchise = await prisma.franchise.findFirst({
      where: { id, userId },
      include: { entries: true },
    });
    if (!franchise) return notFoundResponse("Franchise not found");
    return NextResponse.json({ franchise });
  } catch (err) {
    console.error("GET /api/franchises/[id] error:", err);
    return internalErrorResponse("Failed to load franchise");
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;

    const existing = await prisma.franchise.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!existing) return notFoundResponse("Franchise not found");

    const raw = await req.json().catch(() => null);
    const parsed = PatchFranchiseSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    if (parsed.data.addEntry?.userMediaId) {
      const owned = await prisma.userMedia.findFirst({
        where: { id: parsed.data.addEntry.userMediaId, userId },
        select: { id: true },
      });
      if (!owned) return notFoundResponse("Referenced media item not found");
    }

    if (parsed.data.name !== undefined || parsed.data.description !== undefined) {
      await prisma.franchise.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        },
      });
    }

    if (parsed.data.addEntry) {
      const e = parsed.data.addEntry;
      await prisma.franchiseEntry.create({
        data: {
          franchiseId: existing.id,
          title: e.title,
          mediaType: e.mediaType,
          relationType: e.relationType,
          isCanon: e.isCanon,
          chronologicalOrder: e.chronologicalOrder,
          releaseOrder: e.releaseOrder,
          recommendedOrder: e.recommendedOrder,
          userMediaId: e.userMediaId ?? null,
          notes: e.notes ?? null,
        },
      });
    }

    if (parsed.data.removeEntryId) {
      await prisma.franchiseEntry.deleteMany({
        where: { id: parsed.data.removeEntryId, franchiseId: existing.id },
      });
    }

    const updated = await prisma.franchise.findFirst({
      where: { id: existing.id, userId },
      include: { entries: true },
    });
    return NextResponse.json({ franchise: updated });
  } catch (err) {
    console.error("PATCH /api/franchises/[id] error:", err);
    return internalErrorResponse("Failed to update franchise");
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;

    const res = await prisma.franchise.deleteMany({
      where: { id, userId },
    });
    if (res.count === 0) return notFoundResponse("Franchise not found");
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/franchises/[id] error:", err);
    return internalErrorResponse("Failed to delete franchise");
  }
}
