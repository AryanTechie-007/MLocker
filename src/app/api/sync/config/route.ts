import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { SyncConnectSchema } from "@/lib/domain/sync";
import { SyncError, connectSync, disconnectSync, getSyncStatus } from "@/lib/db/sync-client";
import { unauthorizedResponse, validationErrorResponse, internalErrorResponse } from "@/lib/api-response";

/** GET /api/sync/config: whether this Media Locker syncs with a server, and how that's going. */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    return NextResponse.json(await getSyncStatus(userId));
  } catch (error) {
    console.error("GET /api/sync/config error:", error);
    return internalErrorResponse("Failed to load sync settings");
  }
}

/** POST /api/sync/config { serverUrl, code, name? }: pairs with a server using a code made there. */
export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const parsed = SyncConnectSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse(parsed.error);
    return NextResponse.json(await connectSync(userId, parsed.data), { status: 201 });
  } catch (error) {
    if (error instanceof SyncError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    console.error("POST /api/sync/config error:", error);
    return internalErrorResponse("Failed to connect");
  }
}

/** DELETE /api/sync/config: stops syncing. Nothing here is deleted. */
export async function DELETE() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    await disconnectSync(userId);
    return NextResponse.json(await getSyncStatus(userId));
  } catch (error) {
    console.error("DELETE /api/sync/config error:", error);
    return internalErrorResponse("Failed to disconnect");
  }
}
