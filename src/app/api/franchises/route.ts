import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { computeFranchiseProgress, FranchiseEntryInputSchema, sortFranchiseEntries } from "@/lib/domain/franchise-engine";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const CreateFranchiseSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  entries: z.array(FranchiseEntryInputSchema).max(100).optional(),
});

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const [franchises, mediaRows] = await Promise.all([
      prisma.franchise.findMany({
        where: { userId },
        include: { entries: true },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.userMedia.findMany({
        where: { userId },
        select: { id: true, status: true },
      }),
    ]);

    const statusById = Object.fromEntries(mediaRows.map((m) => [m.id, m.status]));

    const hydrated = franchises.map((f) => ({
      id: f.id,
      name: f.name,
      description: f.description,
      entries: sortFranchiseEntries(f.entries, "recommended"),
      progress: computeFranchiseProgress(f.entries, statusById),
    }));

    return NextResponse.json({ franchises: hydrated });
  } catch (err) {
    console.error("GET /api/franchises error:", err);
    return internalErrorResponse("Failed to load franchises");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = CreateFranchiseSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const linkedIds = (parsed.data.entries ?? [])
      .map((e) => e.userMediaId)
      .filter((id): id is string => Boolean(id));
    if (linkedIds.length > 0) {
      const ownedCount = await prisma.userMedia.count({
        where: { userId, id: { in: linkedIds } },
      });
      if (ownedCount !== new Set(linkedIds).size) {
        return notFoundResponse("Referenced media item not found");
      }
    }

    const created = await prisma.franchise.create({
      data: {
        userId,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        entries: parsed.data.entries?.length
          ? {
              create: parsed.data.entries.map((e, idx) => ({
                title: e.title,
                mediaType: e.mediaType,
                relationType: e.relationType,
                isCanon: e.isCanon,
                chronologicalOrder: e.chronologicalOrder || idx + 1,
                releaseOrder: e.releaseOrder || idx + 1,
                recommendedOrder: e.recommendedOrder || idx + 1,
                userMediaId: e.userMediaId ?? null,
                notes: e.notes ?? null,
              })),
            }
          : undefined,
      },
      include: { entries: true },
    });

    return NextResponse.json({ franchise: created }, { status: 201 });
  } catch (err) {
    console.error("POST /api/franchises error:", err);
    return internalErrorResponse("Failed to create franchise");
  }
}
