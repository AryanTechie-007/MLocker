import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserId } from "@/lib/get-user";
import { MEDIA_EVENT_TYPES } from "@/lib/domain/media-history";
import { listTitleHistory, recordMediaEvent } from "@/lib/db/media-history";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const CreateEventSchema = z.object({
  unitId: z.string().trim().min(1).max(128).nullable().optional(),
  type: z.enum(MEDIA_EVENT_TYPES),
  cycle: z.number().int().min(1).max(10000).optional(),
  rating: z.number().min(0).max(10).nullable().optional(),
  progressValue: z.number().min(0).max(1000000).nullable().optional(),
  note: z.string().max(4000).nullable().optional(),
  occurredAt: z.string().datetime().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = CreateEventSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { id } = await context.params;
    const result = await recordMediaEvent(userId, id, {
      unitId: parsed.data.unitId ?? null,
      type: parsed.data.type,
      cycle: parsed.data.cycle,
      rating: parsed.data.rating ?? null,
      progressValue: parsed.data.progressValue ?? null,
      note: parsed.data.note ?? null,
      occurredAt: parsed.data.occurredAt ? new Date(parsed.data.occurredAt) : undefined,
      originDeviceId: "web",
    });

    if ("error" in result) {
      return notFoundResponse(
        result.error === "unit_not_found" ? "Media unit not found" : "Media item not found"
      );
    }

    const history = await listTitleHistory(userId, id);
    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ event: result.event, history }, { status: 201 });
  } catch (err) {
    console.error("POST /api/media/[id]/events error:", err);
    return internalErrorResponse("Failed to record media event");
  }
}
