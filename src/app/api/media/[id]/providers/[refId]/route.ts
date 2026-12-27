import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { listTitleHistory } from "@/lib/db/media-history";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
} from "@/lib/api-response";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; refId: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const { id, refId } = await context.params;
    const existing = await prisma.mediaProviderRef.findFirst({
      where: { id: refId, userId, userMediaId: id },
      select: { id: true },
    });
    if (!existing) return notFoundResponse("Provider reference not found");

    await prisma.mediaProviderRef.delete({ where: { id: existing.id } });
    const history = await listTitleHistory(userId, id);
    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json(history);
  } catch (err) {
    console.error("DELETE /api/media/[id]/providers/[refId] error:", err);
    return internalErrorResponse("Failed to remove provider reference");
  }
}
