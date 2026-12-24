import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import { evaluateAchievements } from "@/lib/domain/achievements";
import { SafeIdSchema } from "@/lib/domain/validation";
import {
  unauthorizedResponse,
  notFoundResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const CreateCustomAchievementSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).nullable().optional(),
  targetCount: z.number().int().min(1).max(10000).default(1),
  currentCount: z.number().int().min(0).max(10000).default(0),
  unit: z.string().trim().min(1).max(32).default("titles"),
});

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const [items, sessions, custom] = await Promise.all([
      loadUserMediaForDomain(userId),
      prisma.activitySession.findMany({
        where: { userId, isPrivate: false },
        select: { activeSeconds: true, startedAt: true, isPrivate: true, status: true },
      }),
      prisma.customAchievement.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const summary = evaluateAchievements({ items, sessions });
    return NextResponse.json({ summary, custom });
  } catch (err) {
    console.error("GET /api/achievements error:", err);
    return internalErrorResponse("Failed to evaluate achievements");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = CreateCustomAchievementSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const unlockedAt = parsed.data.currentCount >= parsed.data.targetCount ? new Date() : null;
    const item = await prisma.customAchievement.create({
      data: { userId, ...parsed.data, unlockedAt },
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    console.error("POST /api/achievements error:", err);
    return internalErrorResponse("Failed to create custom achievement");
  }
}

export async function DELETE(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const check = SafeIdSchema.safeParse(id);
    if (!check.success) return validationErrorResponse(check.error);

    const existing = await prisma.customAchievement.findFirst({ where: { id, userId } });
    if (!existing) return notFoundResponse("Achievement not found");
    await prisma.customAchievement.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/achievements error:", err);
    return internalErrorResponse("Failed to delete custom achievement");
  }
}
