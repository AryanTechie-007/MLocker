import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { hasValidLanBridgeSecret } from "@/lib/device-auth";
import { runFolderSync } from "@/lib/db/sync-folder";
import { internalErrorResponse, unauthorizedResponse } from "@/lib/api-response";

/**
 * POST /api/local-sync/folder-tick
 * Invoked by Electron's folder watcher (using the per-boot bridge secret) or
 * an authenticated local user session to run Syncthing delta sync for
 * configured accounts.
 */
export async function POST(req: Request) {
  try {
    const hasSecretEnv = Boolean(process.env.MLOCKER_LAN_BRIDGE_SECRET);
    const hasHeader = Boolean(req.headers.get("x-mlocker-lan-bridge"));

    let targetUserIds: string[] = [];
    if (hasHeader) {
      if (!hasValidLanBridgeSecret(req)) {
        return unauthorizedResponse();
      }
      const configs = await prisma.userSyncConfig.findMany({
        where: { syncFolderPath: { not: null } },
        select: { userId: true },
      });
      targetUserIds = configs.map((c) => c.userId);
    } else if (!hasSecretEnv) {
      const userId = await getUserId();
      if (!userId) return unauthorizedResponse();
      targetUserIds = [userId];
    } else {
      const userId = await getUserId();
      if (!userId) return unauthorizedResponse();
      targetUserIds = [userId];
    }

    let importedChanges = 0;
    let exportedChanges = 0;
    for (const userId of targetUserIds) {
      const summary = await runFolderSync(userId);
      importedChanges += summary.importedChanges;
      exportedChanges += summary.exportedChanges;
    }

    return NextResponse.json({
      ok: true,
      accounts: targetUserIds.length,
      importedChanges,
      exportedChanges,
    });
  } catch (error) {
    console.error("POST /api/local-sync/folder-tick error:", error);
    return internalErrorResponse("Folder sync tick failed");
  }
}
