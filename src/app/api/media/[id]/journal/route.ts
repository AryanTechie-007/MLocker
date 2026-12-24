import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SafeIdSchema } from "@/lib/domain/validation";
import { CreateJournalEntrySchema } from "@/lib/domain/journal";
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

    const entries = await prisma.journalEntry.findMany({
      where: { userId, userMediaId: id },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ entries });
  } catch (err) {
    console.error("GET /api/media/[id]/journal error:", err);
    return internalErrorResponse("Failed to load journal entries");
  }
}

export async function POST(
  req: Request,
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

    const raw = await req.json().catch(() => null);
    const parsed = CreateJournalEntrySchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const entry = await prisma.journalEntry.create({
      data: {
        userId,
        userMediaId: id,
        entryType: parsed.data.entryType,
        unitLabel: parsed.data.unitLabel ?? null,
        title: parsed.data.title ?? null,
        body: parsed.data.body,
        isSpoiler: parsed.data.isSpoiler,
      },
    });
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    console.error("POST /api/media/[id]/journal error:", err);
    return internalErrorResponse("Failed to save journal entry");
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const idCheck = SafeIdSchema.safeParse(id);
    if (!idCheck.success) return validationErrorResponse(idCheck.error);
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const entryId = new URL(req.url).searchParams.get("entryId") ?? "";
    const entryCheck = SafeIdSchema.safeParse(entryId);
    if (!entryCheck.success) return validationErrorResponse(entryCheck.error);

    const existing = await prisma.journalEntry.findFirst({
      where: { id: entryId, userId, userMediaId: id },
    });
    if (!existing) return notFoundResponse("Journal entry not found");
    await prisma.journalEntry.delete({ where: { id: entryId } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/media/[id]/journal error:", err);
    return internalErrorResponse("Failed to delete journal entry");
  }
}
