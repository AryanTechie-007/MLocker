import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserId } from "@/lib/get-user";
import { MEDIA_UNIT_KINDS } from "@/lib/domain/media-history";
import { generateBatchUnits } from "@/lib/db/media-history";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const CreateUnitsSchema = z.object({
  kind: z.enum(MEDIA_UNIT_KINDS),
  count: z.number().int().min(1).max(200).default(1),
  startNumber: z.number().int().min(0).max(10000).optional(),
  parentSeasonNumber: z.number().int().min(0).max(500).nullable().optional(),
  namePrefix: z.string().trim().max(80).nullable().optional(),
  labels: z.array(z.string().trim().min(1).max(200)).max(200).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = CreateUnitsSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { id } = await context.params;
    const history = await generateBatchUnits(userId, id, parsed.data);
    if (!history) return notFoundResponse("Media item not found");

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json(history, { status: 201 });
  } catch (err) {
    console.error("POST /api/media/[id]/units error:", err);
    return internalErrorResponse("Failed to create media units");
  }
}
