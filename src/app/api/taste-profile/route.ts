import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import {
  buildTasteProfile,
  compareTasteProfiles,
  exportPortableTaste,
} from "@/lib/domain/taste-profile";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const PortableTasteSchema = z.object({
  format: z.literal("mlocker-taste"),
  version: z.literal(1),
  displayName: z.string().trim().max(80),
  generatedAt: z.string(),
  archetype: z.string(),
  genreShares: z.record(z.string(), z.number()),
  topMedium: z.string().nullable(),
  titles: z
    .array(
      z.object({
        key: z.string(),
        title: z.string(),
        mediaType: z.string(),
        rating: z.number().nullable(),
        isFavorite: z.boolean(),
      })
    )
    .max(2000),
});

export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const items = await loadUserMediaForDomain(userId);
    const profile = buildTasteProfile(items);

    if (url.searchParams.get("download") === "1") {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, username: true, email: true },
      });
      const displayName = user?.name?.trim() || user?.username || user?.email?.split("@")[0] || "MLocker User";
      const file = exportPortableTaste(displayName, items, profile);
      return new NextResponse(JSON.stringify(file, null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": 'attachment; filename="mlocker-taste.mltaste.json"',
        },
      });
    }

    return NextResponse.json({ profile });
  } catch (err) {
    console.error("GET /api/taste-profile error:", err);
    return internalErrorResponse("Failed to build taste profile");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = PortableTasteSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const items = await loadUserMediaForDomain(userId);
    const profile = buildTasteProfile(items);
    const compatibility = compareTasteProfiles(items, profile, parsed.data);
    return NextResponse.json({ compatibility });
  } catch (err) {
    console.error("POST /api/taste-profile error:", err);
    return internalErrorResponse("Failed to compare taste profiles");
  }
}
