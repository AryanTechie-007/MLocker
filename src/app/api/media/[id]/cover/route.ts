import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SafeIdSchema, MediaTypeEnum } from "@/lib/domain/validation";
import { pickReplacementCover } from "@/lib/domain/cover-fallback";
import { searchCandidatesByType } from "@/lib/api/unified-search";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/**
 * POST /api/media/[id]/cover
 *
 * Called by the client when an item's poster fails to load (e.g. the cover host
 * is down). Looks the title up with the key-free providers for its media type,
 * and if one has the same title and year with a poster on a different host,
 * saves that poster on the item. Returns { posterUrl, replaced }.
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const idValidation = SafeIdSchema.safeParse(id);
    if (!idValidation.success) {
      return validationErrorResponse(idValidation.error);
    }

    const userId = await getUserId();
    if (!userId) {
      return unauthorizedResponse();
    }

    const item = await prisma.userMedia.findFirst({
      where: { id, userId },
      select: {
        id: true,
        title: true,
        year: true,
        mediaType: true,
        posterUrl: true,
        updatedAt: true,
      },
    });
    if (!item) {
      return notFoundResponse("Media item not found");
    }

    const type = MediaTypeEnum.safeParse(item.mediaType);
    if (!type.success) {
      return NextResponse.json({ posterUrl: item.posterUrl, replaced: false });
    }

    const candidates = await searchCandidatesByType(item.title, type.data);
    const replacement = pickReplacementCover(item, candidates);

    if (!replacement) {
      return NextResponse.json({ posterUrl: item.posterUrl, replaced: false });
    }

    // Scoped by userId again so the write can only ever touch the caller's item.
    const updated = await prisma.userMedia.updateMany({
      where: { id, userId },
      // Keep updatedAt: a cover swap shouldn't move the item in "Recently Updated".
      data: { posterUrl: replacement, updatedAt: item.updatedAt },
    });
    if (updated.count === 0) {
      return notFoundResponse("Media item not found");
    }

    return NextResponse.json({ posterUrl: replacement, replaced: true });
  } catch (error) {
    console.error("POST /api/media/[id]/cover error:", error);
    return internalErrorResponse("Failed to look up a replacement cover");
  }
}
