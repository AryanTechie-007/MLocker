import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { readArchive, ArchiveError, MAX_ARCHIVE_BYTES } from "@/lib/data-archive";
import { parseImportDocuments, ImportFormatError, ARCHIVE_FILES } from "@/lib/domain/data-export";
import { importUserData } from "@/lib/db/data-transfer";
import {
  unauthorizedResponse,
  badRequestResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/**
 * POST /api/data/import?dryRun=1
 * Body: the raw .zip bytes (Content-Type: application/zip).
 *
 * Merges an MLocker export into the signed-in user's library. With dryRun=1 the
 * import runs inside a transaction that is rolled back, returning an exact preview.
 */
export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) {
      return unauthorizedResponse();
    }

    const declaredLength = Number(req.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_ARCHIVE_BYTES) {
      return NextResponse.json(
        {
          error: `The file is too large (limit ${MAX_ARCHIVE_BYTES / 1024 / 1024} MB).`,
          code: "PAYLOAD_TOO_LARGE",
        },
        { status: 413 }
      );
    }

    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.byteLength > MAX_ARCHIVE_BYTES) {
      return NextResponse.json(
        {
          error: `The file is too large (limit ${MAX_ARCHIVE_BYTES / 1024 / 1024} MB).`,
          code: "PAYLOAD_TOO_LARGE",
        },
        { status: 413 }
      );
    }

    let parsed;
    try {
      const docs = readArchive(bytes);
      parsed = parseImportDocuments({
        manifest: docs[ARCHIVE_FILES.manifest],
        library: docs[ARCHIVE_FILES.library],
        collections: docs[ARCHIVE_FILES.collections],
        sessions: docs[ARCHIVE_FILES.sessions],
        preferences: docs[ARCHIVE_FILES.preferences],
      });
    } catch (err) {
      if (err instanceof ArchiveError || err instanceof ImportFormatError) {
        return badRequestResponse(err.message, undefined, "INVALID_IMPORT_FILE");
      }
      throw err;
    }

    const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
    const summary = await importUserData(prisma, userId, parsed, { dryRun });

    return NextResponse.json({ summary });
  } catch (error) {
    console.error("POST /api/data/import error:", error);
    return internalErrorResponse("Failed to import the file. Nothing was changed.");
  }
}
