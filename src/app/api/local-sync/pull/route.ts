import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMobileSyncAuth } from "@/lib/device-auth";
import { PullQuerySchema } from "@/lib/domain/sync";
import { shouldIncludeHistory } from "@/lib/domain/sync-v2";
import { ensureSyncConfig, pullChanges } from "@/lib/db/sync";
import { exportHistoryBundle } from "@/lib/db/sync-history";
import {
  internalErrorResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

/**
 * GET /api/local-sync/pull?cursor=<n>&limit=<n>
 * Returns validated deltas for this account since `cursor`, omitting changes
 * that came from the requesting device itself.
 */
export async function GET(req: Request) {
  try {
    const auth = await getMobileSyncAuth(req);
    if (!auth) return unauthorizedResponse();

    const url = new URL(req.url);
    const parsed = PullQuerySchema.safeParse({
      cursor: url.searchParams.get("cursor") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
    });
    if (!parsed.success) return validationErrorResponse(parsed.error);

    await ensureSyncConfig(auth.userId);
    const page = await pullChanges(
      auth.userId,
      auth.deviceId,
      parsed.data.cursor,
      parsed.data.limit
    );

    await prisma.syncPeerCursor.upsert({
      where: { deviceId: auth.deviceId },
      create: {
        deviceId: auth.deviceId,
        userId: auth.userId,
        lastLanCursor: page.cursor,
        lastSyncAt: new Date(),
      },
      update: {
        lastLanCursor: page.cursor,
        lastSyncAt: new Date(),
        lastError: null,
      },
    });

    const includeHistory = shouldIncludeHistory(url.searchParams.get("protocol")) && !page.more;
    const historyBundle = includeHistory ? await exportHistoryBundle(auth.userId) : undefined;

    return NextResponse.json({
      ...page,
      ...(historyBundle ? { historyBundle } : {}),
    });
  } catch (error) {
    console.error("GET /api/local-sync/pull error:", error);
    return internalErrorResponse("Sync pull failed");
  }
}
