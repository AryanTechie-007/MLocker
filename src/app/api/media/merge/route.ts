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
      const [
        sourcesCount,
        collectionsCount,
        sessionsCount,
        journalCount,
        ratingHistoryCount,
        providerRefsCount,
        unitsCount,
        mediaEventsCount,
      ] = await Promise.all([
        prisma.mediaSource.count({ where: { userMediaId: duplicateId } }),
        prisma.collectionItem.count({ where: { userMediaId: duplicateId } }),
        prisma.activitySession.count({ where: { userId, userMediaId: duplicateId } }),
        prisma.journalEntry.count({ where: { userId, userMediaId: duplicateId } }),
        prisma.ratingHistory.count({ where: { userId, userMediaId: duplicateId } }),
        prisma.mediaProviderRef.count({ where: { userId, userMediaId: duplicateId } }),
        prisma.mediaUnit.count({ where: { userId, userMediaId: duplicateId, deletedAt: null } }),
        prisma.mediaEvent.count({ where: { userId, userMediaId: duplicateId, deletedAt: null } }),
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
          providerRefs: providerRefsCount,
          units: unitsCount,
          mediaEvents: mediaEventsCount,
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

      // 4b. Reassign v4.0 MediaProviderRef, MediaUnit, and MediaEvent safely
      const [primaryRefs, dupRefs] = await Promise.all([
        tx.mediaProviderRef.findMany({ where: { userId, userMediaId: primaryId } }),
        tx.mediaProviderRef.findMany({ where: { userId, userMediaId: duplicateId } }),
      ]);
      const primaryRefKeys = new Set(primaryRefs.map((r) => `${r.provider}:${r.externalId}`));
      for (const ref of dupRefs) {
        if (!primaryRefKeys.has(`${ref.provider}:${ref.externalId}`)) {
          await tx.mediaProviderRef.update({
            where: { id: ref.id },
            data: { userMediaId: primaryId },
          });
        }
      }
      await tx.mediaProviderRef.deleteMany({ where: { userId, userMediaId: duplicateId } });

      const [primaryUnits, dupUnits, dupMediaEvents] = await Promise.all([
        tx.mediaUnit.findMany({ where: { userId, userMediaId: primaryId } }),
        tx.mediaUnit.findMany({ where: { userId, userMediaId: duplicateId } }),
        tx.mediaEvent.findMany({ where: { userId, userMediaId: duplicateId } }),
      ]);
      const primaryUnitByKey = new Map(primaryUnits.map((u) => [u.unitKey, u.id]));
      const unitIdMap = new Map<string, string>();
      const unitsToCreate: typeof dupUnits = [];
      for (const u of dupUnits) {
        const hit = primaryUnitByKey.get(u.unitKey);
        if (hit) {
          unitIdMap.set(u.id, hit);
        } else {
          unitIdMap.set(u.id, u.id);
          unitsToCreate.push(u);
        }
      }
      // Move events temporarily cleared of unitId only if duplicate units are deleted
      if (dupMediaEvents.length > 0) {
        await tx.mediaEvent.deleteMany({ where: { userId, userMediaId: duplicateId } });
      }
      for (const u of unitsToCreate) {
        await tx.mediaUnit.update({
          where: { id: u.id },
          data: { userMediaId: primaryId, parentUnitId: u.parentUnitId ? unitIdMap.get(u.parentUnitId) ?? null : null },
        });
      }
      await tx.mediaUnit.deleteMany({ where: { userId, userMediaId: duplicateId } });
      for (const me of dupMediaEvents) {
        await tx.mediaEvent.create({
          data: {
            id: me.id,
            userId: me.userId,
            userMediaId: primaryId,
            unitId: me.unitId ? unitIdMap.get(me.unitId) ?? null : null,
            type: me.type,
            cycle: me.cycle,
            rating: me.rating,
            progressValue: me.progressValue,
            note: me.note,
            occurredAt: me.occurredAt,
            originDeviceId: me.originDeviceId,
            createdAt: me.createdAt,
            deletedAt: me.deletedAt,
          },
        });
      }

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
