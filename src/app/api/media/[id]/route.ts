import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { emitSyncChanged } from "@/lib/sync-events";
import { Prisma } from "@prisma/client";
import { SafeIdSchema, UpdateMediaSchema } from "@/lib/domain/validation";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

export async function GET(
  req: Request,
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
      include: {
        sources: {
          orderBy: { createdAt: "asc" },
        },
        collectionItems: {
          where: {
            collection: {
              userId,
            },
          },
          include: {
            collection: true,
          },
        },
      },
    });

    if (!item) {
      return notFoundResponse("Media item not found");
    }

    return NextResponse.json({ item });
  } catch (error) {
    console.error("GET /api/media/[id] error:", error);
    return internalErrorResponse("Failed to fetch media item");
  }
}

export async function PATCH(
  req: Request,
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

    const existing = await prisma.userMedia.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      return notFoundResponse("Media item not found");
    }

    const rawBody = await req.json().catch(() => null);
    const parseResult = UpdateMediaSchema.safeParse(rawBody);

    if (!parseResult.success) {
      return validationErrorResponse(parseResult.error);
    }

    const body = parseResult.data;
    const updateData: Prisma.UserMediaUpdateInput = {};

    if (body.status !== undefined) updateData.status = body.status;
    if (body.rating !== undefined) updateData.rating = body.rating;
    if (body.review !== undefined) updateData.review = body.review;
    if (body.isFavorite !== undefined) updateData.isFavorite = body.isFavorite;
    if (body.watchedEpisodes !== undefined) updateData.watchedEpisodes = body.watchedEpisodes;
    if (body.totalEpisodes !== undefined) updateData.totalEpisodes = body.totalEpisodes;
    if (body.readChapters !== undefined) updateData.readChapters = body.readChapters;
    if (body.totalChapters !== undefined) updateData.totalChapters = body.totalChapters;
    if (body.hoursPlayed !== undefined) updateData.hoursPlayed = body.hoursPlayed;
    if (body.tags !== undefined) {
      updateData.tags = Array.isArray(body.tags) ? JSON.stringify(body.tags) : body.tags;
    }
    if (body.startDate !== undefined) updateData.startDate = body.startDate;
    if (body.endDate !== undefined) updateData.endDate = body.endDate;
    if (body.formatTag !== undefined) updateData.formatTag = body.formatTag || null;
    if (body.structuredRatings !== undefined) {
      updateData.structuredRatings =
        body.structuredRatings === null
          ? null
          : typeof body.structuredRatings === "string"
            ? body.structuredRatings
            : JSON.stringify(body.structuredRatings);
    }

    const updated = await prisma.userMedia.update({
      where: { id },
      data: updateData,
    });

    // When a title is marked completed, immediately close any open tracked session for it.
    if (body.status === "completed" && existing.status !== "completed") {
      await prisma.activitySession.updateMany({
        where: {
          userId,
          userMediaId: id,
          status: { in: ["active", "paused"] },
        },
        data: {
          status: "completed",
          closeReason: "user_stop",
          endedAt: new Date(),
        },
      });
    }

    // Preserve rating/review history & rewatch comparisons automatically
    const ratingChanged = body.rating !== undefined && body.rating !== existing.rating;
    const reviewChanged = body.review !== undefined && body.review !== existing.review;
    if (ratingChanged || reviewChanged || body.isRewatch) {
      await prisma.ratingHistory.create({
        data: {
          userId,
          userMediaId: id,
          rating: updated.rating,
          review: updated.review,
          isRewatch: Boolean(body.isRewatch),
          note: body.ratingNote ?? null,
        },
      });
    }

    // Date-stamped progress history log (episodes, chapters, hours, status transitions)
    const logEntries: { field: string; previousValue: string | null; newValue: string | null }[] = [];
    if (body.status !== undefined && body.status !== existing.status) {
      logEntries.push({ field: "status", previousValue: existing.status, newValue: updated.status });
    }
    if (body.watchedEpisodes !== undefined && body.watchedEpisodes !== existing.watchedEpisodes) {
      logEntries.push({
        field: "watchedEpisodes",
        previousValue: existing.watchedEpisodes !== null ? String(existing.watchedEpisodes) : null,
        newValue: updated.watchedEpisodes !== null ? String(updated.watchedEpisodes) : null,
      });
    }
    if (body.readChapters !== undefined && body.readChapters !== existing.readChapters) {
      logEntries.push({
        field: "readChapters",
        previousValue: existing.readChapters !== null ? String(existing.readChapters) : null,
        newValue: updated.readChapters !== null ? String(updated.readChapters) : null,
      });
    }
    if (body.hoursPlayed !== undefined && body.hoursPlayed !== existing.hoursPlayed) {
      logEntries.push({
        field: "hoursPlayed",
        previousValue: existing.hoursPlayed !== null ? String(existing.hoursPlayed) : null,
        newValue: updated.hoursPlayed !== null ? String(updated.hoursPlayed) : null,
      });
    }
    if (logEntries.length > 0) {
      await prisma.progressLog.createMany({
        data: logEntries.map((e) => ({
          userId,
          userMediaId: id,
          field: e.field,
          previousValue: e.previousValue,
          newValue: e.newValue,
        })),
      });
    }

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ item: updated });
  } catch (error) {
    console.error("PATCH /api/media/[id] error:", error);
    return internalErrorResponse("Failed to update media item");
  }
}

export async function DELETE(
  req: Request,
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

    const existing = await prisma.userMedia.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      return notFoundResponse("Media item not found");
    }

    await prisma.userMedia.delete({
      where: { id },
    });

    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/media/[id] error:", error);
    return internalErrorResponse("Failed to delete media item");
  }
}
