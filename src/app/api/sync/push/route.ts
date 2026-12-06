import { NextResponse } from "next/server";
import { authenticateDevice } from "@/lib/device-auth";
import { PushBodySchema } from "@/lib/domain/sync";
import { applyBatch, compactJournal } from "@/lib/db/sync";
import { unauthorizedResponse, validationErrorResponse, internalErrorResponse } from "@/lib/api-response";

/**
 * POST /api/sync/push { changes }
 * A paired Media Locker (sync token) sends its changes. Each one gets a
 * result: applied, ignored (older than what's here, or deleted), remap (this
 * account already has that title under another id), missing_parent or
 * rejected.
 */
export async function POST(req: Request) {
  try {
    const device = await authenticateDevice(req, "sync");
    if (!device) return unauthorizedResponse();
    const parsed = PushBodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const results = await applyBatch("server", device.userId, device.deviceId, parsed.data.changes);
    await compactJournal(device.userId);
    return NextResponse.json({ results });
  } catch (error) {
    console.error("POST /api/sync/push error:", error);
    return internalErrorResponse("Sync failed");
  }
}
