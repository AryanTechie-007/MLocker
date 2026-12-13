import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { SyncConfigUpdateSchema } from "@/lib/domain/sync";
import { ensureSyncConfig } from "@/lib/db/sync";
import { validateSyncFolderPath } from "@/lib/db/sync-folder";
import {
  internalErrorResponse,
  unauthorizedResponse,
  validationErrorResponse,
} from "@/lib/api-response";
import { ZodError } from "zod";

/**
 * PATCH /api/sync/config
 * Updates LAN sync or Syncthing folder settings for the signed-in account.
 */
export async function PATCH(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const parsed = SyncConfigUpdateSchema.safeParse(
      await req.json().catch(() => null)
    );
    if (!parsed.success) return validationErrorResponse(parsed.error);

    await ensureSyncConfig(userId);

    let validatedFolder: string | null | undefined = parsed.data.syncFolderPath;
    if (typeof validatedFolder === "string") {
      try {
        validatedFolder = validateSyncFolderPath(validatedFolder);
      } catch (err) {
        return validationErrorResponse(
          new ZodError([
            {
              code: "custom",
              message: err instanceof Error ? err.message : "Invalid sync folder",
              path: ["syncFolderPath"],
            },
          ])
        );
      }
    }

    const updated = await prisma.userSyncConfig.update({
      where: { userId },
      data: {
        ...(parsed.data.lanSyncEnabled !== undefined
          ? { lanSyncEnabled: parsed.data.lanSyncEnabled }
          : {}),
        ...(parsed.data.lanSyncPort !== undefined
          ? { lanSyncPort: parsed.data.lanSyncPort }
          : {}),
        ...(validatedFolder !== undefined
          ? { syncFolderPath: validatedFolder, lastFolderError: null }
          : {}),
      },
      select: {
        syncNamespaceId: true,
        desktopDeviceId: true,
        syncFolderPath: true,
        lanSyncEnabled: true,
        lanSyncPort: true,
      },
    });

    return NextResponse.json({ config: updated });
  } catch (error) {
    console.error("PATCH /api/sync/config error:", error);
    return internalErrorResponse("Failed to update sync configuration");
  }
}
