import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { ArchiveError, MAX_ARCHIVE_BYTES } from "@/lib/data-archive";
import { ImportFormatError } from "@/lib/domain/data-export";
import { ExternalImportError } from "@/lib/domain/external-import";
import { readImportFile, type ImportSourceFormat } from "@/lib/import-file";
import { importUserData } from "@/lib/db/data-transfer";
import { emitSyncChanged } from "@/lib/sync-events";
import {
  unauthorizedResponse,
  badRequestResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/**
 * POST /api/data/import?dryRun=1
 * Body: the raw file bytes. Accepts an MLocker backup (.zip), a Letterboxd
 * export (.zip or .csv), a Goodreads library export (.csv) or a MyAnimeList
 * export (.xml / .xml.gz). Optional X-Import-Filename header: format hint.
 *
 * Merges the file into the signed-in user's library. With dryRun=1 the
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

    // Only used as a format hint (e.g. "watchlist.csv"); never touches the filesystem.
    const fileName = (req.headers.get("x-import-filename") || "").slice(0, 200);

    let format: ImportSourceFormat;
    let parsed;
    try {
      ({ format, parsed } = readImportFile(bytes, fileName));
    } catch (err) {
      if (err instanceof ArchiveError || err instanceof ImportFormatError || err instanceof ExternalImportError) {
        return badRequestResponse(err.message, undefined, "INVALID_IMPORT_FILE");
      }
      throw err;
    }

    const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
    const summary = await importUserData(prisma, userId, parsed, { dryRun });

    if (!dryRun && (summary.mediaAdded > 0 || summary.sourcesAdded > 0 || summary.collectionsAdded > 0 || summary.sessionsAdded > 0)) {
      emitSyncChanged(userId, { source: "local" });
    }

    return NextResponse.json({ summary, format });
  } catch (error) {
    console.error("POST /api/data/import error:", error);
    return internalErrorResponse("Failed to import the file. Nothing was changed.");
  }
}
