import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SafeIdSchema } from "@/lib/domain/validation";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

/**
 * GET /api/media/[id]/progress-log
 * Returns date-stamped episode/chapter/hours/status changes for a single owned title.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const parsedId = SafeIdSchema.safeParse(id);
    if (!parsedId.success) return validationErrorResponse(parsedId.error);

    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const media = await prisma.userMedia.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!media) return notFoundResponse("Media item not found");

    const logs = await prisma.progressLog.findMany({
      where: { userId, userMediaId: id },
      orderBy: { recordedAt: "desc" },
      take: 100,
    });

    return NextResponse.json({ logs });
  } catch (err) {
    console.error("GET /api/media/[id]/progress-log error:", err);
    return internalErrorResponse("Failed to load progress history");
  }
}
