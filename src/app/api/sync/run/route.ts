import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { SyncError, getSyncStatus, runSync } from "@/lib/db/sync-client";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";

/** POST /api/sync/run: syncs now with the configured server. */
export async function POST() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const summary = await runSync(userId);
    return NextResponse.json({ summary, status: await getSyncStatus(userId) });
  } catch (error) {
    if (error instanceof SyncError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    console.error("POST /api/sync/run error:", error);
    return internalErrorResponse("Sync failed");
  }
}
