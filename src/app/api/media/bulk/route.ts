import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { emitSyncChanged } from "@/lib/sync-events";
import { BulkMediaActionSchema } from "@/lib/domain/validation";
import {
  unauthorizedResponse,
  validationErrorResponse,
  notFoundResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/**
 * POST /api/media/bulk
 * Applies one action to many library titles: set status, favorite on/off,
 * add to a list, or remove. Every action is limited to the signed-in user's
 * own titles; ids that aren't theirs are ignored and reported as "skipped".
 */
export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return validationErrorResponse(
        new ZodError([{ code: "custom", message: "Invalid or missing JSON request body", path: [] }])
      );
    }
    const parsed = BulkMediaActionSchema.safeParse(rawBody);
    if (!parsed.success) return validationErrorResponse(parsed.error);
    const body = parsed.data;

    // Tenant isolation: only ever touch ids that belong to this user.
    const owned = await prisma.userMedia.findMany({
      where: { id: { in: body.ids }, userId },
      select: { id: true },
    });
    const ownedIds = owned.map((o) => o.id);
    const skipped = body.ids.length - ownedIds.length;

    if (body.action === "addToCollection") {
      const collection = await prisma.collection.findFirst({
        where: { id: body.collectionId, userId },
        select: { id: true },
      });
      if (!collection) return notFoundResponse("Collection not found");

      const added = await prisma.$transaction(async (tx) => {
        const existing = await tx.collectionItem.findMany({
          where: { collectionId: collection.id, userMediaId: { in: ownedIds } },
          select: { userMediaId: true },
        });
        const already = new Set(existing.map((e) => e.userMediaId));
        const toAdd = ownedIds.filter((id) => !already.has(id));
        if (toAdd.length === 0) return 0;
        const count = await tx.collectionItem.count({ where: { collectionId: collection.id } });
        await tx.collectionItem.createMany({
          data: toAdd.map((userMediaId, i) => ({
            collectionId: collection.id,
            userMediaId,
            order: count + i,
          })),
        });
        await tx.collection.update({ where: { id: collection.id }, data: { updatedAt: new Date() } });
        return toAdd.length;
      });
      if (added > 0) emitSyncChanged(userId, { source: "local" });
      return NextResponse.json({
        action: body.action,
        updated: added,
        alreadyInList: ownedIds.length - added,
        skipped,
      });
    }

    if (ownedIds.length === 0) {
      return NextResponse.json({ action: body.action, updated: 0, skipped });
    }

    const where = { id: { in: ownedIds }, userId };
    let updated = 0;
    if (body.action === "setStatus") {
      const beforeRows = await prisma.userMedia.findMany({
        where,
        select: { id: true, status: true },
      });
      updated = (await prisma.userMedia.updateMany({ where, data: { status: body.status } })).count;
      const changedLogs = beforeRows
        .filter((r) => r.status !== body.status)
        .map((r) => ({
          userId,
          userMediaId: r.id,
          field: "status",
          previousValue: r.status,
          newValue: body.status,
        }));
      if (changedLogs.length > 0) {
        await prisma.progressLog.createMany({ data: changedLogs });
      }
    } else if (body.action === "setFavorite") {
      updated = (await prisma.userMedia.updateMany({ where, data: { isFavorite: body.isFavorite } })).count;
    } else if (body.action === "addTags" || body.action === "removeTags") {
      const rows = await prisma.userMedia.findMany({ where, select: { id: true, tags: true } });
      const targetTags = body.tags.map((t) => t.trim()).filter(Boolean);
      const targetLower = new Set(targetTags.map((t) => t.toLowerCase()));
      await prisma.$transaction(
        rows.map((row) => {
          let existing: string[] = [];
          if (row.tags) {
            try {
              const parsedTags = JSON.parse(row.tags);
              if (Array.isArray(parsedTags)) {
                existing = parsedTags.filter((x): x is string => typeof x === "string");
              }
            } catch {
              existing = [];
            }
          }
          let nextTags: string[];
          if (body.action === "addTags") {
            const seen = new Set(existing.map((t) => t.toLowerCase()));
            nextTags = [...existing];
            for (const t of targetTags) {
              if (!seen.has(t.toLowerCase())) {
                seen.add(t.toLowerCase());
                nextTags.push(t);
              }
            }
          } else {
            nextTags = existing.filter((t) => !targetLower.has(t.toLowerCase()));
          }
          updated += 1;
          return prisma.userMedia.update({
            where: { id: row.id },
            data: { tags: nextTags.length > 0 ? JSON.stringify(nextTags) : null },
          });
        })
      );
    } else if (body.action === "delete") {
      updated = (await prisma.userMedia.deleteMany({ where })).count;
    }

    if (updated > 0) emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ action: body.action, updated, skipped });
  } catch (error) {
    console.error("POST /api/media/bulk error:", error);
    return internalErrorResponse("Failed to update the selected titles");
  }
}
