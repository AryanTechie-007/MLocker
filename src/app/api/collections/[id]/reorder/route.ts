import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { emitSyncChanged } from "@/lib/sync-events";
import { SafeIdSchema } from "@/lib/domain/validation";
import {
  badRequestResponse,
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const ReorderSchema = z
  .object({
    orderedMediaIds: z.array(SafeIdSchema).min(1).max(2000),
  })
  .strict();

/**
 * POST /api/collections/[id]/reorder
 * Atomically updates the display order of items inside an owned collection.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: collectionId } = await params;
    const idCheck = SafeIdSchema.safeParse(collectionId);
    if (!idCheck.success) return validationErrorResponse(idCheck.error);

    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const collection = await prisma.collection.findFirst({
      where: { id: collectionId, userId },
      include: { items: { select: { userMediaId: true } } },
    });
    if (!collection) return notFoundResponse("Collection not found");

    const rawBody = await req.json().catch(() => null);
    const parsed = ReorderSchema.safeParse(rawBody);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const existingSet = new Set(collection.items.map((i) => i.userMediaId));
    const uniqueOrdered: string[] = [];
    const seen = new Set<string>();
    for (const mid of parsed.data.orderedMediaIds) {
      if (existingSet.has(mid) && !seen.has(mid)) {
        seen.add(mid);
        uniqueOrdered.push(mid);
      }
    }
    if (uniqueOrdered.length === 0) {
      return badRequestResponse("No valid collection items provided");
    }

    // Preserve any items omitted by caller at the end in their previous order.
    for (const item of collection.items) {
      if (!seen.has(item.userMediaId)) {
        uniqueOrdered.push(item.userMediaId);
      }
    }

    await prisma.$transaction(
      uniqueOrdered.map((userMediaId, order) =>
        prisma.collectionItem.updateMany({
          where: { collectionId, userMediaId },
          data: { order },
        })
      )
    );
    await prisma.collection.update({
      where: { id: collectionId },
      data: { updatedAt: new Date() },
    });

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ success: true, count: uniqueOrdered.length });
  } catch (err) {
    console.error("POST /api/collections/[id]/reorder error:", err);
    return internalErrorResponse("Failed to reorder collection");
  }
}
