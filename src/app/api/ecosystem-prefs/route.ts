import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { getUserEcosystemPreferences } from "@/lib/db/ecosystem-data";
import { EcosystemPreferencesPatchSchema } from "@/lib/domain/ecosystem-prefs";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const prefs = await getUserEcosystemPreferences(userId);
    return NextResponse.json({ preferences: prefs });
  } catch (err) {
    console.error("GET /api/ecosystem-prefs error:", err);
    return internalErrorResponse("Failed to load ecosystem preferences");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const raw = await req.json().catch(() => null);
    const parsed = EcosystemPreferencesPatchSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const current = await getUserEcosystemPreferences(userId);
    const next = { ...current, ...parsed.data };
    await prisma.user.update({
      where: { id: userId },
      data: { ecosystemPreferences: JSON.stringify(next) },
    });
    return NextResponse.json({ preferences: next });
  } catch (err) {
    console.error("POST /api/ecosystem-prefs error:", err);
    return internalErrorResponse("Failed to save ecosystem preferences");
  }
}
