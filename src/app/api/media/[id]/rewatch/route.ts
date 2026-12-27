import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserId } from "@/lib/get-user";
import { startNewRepeatCycle } from "@/lib/db/media-history";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const RewatchSchema = z.object({
  note: z.string().max(1000).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => ({}));
    const parsed = RewatchSchema.safeParse(raw ?? {});
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { id } = await context.params;
    const result = await startNewRepeatCycle(userId, id, parsed.data.note ?? null);
    if (!result) return notFoundResponse("Media item not found");

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error("POST /api/media/[id]/rewatch error:", err);
    return internalErrorResponse("Failed to start rewatch cycle");
  }
}
