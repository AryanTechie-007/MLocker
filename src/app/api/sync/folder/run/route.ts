import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { runFolderSync } from "@/lib/db/sync-folder";
import { internalErrorResponse, unauthorizedResponse } from "@/lib/api-response";

/**
 * POST /api/sync/folder/run
 * Triggers an immediate encrypted Syncthing folder delta sync pass for the
 * signed-in user.
 */
export async function POST() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const summary = await runFolderSync(userId);
    return NextResponse.json({ summary });
  } catch (error) {
    console.error("POST /api/sync/folder/run error:", error);
    return internalErrorResponse("Failed to run folder sync");
  }
}
