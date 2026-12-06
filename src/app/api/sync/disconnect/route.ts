import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateDevice } from "@/lib/device-auth";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";

/**
 * POST /api/sync/disconnect
 * A synced device signing itself out: its token stops working.
 */
export async function POST(req: Request) {
  try {
    const device = await authenticateDevice(req, "sync");
    if (!device) return unauthorizedResponse();
    await prisma.device.updateMany({
      where: { id: device.deviceId, userId: device.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return NextResponse.json({ revoked: true });
  } catch (error) {
    console.error("POST /api/sync/disconnect error:", error);
    return internalErrorResponse("Failed to disconnect");
  }
}
