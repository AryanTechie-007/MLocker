import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import {
  STARTER_FRANCHISE_TEMPLATES,
  computeFranchiseProgress,
} from "@/lib/domain/franchises";
import { normalizeTitle } from "@/lib/domain/cover-fallback";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const CreateFranchiseSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  templateId: z.string().trim().max(64).optional(),
});

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const franchises = await prisma.franchise.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      include: {
        entries: {
          orderBy: { recommendedOrder: "asc" },
          include: {
            userMedia: { select: { id: true, status: true, posterUrl: true } },
          },
        },
      },
    });

    const mapped = franchises.map((f) => {
      const entries = f.entries.map((e) => ({
        id: e.id,
        userMediaId: e.userMediaId,
        title: e.title,
        mediaType: e.mediaType,
        relationType: e.relationType,
        isCanon: e.isCanon,
        chronologicalOrder: e.chronologicalOrder,
        releaseOrder: e.releaseOrder,
        recommendedOrder: e.recommendedOrder,
        notes: e.notes,
        status: e.userMedia?.status ?? null,
        posterUrl: e.userMedia?.posterUrl ?? null,
      }));
      return {
        id: f.id,
        name: f.name,
        description: f.description,
        entries,
        progress: computeFranchiseProgress(entries, false),
        canonProgress: computeFranchiseProgress(entries, true),
      };
    });

    return NextResponse.json({
      franchises: mapped,
      templates: STARTER_FRANCHISE_TEMPLATES.map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        count: t.entries.length,
      })),
    });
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

    const template = parsed.data.templateId
      ? STARTER_FRANCHISE_TEMPLATES.find((t) => t.id === parsed.data.templateId)
      : null;

    const name = parsed.data.name || template?.name;
    if (!name) {
      return NextResponse.json(
        { error: "Franchise name or valid templateId is required", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }

    const userMedia = template
      ? await prisma.userMedia.findMany({
          where: { userId },
          select: { id: true, title: true, mediaType: true },
        })
      : [];
    const byKey = new Map(userMedia.map((m) => [`${m.mediaType}|${normalizeTitle(m.title)}`, m.id]));

    const created = await prisma.franchise.create({
      data: {
        userId,
        name,
        description: parsed.data.description ?? template?.description ?? null,
        ...(template
          ? {
              entries: {
                create: template.entries.map((e) => ({
                  title: e.title,
                  mediaType: e.mediaType,
                  relationType: e.relationType,
                  isCanon: e.isCanon,
                  chronologicalOrder: e.chronologicalOrder,
                  releaseOrder: e.releaseOrder,
                  recommendedOrder: e.recommendedOrder,
                  notes: e.notes,
                  userMediaId: byKey.get(`${e.mediaType}|${normalizeTitle(e.title)}`) ?? null,
                })),
              },
            }
          : {}),
      },
      include: { entries: true },
    });

    return NextResponse.json({ franchise: created }, { status: 201 });
  } catch (err) {
    console.error("POST /api/franchises error:", err);
    return internalErrorResponse("Failed to create franchise");
  }
}
