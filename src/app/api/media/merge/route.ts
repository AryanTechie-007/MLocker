import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { emitSyncChanged } from "@/lib/sync-events";
import { SafeIdSchema } from "@/lib/domain/validation";
import { computeMergedFields } from "@/lib/domain/duplicates";
import {
  badRequestResponse,
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const MergeMediaSchema = z
  .object({
    primaryId: SafeIdSchema,
    duplicateId: SafeIdSchema,
    dryRun: z.boolean().optional().default(false),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const rawBody = await req.json().catch(() => null);
    const parsed = MergeMediaSchema.safeParse(rawBody);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { primaryId, duplicateId, dryRun } = parsed.data;
    if (primaryId === duplicateId) {
      return badRequestResponse("Cannot merge a title with itself", "SELF_MERGE");
    }

    const [primary, duplicate] = await Promise.all([
      prisma.userMedia.findFirst({ where: { id: primaryId, userId } }),
      prisma.userMedia.findFirst({ where: { id: duplicateId, userId } }),
    ]);

    if (!primary || !duplicate) {
      return notFoundResponse("One or both media items were not found");
    }

    const mergedData = computeMergedFields(primary, duplicate);

    if (dryRun) {
      const [sourcesCount, collectionsCount, sessionsCount, journalCount, ratingHistoryCount] =
        await Promise.all([
          prisma.mediaSource.count({ where: { userMediaId: duplicateId } }),
          prisma.collectionItem.count({ where: { userMediaId: duplicateId } }),
          prisma.activitySession.count({ where: { userId, userMediaId: duplicateId } }),
          prisma.journalEntry.count({ where: { userId, userMediaId: duplicateId } }),
          prisma.ratingHistory.count({ where: { userId, userMediaId: duplicateId } }),
        ]);
      return NextResponse.json({
        dryRun: true,
        primaryTitle: primary.title,
        duplicateTitle: duplicate.title,
        mergedFields: mergedData,
        reassignedCounts: {
          sources: sourcesCount,
          collections: collectionsCount,
          sessions: sessionsCount,
          journalEntries: journalCount,
          ratingHistory: ratingHistoryCount,
        },
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      // 1. Reassign external sources
      await tx.mediaSource.updateMany({
        where: { userMediaId: duplicateId },
        data: { userMediaId: primaryId },
      });

      // 2. Reassign collection links (deduplicating composite unique key)
      const [primaryColItems, dupColItems] = await Promise.all([
        tx.collectionItem.findMany({ where: { userMediaId: primaryId } }),
        tx.collectionItem.findMany({ where: { userMediaId: duplicateId } }),
      ]);
      const existingCollections = new Set(primaryColItems.map((c) => c.collectionId));
      for (const ci of dupColItems) {
        if (!existingCollections.has(ci.collectionId)) {
          await tx.collectionItem.create({
            data: {
              collectionId: ci.collectionId,
              userMediaId: primaryId,
              order: ci.order,
            },
          });
        }
      }
      await tx.collectionItem.deleteMany({ where: { userMediaId: duplicateId } });

      // 3. Reassign ActivityEvents & ActivitySessions safely under SQLite composite FK
      //    (delete child events inside the atomic txn, move sessions, then restore events with primaryId)
      const dupEvents = await tx.activityEvent.findMany({
        where: { userId, userMediaId: duplicateId },
      });
      if (dupEvents.length > 0) {
        await tx.activityEvent.deleteMany({
          where: { userId, userMediaId: duplicateId },
        });
      }
      await tx.activitySession.updateMany({
        where: { userId, userMediaId: duplicateId },
        data: { userMediaId: primaryId },
      });
      for (const ev of dupEvents) {
        await tx.activityEvent.create({
          data: {
            id: ev.id,
            userId: ev.userId,
            sessionId: ev.sessionId,
            userMediaId: primaryId,
            clientNonce: ev.clientNonce,
            eventType: ev.eventType,
            sequenceNumber: ev.sequenceNumber,
            durationSeconds: ev.durationSeconds,
            isFocused: ev.isFocused,
            timestamp: ev.timestamp,
            createdAt: ev.createdAt,
          },
        });
      }

      // 4. Reassign journal entries, rating history, franchise & planned links
      await tx.ratingHistory.updateMany({
        where: { userId, userMediaId: duplicateId },
        data: { userMediaId: primaryId },
      });
      await tx.journalEntry.updateMany({
        where: { userId, userMediaId: duplicateId },
        data: { userMediaId: primaryId },
      });
      await tx.franchiseEntry.updateMany({
        where: { userMediaId: duplicateId },
        data: { userMediaId: primaryId },
      });
      await tx.plannedEntry.updateMany({
        where: { userId, userMediaId: duplicateId },
        data: { userMediaId: primaryId },
      });

      // 5. Update primary with merged fields
      const merged = await tx.userMedia.update({
        where: { id: primaryId },
        data: mergedData,
      });

      // 6. Remove duplicate (SQLite triggers record SyncTombstone automatically)
      await tx.userMedia.delete({ where: { id: duplicateId } });

      return merged;
    });

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ item: updated, mergedFromId: duplicateId });
  } catch (error) {
    console.error("POST /api/media/merge error:", error);
    return internalErrorResponse("Failed to merge duplicate titles");
  }
}
