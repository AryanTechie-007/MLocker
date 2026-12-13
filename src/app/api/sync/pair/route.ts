import os from "node:os";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import {
  hashSecret,
  MAX_DEVICES_PER_USER,
  newPairingCode,
  PAIRING_CODE_TTL_MS,
} from "@/lib/device-auth";
import { buildPairingQrUri } from "@/lib/domain/sync";
import { ensureSyncConfig } from "@/lib/db/sync";
import { getLanIpv4Addresses } from "@/lib/lan-addresses";
import {
  conflictResponse,
  internalErrorResponse,
  unauthorizedResponse,
} from "@/lib/api-response";

/**
 * POST /api/sync/pair
 * Generates a single-use 10-minute pairing code and QR payload bound strictly
 * to the signed-in user's account.
 */
export async function POST() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const [config, user] = await Promise.all([
      ensureSyncConfig(userId),
      prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, name: true },
      }),
    ]);

    const now = new Date();
    await prisma.device.deleteMany({
      where: { userId, pairedAt: null, pairingExpiresAt: { lte: now } },
    });

    const activeCount = await prisma.device.count({
      where: { userId, revokedAt: null },
    });
    if (activeCount >= MAX_DEVICES_PER_USER) {
      return conflictResponse(
        `You can pair up to ${MAX_DEVICES_PER_USER} devices. Remove one first.`,
        "TOO_MANY_DEVICES"
      );
    }

    const code = newPairingCode();
    const expiresAt = new Date(now.getTime() + PAIRING_CODE_TTL_MS);
    const device = await prisma.device.create({
      data: {
        userId,
        kind: "mobile",
        platform: "android",
        name: "Android device",
        pairingCodeHash: hashSecret(code),
        pairingExpiresAt: expiresAt,
      },
      select: {
        id: true,
        kind: true,
        name: true,
        createdAt: true,
        pairingExpiresAt: true,
      },
    });

    const port =
      Number(process.env.MLOCKER_SYNC_ACTIVE_PORT) || config.lanSyncPort;
    const addrs = getLanIpv4Addresses().map((ip) => `${ip}:${port}`);
    const pin = process.env.MLOCKER_SYNC_CERT_PIN ?? null;
    const accountLabel = user?.email || user?.name || "Local Account";
    const desktopName = os.hostname() || "MLocker Desktop";

    const qrUri =
      pin && addrs.length > 0
        ? buildPairingQrUri({
            addrs,
            code,
            pin,
            account: accountLabel,
            desktopName,
          })
        : null;

    return NextResponse.json(
      {
        device: { ...device, pending: true },
        pairingCode: code,
        expiresAt: expiresAt.toISOString(),
        accountLabel,
        desktopName,
        addrs,
        port,
        pin,
        qrUri,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/sync/pair error:", error);
    return internalErrorResponse("Failed to create mobile pairing QR");
  }
}
