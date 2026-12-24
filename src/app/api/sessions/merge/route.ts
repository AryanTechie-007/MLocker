import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SafeIdSchema } from "@/lib/domain/validation";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  badRequestResponse,
  conflictResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const MergeSessionsSchema = z.object({
  primaryId: SafeIdSchema,
  secondaryId: SafeIdSchema,
});

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const raw = await req.json().catch(() => null);
    const parsed = MergeSessionsSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { primaryId, secondaryId } = parsed.data;
    if (primaryId === secondaryId) {
      return badRequestResponse("Choose two different sessions to merge", undefined, "INVALID_MERGE");
    }

    const [a, b] = await Promise.all([
      prisma.activitySession.findFirst({ where: { id: primaryId, userId } }),
      prisma.activitySession.findFirst({ where: { id: secondaryId, userId } }),
    ]);
    if (!a || !b) return notFoundResponse("Session not found");
    if (a.userMediaId !== b.userMediaId) {
      return badRequestResponse("Sessions must belong to the same media item", undefined, "MEDIA_MISMATCH");
    }
    if (a.status === "active" || a.status === "paused" || b.status === "active" || b.status === "paused") {
      return conflictResponse("Stop both sessions before merging", "SESSION_ACTIVE");
    }

    const startedAt = a.startedAt <= b.startedAt ? a.startedAt : b.startedAt;
    const endedAt =
      (a.endedAt ?? a.startedAt) >= (b.endedAt ?? b.startedAt)
        ? a.endedAt ?? a.startedAt
        : b.endedAt ?? b.startedAt;
    const activeSeconds = Math.min(86400, a.activeSeconds + b.activeSeconds);
    const notes = [a.notes, b.notes].filter(Boolean).join("\n").slice(0, 2000) || null;

    const merged = await prisma.$transaction(async (tx) => {
      const updated = await tx.activitySession.update({
        where: { id: a.id },
        data: { startedAt, endedAt, activeSeconds, notes, isPrivate: a.isPrivate || b.isPrivate },
      });
      await tx.activitySession.delete({ where: { id: b.id } });
      return updated;
    });

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ session: merged });
  } catch (err) {
    console.error("POST /api/sessions/merge error:", err);
    return internalErrorResponse("Failed to merge sessions");
  }
}
