/**
 * Database side of library export / import. Every query is scoped to the
 * requesting userId; IDs from an import file are never written to the database.
 */

import type { PrismaClient } from "@prisma/client";
import {
  EXPORT_FORMAT,
  EXPORT_VERSION,
  ARCHIVE_FILES,
  buildLibraryCsv,
  buildReadme,
  mediaMatchKey,
  mediaRowToExport,
  normalizeCollectionName,
  normalizeSourceUrl,
  serializeStringList,
  sessionFingerprint,
  type ExportCollection,
  type ExportManifest,
  type ExportSession,
  type ParsedImport,
} from "../domain/data-export";
import { extractNormalizedDomain } from "../domain/source-domain";
import { TrackingPreferencesSchema } from "../domain/validation";

type Db = Pick<
  PrismaClient,
  "user" | "userMedia" | "mediaSource" | "collection" | "collectionItem" | "activitySession" | "$transaction"
>;

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export async function buildExportFiles(
  db: Db,
  userId: string,
  appVersion: string | null,
  now: Date = new Date()
): Promise<{ files: Record<string, string>; manifest: ExportManifest }> {
  const [user, mediaRows, collectionRows, sessionRows] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { trackingPreferences: true } }),
    db.userMedia.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      include: {
        sources: {
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, url: true, sourceType: true },
        },
      },
    }),
    db.collection.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      include: {
        items: {
          // Defence in depth: only items that point at this user's own media.
          where: { userMedia: { userId } },
          orderBy: { order: "asc" },
          select: { userMediaId: true, order: true },
        },
      },
    }),
    db.activitySession.findMany({
      where: { userId },
      orderBy: { startedAt: "asc" },
    }),
  ]);

  const items = mediaRows.map(mediaRowToExport);

  const collections: ExportCollection[] = collectionRows.map((c) => ({
    name: c.name,
    description: c.description,
    coverUrl: c.coverUrl,
    createdAt: c.createdAt.toISOString(),
    items: c.items.map((i) => ({ mediaRef: i.userMediaId, order: i.order })),
  }));

  const sessions: ExportSession[] = sessionRows.map((s) => ({
    mediaRef: s.userMediaId,
    sourceRef: s.sourceId,
    startedAt: s.startedAt.toISOString(),
    endedAt: s.endedAt ? s.endedAt.toISOString() : null,
    activeSeconds: s.activeSeconds,
    sourceType: s.sourceType,
    isManual: s.isManual,
    status: s.status,
    closeReason: s.closeReason,
    notes: s.notes,
    progressStart: s.progressStart,
    progressEnd: s.progressEnd,
  }));

  let trackingPreferences: unknown = null;
  if (user?.trackingPreferences) {
    try {
      trackingPreferences = JSON.parse(user.trackingPreferences);
    } catch {
      trackingPreferences = null;
    }
  }

  const manifest: ExportManifest = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    appVersion,
    counts: {
      mediaItems: items.length,
      sources: items.reduce((n, i) => n + i.sources.length, 0),
      collections: collections.length,
      sessions: sessions.length,
    },
  };

  const json = (value: unknown) => JSON.stringify(value, null, 2);

  return {
    manifest,
    files: {
      [ARCHIVE_FILES.readme]: buildReadme(manifest),
      [ARCHIVE_FILES.manifest]: json(manifest),
      [ARCHIVE_FILES.libraryCsv]: buildLibraryCsv(items),
      [ARCHIVE_FILES.library]: json({ items }),
      [ARCHIVE_FILES.collections]: json({ collections }),
      [ARCHIVE_FILES.sessions]: json({ sessions }),
      [ARCHIVE_FILES.preferences]: json({ trackingPreferences }),
    },
  };
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export interface ImportSummary {
  dryRun: boolean;
  mediaAdded: number;
  mediaAlreadyPresent: number;
  sourcesAdded: number;
  collectionsAdded: number;
  collectionItemsAdded: number;
  sessionsAdded: number;
  sessionsAlreadyPresent: number;
  preferencesApplied: boolean;
  skippedRecords: number;
  problems: string[];
  /** A few titles that will be / were added, for the preview. */
  sampleTitles: string[];
}

class DryRunRollback extends Error {
  constructor(public readonly summary: ImportSummary) {
    super("dry run");
  }
}

/**
 * Merges a validated import into the user's library inside one transaction.
 * Existing items are never modified or deleted. With dryRun, all writes are
 * performed and then rolled back, so the preview counts are exact.
 */
export async function importUserData(
  db: Db,
  userId: string,
  data: ParsedImport,
  options: { dryRun?: boolean } = {}
): Promise<ImportSummary> {
  const dryRun = options.dryRun === true;

  const run = async (tx: Db): Promise<ImportSummary> => {
    const summary: ImportSummary = {
      dryRun,
      mediaAdded: 0,
      mediaAlreadyPresent: 0,
      sourcesAdded: 0,
      collectionsAdded: 0,
      collectionItemsAdded: 0,
      sessionsAdded: 0,
      sessionsAlreadyPresent: 0,
      preferencesApplied: false,
      skippedRecords: data.skippedRecords,
      problems: [...data.problems],
      sampleTitles: [],
    };

    // --- Library items -----------------------------------------------------
    const existing = await tx.userMedia.findMany({
      where: { userId },
      select: { id: true, mediaType: true, externalId: true, title: true, year: true },
    });
    const byExternal = new Map<string, string>();
    const byTitle = new Map<string, string>();
    /** type + title regardless of year, for records that don't know the year. */
    const byTitleAnyYear = new Map<string, string>();
    for (const m of existing) {
      if (m.externalId) byExternal.set(mediaMatchKey(m), m.id);
      byTitle.set(
        mediaMatchKey({ mediaType: m.mediaType, externalId: null, title: m.title, year: m.year }),
        m.id
      );
      const anyYear = mediaMatchKey({ mediaType: m.mediaType, externalId: null, title: m.title, year: null });
      if (!byTitleAnyYear.has(anyYear)) byTitleAnyYear.set(anyYear, m.id);
    }

    /** file ref -> real UserMedia id in this account */
    const mediaIdByRef = new Map<string, string>();
    /** file source ref -> real MediaSource id */
    const sourceIdByRef = new Map<string, string>();

    for (const item of data.items) {
      const extKey = item.externalId ? mediaMatchKey(item) : null;
      const titleKey = mediaMatchKey({ ...item, externalId: null });
      const noYearKey = mediaMatchKey({ ...item, externalId: null, year: null });
      let mediaId =
        (extKey && byExternal.get(extKey)) ||
        byTitle.get(titleKey) ||
        // A record without a year (e.g. MyAnimeList) matches the title in any year;
        // a record with a year also matches a library title saved without one.
        (item.year === null ? byTitleAnyYear.get(noYearKey) : byTitle.get(noYearKey));

      if (mediaId) {
        summary.mediaAlreadyPresent += 1;
      } else {
        const created = await tx.userMedia.create({
          data: {
            userId,
            mediaType: item.mediaType,
            externalId: item.externalId,
            externalSource: item.externalSource ?? "manual",
            title: item.title,
            posterUrl: item.posterUrl,
            year: item.year,
            genres: serializeStringList(item.genres),
            overview: item.overview,
            status: item.status,
            rating: item.rating,
            review: item.review,
            isFavorite: item.isFavorite,
            totalEpisodes: item.totalEpisodes,
            watchedEpisodes: item.watchedEpisodes ?? 0,
            totalChapters: item.totalChapters,
            readChapters: item.readChapters ?? 0,
            hoursPlayed: item.hoursPlayed ?? 0,
            startDate: item.startDate,
            endDate: item.endDate,
            tags: serializeStringList(item.tags),
            ...(item.createdAt ? { createdAt: item.createdAt } : {}),
          },
          select: { id: true },
        });
        mediaId = created.id;
        summary.mediaAdded += 1;
        if (summary.sampleTitles.length < 8) summary.sampleTitles.push(item.title);
        if (extKey) byExternal.set(extKey, mediaId);
        byTitle.set(titleKey, mediaId);
        if (!byTitleAnyYear.has(noYearKey)) byTitleAnyYear.set(noYearKey, mediaId);
      }
      mediaIdByRef.set(item.ref, mediaId);

      // Links: add any URL this item doesn't already have.
      if (item.validSources.length > 0) {
        const existingSources = await tx.mediaSource.findMany({
          where: { userMediaId: mediaId, userMedia: { userId } },
          select: { id: true, url: true },
        });
        const idByUrl = new Map(existingSources.map((s) => [normalizeSourceUrl(s.url), s.id]));
        for (const source of item.validSources) {
          const url = normalizeSourceUrl(source.url);
          let sourceId = idByUrl.get(url);
          if (!sourceId) {
            const created = await tx.mediaSource.create({
              data: {
                userMediaId: mediaId,
                name: source.name,
                url,
                normalizedDomain: extractNormalizedDomain(url),
                sourceType: source.sourceType,
              },
              select: { id: true },
            });
            sourceId = created.id;
            idByUrl.set(url, sourceId);
            summary.sourcesAdded += 1;
          }
          if (source.ref) sourceIdByRef.set(source.ref, sourceId);
        }
      }
    }

    // --- Collections ---------------------------------------------------------
    if (data.collections.length > 0) {
      const existingCollections = await tx.collection.findMany({
        where: { userId },
        select: { id: true, name: true, items: { select: { userMediaId: true } } },
      });
      const collectionByName = new Map(
        existingCollections.map((c) => [
          normalizeCollectionName(c.name),
          { id: c.id, members: new Set(c.items.map((i) => i.userMediaId)) },
        ])
      );

      for (const collection of data.collections) {
        const key = normalizeCollectionName(collection.name);
        let target = collectionByName.get(key);
        if (!target) {
          const created = await tx.collection.create({
            data: {
              userId,
              name: collection.name,
              description: collection.description,
              coverUrl: collection.coverUrl,
            },
            select: { id: true },
          });
          target = { id: created.id, members: new Set<string>() };
          collectionByName.set(key, target);
          summary.collectionsAdded += 1;
        }

        for (const member of collection.items) {
          // Only media resolved from this same file (therefore owned by this user).
          const mediaId = mediaIdByRef.get(member.mediaRef);
          if (!mediaId || target.members.has(mediaId)) continue;
          await tx.collectionItem.create({
            data: { collectionId: target.id, userMediaId: mediaId, order: member.order },
          });
          target.members.add(mediaId);
          summary.collectionItemsAdded += 1;
        }
      }
    }

    // --- Sessions --------------------------------------------------------------
    if (data.sessions.length > 0) {
      const targetMediaIds = [...new Set(mediaIdByRef.values())];
      const existingSessions = await tx.activitySession.findMany({
        where: { userId, userMediaId: { in: targetMediaIds } },
        select: { userMediaId: true, startedAt: true, activeSeconds: true },
      });
      const fingerprints = new Set(
        existingSessions.map((s) => sessionFingerprint(s.userMediaId, s.startedAt, s.activeSeconds))
      );

      for (const session of data.sessions) {
        const mediaId = mediaIdByRef.get(session.mediaRef);
        if (!mediaId) continue;
        const fp = sessionFingerprint(mediaId, session.startedAt, session.activeSeconds);
        if (fingerprints.has(fp)) {
          summary.sessionsAlreadyPresent += 1;
          continue;
        }
        await tx.activitySession.create({
          data: {
            userId,
            userMediaId: mediaId,
            sourceId: session.sourceRef ? sourceIdByRef.get(session.sourceRef) ?? null : null,
            startedAt: session.startedAt,
            endedAt: session.endedAt,
            lastHeartbeatAt: session.endedAt,
            activeSeconds: session.activeSeconds,
            sourceType: session.sourceType,
            isManual: session.isManual,
            status: session.status,
            closeReason: session.closeReason,
            notes: session.notes,
            progressStart: session.progressStart,
            progressEnd: session.progressEnd,
          },
        });
        fingerprints.add(fp);
        summary.sessionsAdded += 1;
      }
    }

    // --- Preferences: only fill in if this account has never set any -------------
    const prefs = TrackingPreferencesSchema.safeParse(data.trackingPreferences);
    if (prefs.success && data.trackingPreferences) {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { trackingPreferences: true },
      });
      if (user && !user.trackingPreferences) {
        await tx.user.update({
          where: { id: userId },
          data: { trackingPreferences: JSON.stringify(prefs.data) },
        });
        summary.preferencesApplied = true;
      }
    }

    if (dryRun) throw new DryRunRollback(summary);
    return summary;
  };

  try {
    return await db.$transaction((tx) => run(tx as unknown as Db), {
      timeout: 120000,
      maxWait: 10000,
    });
  } catch (err) {
    if (err instanceof DryRunRollback) return err.summary;
    throw err;
  }
}
