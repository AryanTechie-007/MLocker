import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SafeIdSchema } from "@/lib/domain/validation";
import { unauthorizedResponse, notFoundResponse, validationErrorResponse, internalErrorResponse } from "@/lib/api-response";

/**
 * DELETE /api/extension/devices/:id
 * Revokes a paired device: its token stops working immediately. A pending
 * pairing code is cancelled.
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const parsed = SafeIdSchema.safeParse((await params).id);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const result = await prisma.device.updateMany({
      where: { id: parsed.data, userId, revokedAt: null },
      data: { revokedAt: new Date(), pairingCodeHash: null, pairingExpiresAt: null },
    });
    if (result.count === 0) return notFoundResponse("Device not found");
    return NextResponse.json({ revoked: true });
  } catch (error) {
    console.error("DELETE /api/extension/devices/[id] error:", error);
    return internalErrorResponse("Failed to remove device");
  }
}
