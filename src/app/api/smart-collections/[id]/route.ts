import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import { SmartFilterSchema, applySmartFilter } from "@/lib/domain/smart-collections";
import { SafeIdSchema } from "@/lib/domain/validation";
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

    const sc = await prisma.smartCollection.findFirst({ where: { id, userId } });
    if (!sc) return notFoundResponse("Smart collection not found");

    const items = await loadUserMediaForDomain(userId);
    const filters = SmartFilterSchema.parse(JSON.parse(sc.filtersJson));
    const matches = applySmartFilter(items, filters);
    return NextResponse.json({ collection: sc, filters, matches });
  } catch (err) {
    console.error("GET /api/smart-collections/[id] error:", err);
    return internalErrorResponse("Failed to evaluate smart collection");
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const idCheck = SafeIdSchema.safeParse(id);
    if (!idCheck.success) return validationErrorResponse(idCheck.error);
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const existing = await prisma.smartCollection.findFirst({ where: { id, userId } });
    if (!existing) return notFoundResponse("Smart collection not found");
    await prisma.smartCollection.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/smart-collections/[id] error:", err);
    return internalErrorResponse("Failed to delete smart collection");
  }
}
