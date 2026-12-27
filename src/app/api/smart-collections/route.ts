import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import { SmartFilterSchema, applySmartFilter } from "@/lib/domain/smart-collections";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const CreateSmartCollectionSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  filters: SmartFilterSchema,
});

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const [saved, items, metaRows, refCounts] = await Promise.all([
      prisma.smartCollection.findMany({
        where: { userId },
        orderBy: { updatedAt: "desc" },
      }),
      loadUserMediaForDomain(userId),
      prisma.userMedia.findMany({
        where: { userId },
        select: { id: true, repeatCount: true, lastActivityAt: true, updatedAt: true },
      }),
      prisma.mediaProviderRef.groupBy({
        by: ["userMediaId"],
        where: { userId },
        _count: { _all: true },
      }),
    ]);

    const metaMap = new Map(metaRows.map((r) => [r.id, r]));
    const refSet = new Set(refCounts.filter((r) => r._count._all > 0).map((r) => r.userMediaId));
    const enrichedItems = items.map((item) => {
      const m = metaMap.get(item.id);
      return {
        ...item,
        repeatCount: m?.repeatCount ?? 0,
        hasProviderRef: refSet.has(item.id),
        lastActivityAtMs: (m?.lastActivityAt ?? m?.updatedAt)?.getTime() ?? null,
      };
    });

    const collections = saved.map((sc) => {
      let filters = {};
      try {
        filters = SmartFilterSchema.parse(JSON.parse(sc.filtersJson));
      } catch {
        filters = {};
      }
      const matches = applySmartFilter(enrichedItems, filters);
      return {
        id: sc.id,
        name: sc.name,
        description: sc.description,
        filters,
        matchCount: matches.length,
        previewIds: matches.slice(0, 6).map((m) => m.id),
      };
    });

    return NextResponse.json({ collections });
  } catch (err) {
    console.error("GET /api/smart-collections error:", err);
    return internalErrorResponse("Failed to load smart collections");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = CreateSmartCollectionSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const created = await prisma.smartCollection.create({
      data: {
        userId,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        filtersJson: JSON.stringify(parsed.data.filters),
      },
    });
    return NextResponse.json({ collection: created }, { status: 201 });
  } catch (err) {
    console.error("POST /api/smart-collections error:", err);
    return internalErrorResponse("Failed to create smart collection");
  }
}
