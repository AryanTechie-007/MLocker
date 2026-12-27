import { NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user";
import { listTitleHistory } from "@/lib/db/media-history";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
} from "@/lib/api-response";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const { id } = await context.params;
    const history = await listTitleHistory(userId, id);
    if (!history) return notFoundResponse("Media item not found");

    return NextResponse.json(history);
  } catch (err) {
    console.error("GET /api/media/[id]/history error:", err);
    return internalErrorResponse("Failed to load media history");
  }
}
