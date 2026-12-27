import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { tombstoneMediaEvent } from "@/lib/db/media-history";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
} from "@/lib/api-response";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; eventId: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const { id, eventId } = await context.params;
    const history = await tombstoneMediaEvent(userId, id, eventId);
    if (!history) return notFoundResponse("Media event not found");

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json(history);
  } catch (err) {
    console.error("DELETE /api/media/[id]/events/[eventId] error:", err);
    return internalErrorResponse("Failed to delete media event");
  }
}
