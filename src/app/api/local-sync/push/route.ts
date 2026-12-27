import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileSyncAuth } from "@/lib/device-auth";
import { PushBodySchema } from "@/lib/domain/sync";
import { applyBatch } from "@/lib/db/sync";
import { applyHistoryBundle } from "@/lib/db/sync-history";
import {
  internalErrorResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

/**
 * POST /api/local-sync/push
 * Applies a batch of validated WireChange deltas from a paired mobile client.
 */
export async function POST(req: Request) {
  try {
    const auth = await getMobileSyncAuth(req);
    if (!auth) return unauthorizedResponse();

    const parsed = PushBodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const results = await applyBatch(
      auth.userId,
      auth.deviceId,
      parsed.data.changes,
      "lan"
    );

    const historyResults = parsed.data.historyBundle
      ? await applyHistoryBundle(auth.userId, auth.deviceId, parsed.data.historyBundle)
      : undefined;

    await prisma.syncPeerCursor.upsert({
      where: { deviceId: auth.deviceId },
      create: {
        deviceId: auth.deviceId,
        userId: auth.userId,
        lastLanCursor: 0,
        lastSyncAt: new Date(),
      },
      update: {
        lastSyncAt: new Date(),
        lastError: null,
      },
    });

    return NextResponse.json({
      results,
      ...(historyResults ? { historyResults } : {}),
      serverTimeMs: Date.now(),
    });
  } catch (error) {
    console.error("POST /api/local-sync/push error:", error);
    return internalErrorResponse("Sync push failed");
  }
}
