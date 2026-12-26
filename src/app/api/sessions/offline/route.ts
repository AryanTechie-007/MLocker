import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getTrackingAuth } from "@/lib/device-auth";
import { emitSyncChanged } from "@/lib/sync-events";
import { getTrackingPreferences, sessionHours } from "@/lib/db/tracking-preferences";
import { OfflineSessionSyncSchema } from "@/lib/domain/validation";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/**
 * POST /api/sessions/offline
 * Syncs an extension session that was buffered locally while Media Locker was
 * offline/closed. Uses `(userId, clientNonce)` uniqueness for strict idempotency.
 */
export async function POST(req: Request) {
  try {
    const auth = await getTrackingAuth(req);
    if (!auth) {
      return unauthorizedResponse();
    }
    const userId = auth.userId;

    const rawBody = await req.json().catch(() => null);
    const parseResult = OfflineSessionSyncSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return validationErrorResponse(parseResult.error);
    }
    const data = parseResult.data;

    const media = await prisma.userMedia.findFirst({
      where: { id: data.userMediaId, userId },
      select: { id: true, mediaType: true, status: true },
    });
    if (!media) {
      return notFoundResponse("Media item not found");
    }

    if (media.status === "completed") {
      return NextResponse.json(
        {
          error: "Completed titles are not tracked.",
          code: "TITLE_COMPLETED",
        },
        { status: 403 }
      );
    }

    if (data.sourceId) {
      const source = await prisma.mediaSource.findFirst({
        where: { id: data.sourceId, userMediaId: data.userMediaId },
        select: { id: true },
      });
      if (!source) {
        return notFoundResponse("Media source not found");
      }
    }

    const prefs = await getTrackingPreferences(prisma, userId);
    if (!prefs.enabled) {
      return NextResponse.json(
        {
          error: "Session tracking is turned off. Turn it on in Settings, or log a manual session.",
          code: "TRACKING_DISABLED",
        },
        { status: 403 }
      );
    }

    const clientNonce = `ext_offline_${data.clientSessionId}`;
    const serverNow = new Date();
    const startedAt = new Date(data.startedAt);
    const endedAt = new Date(data.endedAt);

    const findExisting = async () => {
      const existingEvent = await prisma.activityEvent.findUnique({
        where: { userId_clientNonce: { userId, clientNonce } },
        select: { sessionId: true },
      });
      if (!existingEvent?.sessionId) return null;
      return prisma.activitySession.findFirst({
        where: { id: existingEvent.sessionId, userId },
      });
    };

    try {
      const result = await prisma.$transaction(async (tx) => {
        const existingEvent = await tx.activityEvent.findUnique({
          where: { userId_clientNonce: { userId, clientNonce } },
          select: { sessionId: true },
        });
        if (existingEvent?.sessionId) {
          const existingSession = await tx.activitySession.findFirst({
            where: { id: existingEvent.sessionId, userId },
          });
          if (existingSession) {
            return { session: existingSession, deduplicated: true as const };
          }
        }

        const isCompleted = data.status === "completed";
        const session = await tx.activitySession.create({
          data: {
            userId,
            userMediaId: data.userMediaId,
            sourceId: data.sourceId ?? null,
            sourceType: "extension",
            isManual: false,
            status: data.status,
            closeReason: isCompleted ? (data.closeReason ?? "user_stop") : null,
            startedAt,
            endedAt: isCompleted ? endedAt : null,
            // For active/paused handoff to live heartbeats, anchor lastHeartbeatAt at serverNow
            // so the next 15s pulse isn't rejected for an offline gap.
            lastHeartbeatAt: isCompleted ? endedAt : serverNow,
            activeSeconds: data.activeSeconds,
            lastSequenceNumber: 0,
            lastClientNonce: clientNonce,
          },
        });

        await tx.activityEvent.create({
          data: {
            userId,
            sessionId: session.id,
            userMediaId: data.userMediaId,
            clientNonce,
            eventType: isCompleted ? "STOP" : "START",
            sequenceNumber: 0,
            durationSeconds: data.activeSeconds,
            isFocused: true,
            timestamp: endedAt,
          },
        });

        let hoursAdded: number | null = null;
        let hoursPlayed: number | null = null;
        if (isCompleted && media.mediaType === "game" && prefs.autoAccumulateGameHours) {
          const hours = sessionHours(data.activeSeconds);
          if (hours > 0) {
            const updated = await tx.userMedia.update({
              where: { id: data.userMediaId },
              data: { hoursPlayed: { increment: hours } },
              select: { hoursPlayed: true },
            });
            hoursAdded = hours;
            hoursPlayed = updated.hoursPlayed;
          }
        }

        return {
          session,
          deduplicated: false as const,
          hoursAdded,
          hoursPlayed,
        };
      });

      if (!result.deduplicated && result.session.status === "completed") {
        emitSyncChanged(userId, { source: "local" });
      }

      return NextResponse.json(
        {
          session: result.session,
          deduplicated: result.deduplicated,
          ...(result.hoursAdded !== null
            ? { hoursAdded: result.hoursAdded, hoursPlayed: result.hoursPlayed }
            : {}),
        },
        { status: result.deduplicated ? 200 : 201 }
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const existing = await findExisting();
        if (existing) {
          return NextResponse.json({ session: existing, deduplicated: true }, { status: 200 });
        }
      }
      throw err;
    }
  } catch (error) {
    console.error("POST /api/sessions/offline error:", error);
    return internalErrorResponse("Failed to sync offline session");
  }
}
