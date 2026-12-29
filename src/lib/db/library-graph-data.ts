/**
 * Tenant-isolated server loader for MLocker's Personal Knowledge Graph.
 *
 * Reads across ALL local SQLite MLocker tables for a single authenticated
 * `userId` (never leaks cross-user rows or internal DB errors).
 */

import { prisma } from "@/lib/prisma";
import { loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import {
  buildLibraryGraph,
  type LibraryGraph,
  type LibraryGraphInput,
} from "@/lib/domain/library-graph";
import type { GroundedLibrarianItem } from "@/lib/domain/assistant-grounding";
import type { FilterableMediaItem } from "@/lib/domain/smart-collections";

export interface LoadedLibraryGraph {
  items: FilterableMediaItem[];
  groundedItems: GroundedLibrarianItem[];
  graphInput: LibraryGraphInput;
  graph: LibraryGraph;
}

export async function loadUserLibraryGraph(userId: string): Promise<LoadedLibraryGraph> {
  const items = await loadUserMediaForDomain(userId);

  const [
    mediaMetaRows,
    unitCounts,
    eventCounts,
    latestEvents,
    latestSessions,
    recentNotes,
    collections,
    smartCollections,
    franchises,
    journalEntries,
    ratingHistory,
    progressLogs,
    plannedEntries,
    providerRefs,
    achievements,
  ] = await Promise.all([
    prisma.userMedia.findMany({
      where: { userId },
      select: { id: true, repeatCount: true, lastActivityAt: true, endDate: true },
    }),
    prisma.mediaUnit.groupBy({
      by: ["userMediaId"],
      where: { userId, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.mediaEvent.groupBy({
      by: ["userMediaId"],
      where: { userId, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.mediaEvent.groupBy({
      by: ["userMediaId"],
      where: { userId, deletedAt: null },
      _max: { occurredAt: true },
    }),
    prisma.activitySession.groupBy({
      by: ["userMediaId"],
      where: { userId },
      _sum: { activeSeconds: true },
      _max: { endedAt: true, lastHeartbeatAt: true, startedAt: true },
    }),
    prisma.mediaEvent.findMany({
      where: { userId, deletedAt: null, note: { not: null } },
      orderBy: { occurredAt: "desc" },
      select: { userMediaId: true, note: true },
      take: 150,
    }),
    prisma.collection.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        description: true,
        items: { select: { userMediaId: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
    prisma.smartCollection.findMany({
      where: { userId },
      select: { id: true, name: true, description: true },
      orderBy: { updatedAt: "desc" },
      take: 60,
    }),
    prisma.franchise.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        description: true,
        entries: {
          select: {
            userMediaId: true,
            title: true,
            mediaType: true,
            relationType: true,
            chronologicalOrder: true,
            releaseOrder: true,
          },
          orderBy: [{ chronologicalOrder: "asc" }, { releaseOrder: "asc" }],
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 60,
    }),
    prisma.journalEntry.findMany({
      where: { userId },
      select: {
        id: true,
        userMediaId: true,
        entryType: true,
        unitLabel: true,
        title: true,
        body: true,
        isSpoiler: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 160,
    }),
    prisma.ratingHistory.findMany({
      where: { userId },
      select: {
        userMediaId: true,
        rating: true,
        isRewatch: true,
        note: true,
        recordedAt: true,
      },
      orderBy: { recordedAt: "desc" },
      take: 120,
    }),
    prisma.progressLog.findMany({
      where: { userId },
      select: {
        userMediaId: true,
        field: true,
        previousValue: true,
        newValue: true,
        recordedAt: true,
      },
      orderBy: { recordedAt: "desc" },
      take: 120,
    }),
    prisma.plannedEntry.findMany({
      where: { userId },
      select: {
        id: true,
        userMediaId: true,
        title: true,
        mediaType: true,
        scheduledAt: true,
        label: true,
        kind: true,
        completed: true,
      },
      orderBy: { scheduledAt: "asc" },
      take: 100,
    }),
    prisma.mediaProviderRef.findMany({
      where: { userId },
      select: { userMediaId: true, provider: true },
      take: 500,
    }),
    prisma.customAchievement.findMany({
      where: { userId },
      select: { title: true, unlockedAt: true },
      take: 60,
    }),
  ]);

  const repeatMap = new Map(mediaMetaRows.map((r) => [r.id, r.repeatCount]));
  const endDateMap = new Map(
    mediaMetaRows.map((r) => [r.id, r.endDate ? new Date(r.endDate).toISOString() : null])
  );
  const lastActivityMap = new Map<string, number>();
  const bumpActivity = (id: string, dt: Date | string | null | undefined) => {
    if (!dt) return;
    const ms = new Date(dt).getTime();
    if (!Number.isFinite(ms)) return;
    if (ms > (lastActivityMap.get(id) ?? 0)) lastActivityMap.set(id, ms);
  };
  for (const r of mediaMetaRows) bumpActivity(r.id, r.lastActivityAt);
  for (const r of latestEvents) bumpActivity(r.userMediaId, r._max.occurredAt);

  const sessionSecondsByMedia: Record<string, number> = {};
  for (const r of latestSessions) {
    sessionSecondsByMedia[r.userMediaId] = r._sum.activeSeconds ?? 0;
    bumpActivity(r.userMediaId, r._max.endedAt);
    bumpActivity(r.userMediaId, r._max.lastHeartbeatAt);
    bumpActivity(r.userMediaId, r._max.startedAt);
  }

  const unitMap = new Map(unitCounts.map((r) => [r.userMediaId, r._count._all]));
  const eventMap = new Map(eventCounts.map((r) => [r.userMediaId, r._count._all]));
  const noteMap = new Map<string, string>();
  for (const n of recentNotes) {
    if (!noteMap.has(n.userMediaId) && n.note?.trim()) {
      noteMap.set(n.userMediaId, n.note.trim());
    }
  }

  const providersByMedia: Record<string, string[]> = {};
  for (const ref of providerRefs) {
    if (!providersByMedia[ref.userMediaId]) providersByMedia[ref.userMediaId] = [];
    if (!providersByMedia[ref.userMediaId].includes(ref.provider)) {
      providersByMedia[ref.userMediaId].push(ref.provider);
    }
  }

  const ownedMediaIds = new Set(items.map((i) => i.id));

  const groundedItems: GroundedLibrarianItem[] = items.map((i) => {
    const actMs = lastActivityMap.get(i.id);
    return {
      id: i.id,
      title: i.title,
      mediaType: i.mediaType,
      status: i.status,
      rating: i.rating,
      isFavorite: i.isFavorite,
      genres: i.genres,
      tags: i.tags,
      watchedEpisodes: i.watchedEpisodes ?? 0,
      totalEpisodes: i.totalEpisodes,
      readChapters: i.readChapters ?? 0,
      totalChapters: i.totalChapters,
      hoursPlayed: i.hoursPlayed ?? 0,
      repeatCount: repeatMap.get(i.id) ?? 0,
      unitCount: unitMap.get(i.id) ?? 0,
      eventCount: eventMap.get(i.id) ?? 0,
      lastNote: noteMap.get(i.id) ?? null,
      posterUrl: i.posterUrl ?? null,
      lastActivityAt: actMs ? new Date(actMs).toISOString() : null,
      endDate: endDateMap.get(i.id) ?? null,
      updatedAt: new Date(i.updatedAt).toISOString(),
    };
  });

  const graphInput: LibraryGraphInput = {
    items: groundedItems,
    collections: collections.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      itemIds: c.items
        .map((it) => it.userMediaId)
        .filter((id) => ownedMediaIds.has(id)),
    })),
    smartCollections: smartCollections.map((sc) => ({
      id: sc.id,
      name: sc.name,
      description: sc.description,
    })),
    franchises: franchises.map((fr) => ({
      id: fr.id,
      name: fr.name,
      description: fr.description,
      entries: fr.entries.map((e) => ({
        userMediaId: e.userMediaId && ownedMediaIds.has(e.userMediaId) ? e.userMediaId : null,
        title: e.title,
        mediaType: e.mediaType,
        relationType: e.relationType,
        chronologicalOrder: e.chronologicalOrder,
        releaseOrder: e.releaseOrder,
      })),
    })),
    journalEntries: journalEntries
      .filter((j) => ownedMediaIds.has(j.userMediaId))
      .map((j) => ({
        id: j.id,
        userMediaId: j.userMediaId,
        entryType: j.entryType,
        unitLabel: j.unitLabel,
        title: j.title,
        body: j.body,
        isSpoiler: j.isSpoiler,
        createdAt: new Date(j.createdAt).toISOString(),
      })),
    ratingHistory: ratingHistory.map((r) => ({
      userMediaId: r.userMediaId,
      rating: r.rating,
      isRewatch: r.isRewatch,
      note: r.note,
      recordedAt: new Date(r.recordedAt).toISOString(),
    })),
    progressLogs: progressLogs.map((p) => ({
      userMediaId: p.userMediaId,
      field: p.field,
      previousValue: p.previousValue,
      newValue: p.newValue,
      recordedAt: new Date(p.recordedAt).toISOString(),
    })),
    plannedEntries: plannedEntries.map((p) => ({
      id: p.id,
      userMediaId: p.userMediaId && ownedMediaIds.has(p.userMediaId) ? p.userMediaId : null,
      title: p.title,
      mediaType: p.mediaType,
      scheduledAt: new Date(p.scheduledAt).toISOString(),
      label: p.label,
      kind: p.kind,
      completed: p.completed,
    })),
    sessionSecondsByMedia,
    providersByMedia,
    achievements: {
      total: achievements.length,
      unlocked: achievements.filter((a) => Boolean(a.unlockedAt)).length,
      titles: achievements.slice(0, 10).map((a) => a.title),
    },
  };

  const graph = buildLibraryGraph(graphInput);
  return { items, groundedItems, graphInput, graph };
}
