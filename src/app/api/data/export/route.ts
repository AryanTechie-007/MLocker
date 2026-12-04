import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { buildExportFiles } from "@/lib/db/data-transfer";
import { buildArchive } from "@/lib/data-archive";
import { unauthorizedResponse, internalErrorResponse } from "@/lib/api-response";
import packageJson from "../../../../../package.json";

/**
 * GET /api/data/export
 * Downloads everything in the signed-in user's library as a .zip archive.
 */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) {
      return unauthorizedResponse();
    }

    const now = new Date();
    const { files } = await buildExportFiles(prisma, userId, packageJson.version ?? null, now);
    const archive = buildArchive(files);
    const filename = `mlocker-export-${now.toISOString().slice(0, 10)}.zip`;

    return new Response(archive as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(archive.byteLength),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("GET /api/data/export error:", error);
    return internalErrorResponse("Failed to export your library");
  }
}
