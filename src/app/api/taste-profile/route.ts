import { NextResponse } from "next/server";
import { z } from "zod";
import { strFromU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import { ArchiveError, MAX_ARCHIVE_BYTES, extractZipEntries } from "@/lib/data-archive";
import { ARCHIVE_FILES } from "@/lib/domain/data-export";
import {
  buildTasteProfile,
  compareTasteProfiles,
  exportPortableTaste,
  type PortableTasteFile,
  type TasteSourceItem,
} from "@/lib/domain/taste-profile";
import {
  badRequestResponse,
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

const LibraryExportLooseSchema = z.object({
  items: z
    .array(
      z.object({
        ref: z.string().optional(),
        mediaType: z.string(),
        title: z.string(),
        genres: z.array(z.string()).optional().default([]),
        rating: z.number().nullable().optional().default(null),
        status: z.string().optional().default("completed"),
        isFavorite: z.boolean().optional().default(false),
        year: z.number().nullable().optional().default(null),
        tags: z.array(z.string()).optional().default([]),
      })
    )
    .max(20000),
});

function parseToPortableTaste(raw: unknown, fallbackName = "Friend"): PortableTasteFile | null {
  const tasteParsed = PortableTasteSchema.safeParse(raw);
  if (tasteParsed.success) return tasteParsed.data;

  const libParsed = LibraryExportLooseSchema.safeParse(raw);
  if (libParsed.success && libParsed.data.items.length > 0) {
    const items: TasteSourceItem[] = libParsed.data.items.map((it, idx) => ({
      id: it.ref || `friend-${idx}`,
      mediaType: it.mediaType,
      title: it.title,
      genres: it.genres,
      rating: it.rating,
      status: it.status,
      isFavorite: it.isFavorite,
      year: it.year,
      tags: it.tags,
    }));
    const friendProfile = buildTasteProfile(items);
    return exportPortableTaste(fallbackName, items, friendProfile);
  }
  return null;
}

function resolveLibraryEntry(path: string): string | null {
  const clean = path.replace(/\\/g, "/");
  if (clean.startsWith("__MACOSX/") || clean.endsWith("/")) return null;
  const parts = clean.split("/").filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return null;
  const base = parts[parts.length - 1];
  return base === ARCHIVE_FILES.library ? base : null;
}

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

    const contentType = req.headers.get("content-type") || "";
    let friendTaste: PortableTasteFile | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData().catch(() => null);
      const uploaded = form?.get("file");
      if (!(uploaded instanceof File)) {
        return badRequestResponse("Please attach a .zip or .json file.");
      }
      if (uploaded.size > MAX_ARCHIVE_BYTES) {
        return badRequestResponse("File is too large.");
      }

      const fallbackName = uploaded.name
        .replace(/\.(mltaste\.json|json|zip)$/i, "")
        .replace(/^mlocker-(export|taste)-?/i, "")
        .trim() || "Friend";

      const lowerName = uploaded.name.toLowerCase();
      const bytes = new Uint8Array(await uploaded.arrayBuffer());
      const looksLikeZip =
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04;

      if (lowerName.endsWith(".zip") || looksLikeZip) {
        let entries: Map<string, Uint8Array>;
        try {
          entries = extractZipEntries(bytes, resolveLibraryEntry);
        } catch (err) {
          if (err instanceof ArchiveError) {
            return badRequestResponse(err.message);
          }
          throw err;
        }
        const libBytes = entries.get(ARCHIVE_FILES.library);
        if (!libBytes) {
          return badRequestResponse("No library.json found inside this .zip backup.");
        }
        const parsedJson = JSON.parse(strFromU8(libBytes));
        friendTaste = parseToPortableTaste(parsedJson, fallbackName);
      } else {
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(strFromU8(bytes));
        } catch {
          return badRequestResponse("This file is not valid JSON.");
        }
        friendTaste = parseToPortableTaste(parsedJson, fallbackName);
      }

      if (!friendTaste) {
        return badRequestResponse("Unsupported file format. Upload an MLocker .mltaste.json, library.json, or .zip export.");
      }
    } else {
      const raw = await req.json().catch(() => null);
      const parsedDirect = parseToPortableTaste(raw, "Friend");
      if (!parsedDirect) {
        const tasteCheck = PortableTasteSchema.safeParse(raw);
        if (!tasteCheck.success) return validationErrorResponse(tasteCheck.error);
        return badRequestResponse("Invalid taste profile file.");
      }
      friendTaste = parsedDirect;
    }

    const items = await loadUserMediaForDomain(userId);
    const profile = buildTasteProfile(items);
    const compatibility = compareTasteProfiles(items, profile, friendTaste);
    return NextResponse.json({ compatibility });
  } catch (err) {
    console.error("POST /api/taste-profile error:", err);
    return internalErrorResponse("Failed to compare taste profiles");
  }
}
