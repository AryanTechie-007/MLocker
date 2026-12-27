import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { findDuplicateGroups } from "@/lib/domain/duplicates";
import { internalErrorResponse, unauthorizedResponse } from "@/lib/api-response";

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const items = await prisma.userMedia.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      include: {
        providerRefs: {
          select: { provider: true, externalId: true },
        },
      },
    });

    const groups = findDuplicateGroups(items);
    return NextResponse.json({
      groups,
      totalDuplicateEntries: groups.reduce((acc, g) => acc + (g.items.length - 1), 0),
    });
  } catch (error) {
    console.error("GET /api/media/duplicates error:", error);
    return internalErrorResponse("Failed to scan for duplicate titles");
  }
}
