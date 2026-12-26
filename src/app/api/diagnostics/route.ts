import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { getPosterCacheStats } from "@/lib/poster-cache";
import { internalErrorResponse, unauthorizedResponse } from "@/lib/api-response";
import pkg from "../../../../package.json";

/**
 * GET /api/diagnostics
 * Privacy-safe diagnostic snapshot: zero titles, zero usernames/emails, zero tokens, zero secrets.
 */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const [mediaCount, collectionCount, sessionCount, deviceCount, posterRows, versionRows] = await Promise.all([
      prisma.userMedia.count({ where: { userId } }),
      prisma.collection.count({ where: { userId } }),
      prisma.activitySession.count({ where: { userId } }),
      prisma.device.count({ where: { userId, revokedAt: null } }),
      prisma.userMedia.findMany({
        where: { userId, posterUrl: { not: null } },
        select: { posterUrl: true },
      }),
      prisma.$queryRawUnsafe<Array<{ user_version: bigint | number }>>("PRAGMA user_version").catch(() => []),
    ]);

    const rawVer = versionRows[0]?.user_version;
    const schemaVersion = typeof rawVer === "bigint" ? Number(rawVer) : Number(rawVer ?? 0);
    const libraryUrls = posterRows.map((r) => r.posterUrl).filter((u): u is string => Boolean(u));
    const cache = getPosterCacheStats(libraryUrls);

    return NextResponse.json({
      diagnostics: {
        appVersion: pkg.version,
        platform: process.platform,
        arch: process.arch,
        nodeVersion: process.version,
        schemaVersion,
        counts: {
          media: mediaCount,
          collections: collectionCount,
          sessions: sessionCount,
          activeDevices: deviceCount,
        },
        posterCache: {
          files: cache.files,
          sizeMb: Number((cache.totalBytes / 1024 / 1024).toFixed(2)),
          libraryFiles: cache.libraryFiles,
          librarySizeMb: Number((cache.libraryBytes / 1024 / 1024).toFixed(2)),
          otherFiles: cache.otherFiles,
          otherSizeMb: Number((cache.otherBytes / 1024 / 1024).toFixed(2)),
        },
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("GET /api/diagnostics error:", error);
    return internalErrorResponse("Failed to collect diagnostics");
  }
}
