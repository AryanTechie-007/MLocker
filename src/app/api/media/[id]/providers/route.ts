import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { listTitleHistory } from "@/lib/db/media-history";
import { emitSyncChanged } from "@/lib/sync-events";
import { OptionalSafeUrlSchema } from "@/lib/domain/validation";
import {
  internalErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";

const CreateProviderRefSchema = z.object({
  provider: z.string().trim().min(1).max(64),
  externalId: z.string().trim().min(1).max(200),
  url: OptionalSafeUrlSchema,
  isPrimary: z.boolean().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = CreateProviderRefSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { id } = await context.params;
    const media = await prisma.userMedia.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!media) return notFoundResponse("Media item not found");

    const provider = parsed.data.provider.toLowerCase();
    const externalId = parsed.data.externalId;

    await prisma.$transaction(async (tx) => {
      if (parsed.data.isPrimary) {
        await tx.mediaProviderRef.updateMany({
          where: { userId, userMediaId: id },
          data: { isPrimary: false },
        });
      }
      await tx.mediaProviderRef.upsert({
        where: { userId_provider_externalId: { userId, provider, externalId } },
        create: {
          userId,
          userMediaId: id,
          provider,
          externalId,
          url: parsed.data.url ?? null,
          isPrimary: Boolean(parsed.data.isPrimary),
        },
        update: {
          userMediaId: id,
          ...(parsed.data.url !== undefined ? { url: parsed.data.url ?? null } : {}),
          ...(parsed.data.isPrimary !== undefined ? { isPrimary: parsed.data.isPrimary } : {}),
        },
      });
    });

    const history = await listTitleHistory(userId, id);
    emitSyncChanged(userId, { source: "local" });
    return NextResponse.json(history, { status: 201 });
  } catch (err) {
    console.error("POST /api/media/[id]/providers error:", err);
    return internalErrorResponse("Failed to save provider reference");
  }
}
