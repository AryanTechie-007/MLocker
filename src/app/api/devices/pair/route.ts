import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PairDeviceSchema } from "@/lib/domain/validation";
import { hashSecret, newDeviceToken, normalizePairingCode } from "@/lib/device-auth";
import { validationErrorResponse, internalErrorResponse } from "@/lib/api-response";

/**
 * POST /api/devices/pair { code, name? }
 * Called by the extension or another Media Locker (no sign-in cookie). Exchanges a valid, unexpired,
 * unused pairing code for a device token, which is returned once. The code
 * stops working as soon as it is used.
 */
export async function POST(req: Request) {
  try {
    const parsed = PairDeviceSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const invalid = NextResponse.json(
      { error: "That pairing code is wrong or has expired. Create a new one in Media Locker.", code: "INVALID_PAIRING_CODE" },
      { status: 400 }
    );
    const code = normalizePairingCode(parsed.data.code);
    if (!code) return invalid;

    const token = newDeviceToken();
    const now = new Date();
    // Single conditional update: a code can be redeemed once, even by racing requests.
    const result = await prisma.device.updateMany({
      where: {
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
      },
    });
    if (result.count !== 1) return invalid;

    const device = await prisma.device.findUnique({
      where: { tokenHash: hashSecret(token) },
      select: { id: true, name: true, kind: true },
    });
    return NextResponse.json({ token, device }, { status: 201 });
  } catch (error) {
    console.error("POST /api/devices/pair error:", error);
    return internalErrorResponse("Pairing failed");
  }
}
