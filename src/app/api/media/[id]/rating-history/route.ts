import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SafeIdSchema } from "@/lib/domain/validation";
import { compareRatingsDelta } from "@/lib/domain/journal";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const idCheck = SafeIdSchema.safeParse(id);
    if (!idCheck.success) return validationErrorResponse(idCheck.error);
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const owned = await prisma.userMedia.findFirst({ where: { id, userId }, select: { id: true } });
    if (!owned) return notFoundResponse("Media item not found");

    const history = await prisma.ratingHistory.findMany({
      where: { userId, userMediaId: id },
      orderBy: { recordedAt: "desc" },
    });

    return NextResponse.json({ history, delta: compareRatingsDelta(history) });
  } catch (err) {
    console.error("GET /api/media/[id]/rating-history error:", err);
    return internalErrorResponse("Failed to fetch rating history");
  }
}
