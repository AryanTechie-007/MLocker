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
  ImportConflictStrategySchema,
  ImportResolutionMapSchema,
  MAX_RESOLUTION_ENTRIES,
  type ImportConflictStrategy,
  type ImportItemAction,
} from "@/lib/domain/import-conflicts";
import {
  unauthorizedResponse,
  badRequestResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/**
 * POST /api/data/import?dryRun=1&defaultConflict=skip|merge|overwrite
 * Body: raw file bytes (backwards-compatible) OR multipart/form-data containing
 * `file`, optional `defaultConflict`, and optional JSON `resolutions` map.
 *
 * With dryRun=1 the import runs inside a rolled-back transaction, returning
 * exact preview counts, newItems, and conflicting records with diff fields.
 */
export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) {
      return unauthorizedResponse();
    }

    const url = new URL(req.url);
    const contentType = req.headers.get("content-type") ?? "";
    let bytes: Uint8Array;
    let fileName = "";
    let defaultConflict: ImportConflictStrategy = "skip";
    let resolutions: Record<string, ImportItemAction> = {};

    const rawQueryStrategy = url.searchParams.get("defaultConflict");
    if (rawQueryStrategy) {
      const parsedStrategy = ImportConflictStrategySchema.safeParse(rawQueryStrategy);
      if (!parsedStrategy.success) {
        return badRequestResponse("Invalid defaultConflict strategy", undefined, "INVALID_CONFLICT_STRATEGY");
      }
      defaultConflict = parsedStrategy.data;
    }

    if (contentType.toLowerCase().startsWith("multipart/form-data")) {
      const form = await req.formData().catch(() => null);
      if (!form) {
        return badRequestResponse("Invalid multipart import payload", undefined, "INVALID_IMPORT_FILE");
      }
      const fileEntry = form.get("file");
      if (!(fileEntry instanceof File)) {
        return badRequestResponse("Missing import file", undefined, "INVALID_IMPORT_FILE");
      }
      if (fileEntry.size > MAX_ARCHIVE_BYTES) {
        return NextResponse.json(
          {
            error: `The file is too large (limit ${MAX_ARCHIVE_BYTES / 1024 / 1024} MB).`,
            code: "PAYLOAD_TOO_LARGE",
          },
          { status: 413 }
        );
      }
      fileName = (fileEntry.name || "").slice(0, 200);
      bytes = new Uint8Array(await fileEntry.arrayBuffer());

      const formStrategy = form.get("defaultConflict");
      if (typeof formStrategy === "string" && formStrategy.trim().length > 0) {
        const parsedStrategy = ImportConflictStrategySchema.safeParse(formStrategy.trim());
        if (!parsedStrategy.success) {
          return badRequestResponse("Invalid defaultConflict strategy", undefined, "INVALID_CONFLICT_STRATEGY");
        }
        defaultConflict = parsedStrategy.data;
      }

      const rawResolutions = form.get("resolutions");
      if (typeof rawResolutions === "string" && rawResolutions.trim().length > 0) {
        let jsonRes: unknown;
        try {
          jsonRes = JSON.parse(rawResolutions);
        } catch {
          return badRequestResponse("Invalid resolutions JSON", undefined, "INVALID_RESOLUTIONS");
        }
        const parsedRes = ImportResolutionMapSchema.safeParse(jsonRes);
        if (!parsedRes.success || Object.keys(parsedRes.data).length > MAX_RESOLUTION_ENTRIES) {
          return badRequestResponse("Invalid resolutions payload", undefined, "INVALID_RESOLUTIONS");
        }
        resolutions = parsedRes.data;
      }
    } else {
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

      bytes = new Uint8Array(await req.arrayBuffer());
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
      fileName = (req.headers.get("x-import-filename") || "").slice(0, 200);
    }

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

    const dryRun = url.searchParams.get("dryRun") === "1";
    const summary = await importUserData(prisma, userId, parsed, {
      dryRun,
      defaultConflict,
      resolutions,
    });

    if (
      !dryRun &&
      (summary.mediaAdded > 0 ||
        summary.mediaUpdated > 0 ||
        summary.sourcesAdded > 0 ||
        summary.collectionsAdded > 0 ||
        summary.sessionsAdded > 0)
    ) {
      emitSyncChanged(userId, { source: "local" });
    }

    return NextResponse.json({ summary, format });
  } catch (error) {
    console.error("POST /api/data/import error:", error);
    return internalErrorResponse("Failed to import the file. Nothing was changed.");
  }
}
