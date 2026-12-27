import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { listTitleHistory, recomputeTitleCounters } from "@/lib/db/media-history";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const UpdateUnitSchema = z.object({
  name: z.string().trim().min(1).max(300).optional(),
  durationMinutes: z.number().int().min(0).max(100000).nullable().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; unitId: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = UpdateUnitSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { id, unitId } = await context.params;
    const existing = await prisma.mediaUnit.findFirst({
      where: { id: unitId, userId, userMediaId: id, deletedAt: null },
    });
    if (!existing) return notFoundResponse("Media unit not found");

    const updated = await prisma.mediaUnit.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.durationMinutes !== undefined
          ? { durationMinutes: parsed.data.durationMinutes }
          : {}),
      },
    });
    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ unit: updated });
  } catch (err) {
    console.error("PATCH /api/media/[id]/units/[unitId] error:", err);
    return internalErrorResponse("Failed to update media unit");
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; unitId: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const { id, unitId } = await context.params;
    const existing = await prisma.mediaUnit.findFirst({
      where: { id: unitId, userId, userMediaId: id, deletedAt: null },
    });
    if (!existing) return notFoundResponse("Media unit not found");

    await prisma.$transaction(async (tx) => {
      await tx.mediaUnit.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
      });
      await recomputeTitleCounters(userId, id, tx);
    });

    const history = await listTitleHistory(userId, id);
    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json(history);
  } catch (err) {
    console.error("DELETE /api/media/[id]/units/[unitId] error:", err);
    return internalErrorResponse("Failed to remove media unit");
  }
}
