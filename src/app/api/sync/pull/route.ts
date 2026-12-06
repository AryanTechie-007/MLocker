import { NextResponse } from "next/server";
import { authenticateDevice } from "@/lib/device-auth";
import { MAX_PULL_CHANGES, PullQuerySchema } from "@/lib/domain/sync";
import { pullChanges, seedJournal } from "@/lib/db/sync";
import { unauthorizedResponse, validationErrorResponse, internalErrorResponse } from "@/lib/api-response";

/**
 * GET /api/sync/pull?cursor=N
 * Changes to the account since `cursor`, leaving out the ones this device
 * sent itself. `more` is true while there are further pages.
 */
export async function GET(req: Request) {
  try {
    const device = await authenticateDevice(req, "sync");
    if (!device) return unauthorizedResponse();
    const parsed = PullQuerySchema.safeParse({ cursor: new URL(req.url).searchParams.get("cursor") ?? undefined });
    if (!parsed.success) return validationErrorResponse(parsed.error);

    // A device starting from scratch also needs what was here before sync existed.
    if (parsed.data.cursor === 0) await seedJournal(device.userId, true);
    return NextResponse.json(await pullChanges(device.userId, device.deviceId, parsed.data.cursor, MAX_PULL_CHANGES));
  } catch (error) {
    console.error("GET /api/sync/pull error:", error);
    return internalErrorResponse("Sync failed");
  }
}
