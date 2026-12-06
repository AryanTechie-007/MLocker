import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { CreateDeviceSchema } from "@/lib/domain/validation";
import { hashSecret, newPairingCode, MAX_DEVICES_PER_USER, PAIRING_CODE_TTL_MS } from "@/lib/device-auth";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
  conflictResponse,
} from "@/lib/api-response";

const deviceSelect = {
  id: true,
  kind: true,
  name: true,
  createdAt: true,
  pairedAt: true,
  lastSeenAt: true,
  pairingExpiresAt: true,
} as const;

/** GET /api/devices: the user's paired (and pending) devices: browser extensions and synced installations. */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const now = new Date();
    const devices = await prisma.device.findMany({
      where: {
        userId,
        revokedAt: null,
        OR: [{ pairedAt: { not: null } }, { pairingExpiresAt: { gt: now } }],
      },
      orderBy: { createdAt: "desc" },
      select: deviceSelect,
    });
    return NextResponse.json({
      devices: devices.map(({ pairingExpiresAt, ...d }) => ({
        ...d,
        pending: d.pairedAt === null,
        pairingExpiresAt: d.pairedAt === null ? pairingExpiresAt : null,
      })),
    });
  } catch (error) {
    console.error("GET /api/devices error:", error);
    return internalErrorResponse("Failed to load devices");
  }
}

/**
 * POST /api/devices { name?, kind?: "extension" | "sync" }
 * Starts pairing: returns a one-time code (valid 10 minutes) to type into the
 * extension or the other Media Locker. Only its hash is stored.
 */
export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const parsed = CreateDeviceSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const now = new Date();
    // Codes that were never used are dropped rather than kept around.
    await prisma.device.deleteMany({ where: { userId, pairedAt: null, pairingExpiresAt: { lte: now } } });
    const active = await prisma.device.count({ where: { userId, revokedAt: null } });
    if (active >= MAX_DEVICES_PER_USER) {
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
        kind: parsed.data.kind,
        name: parsed.data.name,
        pairingCodeHash: hashSecret(code),
        pairingExpiresAt: expiresAt,
      },
      select: deviceSelect,
    });
    return NextResponse.json({ device: { ...device, pending: true }, pairingCode: code, expiresAt }, { status: 201 });
  } catch (error) {
    console.error("POST /api/devices error:", error);
    return internalErrorResponse("Failed to start pairing");
  }
}
