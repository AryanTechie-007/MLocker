import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { ensureSyncConfig } from "@/lib/db/sync";
import { getLanIpv4Addresses } from "@/lib/lan-addresses";
import { internalErrorResponse, unauthorizedResponse } from "@/lib/api-response";

/**
 * GET /api/sync/status
 * Returns authenticated user's local-only sync configuration and paired mobile peers.
 */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const config = await ensureSyncConfig(userId);
    const now = new Date();
    const [devices, pendingFolderChanges] = await Promise.all([
      prisma.device.findMany({
        where: {
          userId,
          kind: "mobile",
          revokedAt: null,
          OR: [{ pairedAt: { not: null } }, { pairingExpiresAt: { gt: now } }],
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          kind: true,
          platform: true,
          name: true,
          createdAt: true,
          pairedAt: true,
          lastSeenAt: true,
          pairingExpiresAt: true,
          syncCursor: {
            select: {
              lastLanCursor: true,
              lastSyncAt: true,
              lastError: true,
            },
          },
        },
      }),
      prisma.syncChange.count({
        where: {
          userId,
          origin: null,
          id: { gt: config.exportedUpTo },
        },
      }),
    ]);

    const activePort =
      Number(process.env.MLOCKER_SYNC_ACTIVE_PORT) || config.lanSyncPort;

    return NextResponse.json({
      config: {
        syncNamespaceId: config.syncNamespaceId,
        desktopDeviceId: config.desktopDeviceId,
        syncFolderPath: config.syncFolderPath,
        lanSyncEnabled: config.lanSyncEnabled,
        lanSyncPort: config.lanSyncPort,
        outgoingFolderSeq: config.outgoingFolderSeq,
        pendingFolderChanges,
        lastFolderSyncAt: config.lastFolderSyncAt?.toISOString() ?? null,
        lastFolderError: config.lastFolderError,
      },
      lan: {
        port: activePort,
        addrs: getLanIpv4Addresses().map((ip) => `${ip}:${activePort}`),
        pin: process.env.MLOCKER_SYNC_CERT_PIN ?? null,
      },
      devices: devices.map(({ pairingExpiresAt, syncCursor, ...d }) => ({
        ...d,
        pending: d.pairedAt === null,
        pairingExpiresAt: d.pairedAt === null ? pairingExpiresAt : null,
        lastLanCursor: syncCursor?.lastLanCursor ?? 0,
        lastSyncAt: syncCursor?.lastSyncAt?.toISOString() ?? null,
        lastError: syncCursor?.lastError ?? null,
      })),
    });
  } catch (error) {
    console.error("GET /api/sync/status error:", error);
    return internalErrorResponse("Failed to load sync status");
  }
}
