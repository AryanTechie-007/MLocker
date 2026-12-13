import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MobilePairRequestSchema } from "@/lib/domain/sync";
import {
  hashSecret,
  hasValidLanBridgeSecret,
  newDeviceToken,
  normalizePairingCode,
} from "@/lib/device-auth";
import { ensureSyncConfig, getFolderKeyBase64 } from "@/lib/db/sync";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  internalErrorResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const MAX_BAD_ATTEMPTS = 12;
const ATTEMPT_WINDOW_MS = 60 * 1000;
let badAttempts: number[] = [];

function isRateLimited(): boolean {
  const cutoff = Date.now() - ATTEMPT_WINDOW_MS;
  badAttempts = badAttempts.filter((ts) => ts > cutoff);
  return badAttempts.length >= MAX_BAD_ATTEMPTS;
}

/**
 * POST /api/local-sync/pair { code, name?, platform? }
 * Called by Android over SPKI-pinned TLS to redeem a single-use pairing code
 * for a scoped mlk_ mobile sync token and the account's AES-256 folderKey.
 */
export async function POST(req: Request) {
  try {
    if (!hasValidLanBridgeSecret(req)) {
      return unauthorizedResponse();
    }
    if (isRateLimited()) {
      return NextResponse.json(
        {
          error: "Too many failed pairing attempts. Wait a minute and try again.",
          code: "RATE_LIMITED",
        },
        { status: 429 }
      );
    }

    const parsed = MobilePairRequestSchema.safeParse(
      await req.json().catch(() => null)
    );
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const invalid = NextResponse.json(
      {
        error: "That pairing code is invalid or expired. Generate a new QR code in Desktop Settings.",
        code: "INVALID_PAIRING_CODE",
      },
      { status: 400 }
    );

    const code = normalizePairingCode(parsed.data.code);
    if (!code) {
      badAttempts.push(Date.now());
      return invalid;
    }

    const token = newDeviceToken();
    const now = new Date();
    const result = await prisma.device.updateMany({
      where: {
        kind: "mobile",
        pairingCodeHash: hashSecret(code),
        pairingExpiresAt: { gt: now },
        pairedAt: null,
        revokedAt: null,
      },
      data: {
        tokenHash: hashSecret(token),
        pairingCodeHash: null,
        pairingExpiresAt: null,
        pairedAt: now,
        lastSeenAt: now,
        name: parsed.data.name,
        platform: parsed.data.platform,
      },
    });

    if (result.count !== 1) {
      badAttempts.push(Date.now());
      return invalid;
    }

    const device = await prisma.device.findUnique({
      where: { tokenHash: hashSecret(token) },
      select: {
        id: true,
        userId: true,
        name: true,
        kind: true,
        platform: true,
        user: { select: { email: true, name: true } },
      },
    });
    if (!device) return invalid;

    const config = await ensureSyncConfig(device.userId);
    const folderKeyBase64 = getFolderKeyBase64(config);

    await prisma.syncPeerCursor.upsert({
      where: { deviceId: device.id },
      create: {
        deviceId: device.id,
        userId: device.userId,
        lastLanCursor: 0,
        lastSyncAt: now,
      },
      update: {
        userId: device.userId,
        lastSyncAt: now,
        lastError: null,
      },
    });

    emitSyncChanged(device.userId, { source: "lan", deviceId: device.id });

    return NextResponse.json(
      {
        token,
        device: {
          id: device.id,
          name: device.name,
          kind: device.kind,
          platform: device.platform,
        },
        account: {
          email: device.user.email,
          name: device.user.name,
        },
        syncNamespaceId: config.syncNamespaceId,
        desktopDeviceId: config.desktopDeviceId,
        folderKeyBase64,
        serverTimeMs: Date.now(),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/local-sync/pair error:", error);
    return internalErrorResponse("Pairing failed");
  }
}
