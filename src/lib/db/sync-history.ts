/**
 * Tenant-isolated SyncProtocol v2 DB bridge for Title-Unit-Event entities
 * (`MediaProviderRef`, `MediaUnit`, `MediaEvent`).
 *
 * Never syncs raw SQLite files. Always checks ownership of parent `userMediaId`,
 * resolves aliases, applies deterministic LWW + tombstone rules, and recomputes
 * cached counters on touched titles.
 */

import { prisma } from "@/lib/prisma";
import { recomputeTitleCounters } from "@/lib/db/media-history";
import {
  incomingEventWins,
  incomingProviderRefWins,
  incomingUnitWins,
  MAX_HISTORY_EVENTS_SYNC,
  MAX_HISTORY_REFS_SYNC,
  MAX_HISTORY_UNITS_SYNC,
  type SyncHistoryBundle,
} from "@/lib/domain/sync-v2";

export async function exportHistoryBundle(userId: string): Promise<SyncHistoryBundle> {
  const [refs, units, events] = await Promise.all([
    prisma.mediaProviderRef.findMany({
      where: { userId },
      orderBy: [{ updatedAt: "desc" }],
      take: MAX_HISTORY_REFS_SYNC,
    }),
    prisma.mediaUnit.findMany({
      where: { userId },
      orderBy: [{ updatedAt: "desc" }],
      take: MAX_HISTORY_UNITS_SYNC,
    }),
    prisma.mediaEvent.findMany({
      where: { userId },
      orderBy: [{ occurredAt: "desc" }],
      take: MAX_HISTORY_EVENTS_SYNC,
    }),
  ]);

  return {
    version: 2,
    providerRefs: refs.map((r) => ({
      id: r.id,
      userMediaId: r.userMediaId,
      provider: r.provider,
      externalId: r.externalId,
      url: r.url,
      isPrimary: r.isPrimary,
      createdAtMs: r.createdAt.getTime(),
      updatedAtMs: r.updatedAt.getTime(),
    })),
    units: units.map((u) => ({
      id: u.id,
      userMediaId: u.userMediaId,
      unitKey: u.unitKey,
      kind: u.kind as SyncHistoryBundle["units"][number]["kind"],
      number: u.number,
      parentUnitId: u.parentUnitId,
      name: u.name,
      releaseDateMs: u.releaseDate ? u.releaseDate.getTime() : null,
      durationMinutes: u.durationMinutes,
      createdAtMs: u.createdAt.getTime(),
      updatedAtMs: u.updatedAt.getTime(),
      deletedAtMs: u.deletedAt ? u.deletedAt.getTime() : null,
    })),
    events: events.map((e) => ({
      id: e.id,
      userMediaId: e.userMediaId,
      unitId: e.unitId,
      type: e.type as SyncHistoryBundle["events"][number]["type"],
      cycle: e.cycle,
      rating: e.rating,
      progressValue: e.progressValue,
      note: e.note,
      occurredAtMs: e.occurredAt.getTime(),
      originDeviceId: e.originDeviceId,
      createdAtMs: e.createdAt.getTime(),
      deletedAtMs: e.deletedAt ? e.deletedAt.getTime() : null,
    })),
  };
}

export interface HistoryApplySummary {
  refsApplied: number;
  unitsApplied: number;
  eventsApplied: number;
  skipped: number;
}

export async function applyHistoryBundle(
  userId: string,
  originDeviceId: string,
  bundle: SyncHistoryBundle
): Promise<HistoryApplySummary> {
  const ownedRows = await prisma.userMedia.findMany({
    where: { userId },
    select: { id: true },
  });
  const ownedIds = new Set(ownedRows.map((r) => r.id));

  const aliases = await prisma.syncIdAlias.findMany({
    where: { userId, entity: "UserMedia" },
    select: { aliasId: true, canonicalId: true },
  });
  const mediaAlias = new Map(aliases.map((a) => [a.aliasId, a.canonicalId]));
  const resolveMediaId = (rawId: string): string | null => {
    const resolved = mediaAlias.get(rawId) ?? rawId;
    return ownedIds.has(resolved) ? resolved : null;
  };

  let refsApplied = 0;
  let unitsApplied = 0;
  let eventsApplied = 0;
  let skipped = 0;
  const touchedMediaIds = new Set<string>();

  // 1. Provider references
  for (const ref of bundle.providerRefs) {
    const mediaId = resolveMediaId(ref.userMediaId);
    if (!mediaId) {
      skipped++;
      continue;
    }
    const existing = await prisma.mediaProviderRef.findUnique({
      where: {
        userId_provider_externalId: {
          userId,
          provider: ref.provider,
          externalId: ref.externalId,
        },
      },
    });
    if (
      !incomingProviderRefWins(
        existing ? { updatedAtMs: existing.updatedAt.getTime() } : null,
        { updatedAtMs: ref.updatedAtMs }
      )
    ) {
      skipped++;
      continue;
    }
    await prisma.mediaProviderRef.upsert({
      where: {
        userId_provider_externalId: {
          userId,
          provider: ref.provider,
          externalId: ref.externalId,
        },
      },
      create: {
        id: ref.id,
        userId,
        userMediaId: mediaId,
        provider: ref.provider,
        externalId: ref.externalId,
        url: ref.url ?? null,
        isPrimary: ref.isPrimary,
        createdAt: new Date(ref.createdAtMs),
        updatedAt: new Date(ref.updatedAtMs),
      },
      update: {
        userMediaId: mediaId,
        url: ref.url ?? existing?.url ?? null,
        isPrimary: ref.isPrimary || Boolean(existing?.isPrimary),
        updatedAt: new Date(ref.updatedAtMs),
      },
    });
    refsApplied++;
  }

  // 2. Units (two-pass so child parentUnitId resolves even if ordered child-before-parent)
  const unitIdMap = new Map<string, string>();
  const existingUnits = await prisma.mediaUnit.findMany({
    where: { userId },
    select: { id: true, userMediaId: true, unitKey: true, updatedAt: true, deletedAt: true },
  });
  const unitByKey = new Map(existingUnits.map((u) => [`${u.userMediaId}|${u.unitKey}`, u]));
  const unitById = new Map(existingUnits.map((u) => [u.id, u]));

  const pendingParentLinks: { id: string; parentRawId: string }[] = [];

  for (const unit of bundle.units) {
    const mediaId = resolveMediaId(unit.userMediaId);
    if (!mediaId) {
      skipped++;
      continue;
    }
    const existing = unitByKey.get(`${mediaId}|${unit.unitKey}`) ?? unitById.get(unit.id) ?? null;
    if (
      existing &&
      !incomingUnitWins(
        {
          updatedAtMs: existing.updatedAt.getTime(),
          deletedAtMs: existing.deletedAt ? existing.deletedAt.getTime() : null,
        },
        { updatedAtMs: unit.updatedAtMs, deletedAtMs: unit.deletedAtMs ?? null }
      )
    ) {
      unitIdMap.set(unit.id, existing.id);
      skipped++;
      continue;
    }

    const targetId = existing ? existing.id : unit.id;
    unitIdMap.set(unit.id, targetId);

    const saved = await prisma.mediaUnit.upsert({
      where: { userMediaId_unitKey: { userMediaId: mediaId, unitKey: unit.unitKey } },
      create: {
        id: targetId,
        userId,
        userMediaId: mediaId,
        unitKey: unit.unitKey,
        kind: unit.kind,
        number: unit.number,
        parentUnitId: null,
        name: unit.name ?? null,
        releaseDate: unit.releaseDateMs != null ? new Date(unit.releaseDateMs) : null,
        durationMinutes: unit.durationMinutes ?? null,
        createdAt: new Date(unit.createdAtMs),
        updatedAt: new Date(unit.updatedAtMs),
        deletedAt: unit.deletedAtMs != null ? new Date(unit.deletedAtMs) : null,
      },
      update: {
        kind: unit.kind,
        number: unit.number,
        name: unit.name ?? null,
        releaseDate: unit.releaseDateMs != null ? new Date(unit.releaseDateMs) : null,
        durationMinutes: unit.durationMinutes ?? null,
        updatedAt: new Date(unit.updatedAtMs),
        deletedAt: unit.deletedAtMs != null ? new Date(unit.deletedAtMs) : null,
      },
    });
    unitIdMap.set(unit.id, saved.id);
    if (unit.parentUnitId) {
      pendingParentLinks.push({ id: saved.id, parentRawId: unit.parentUnitId });
    }
    touchedMediaIds.add(mediaId);
    unitsApplied++;
  }

  for (const link of pendingParentLinks) {
    const mappedParent = unitIdMap.get(link.parentRawId) ?? (unitById.has(link.parentRawId) ? link.parentRawId : null);
    if (mappedParent && mappedParent !== link.id) {
      await prisma.mediaUnit.updateMany({
        where: { id: link.id, userId },
        data: { parentUnitId: mappedParent },
      });
    }
  }

  // 3. Events (immutable except tombstone deletion)
  for (const ev of bundle.events) {
    const mediaId = resolveMediaId(ev.userMediaId);
    if (!mediaId) {
      skipped++;
      continue;
    }
    const existing = await prisma.mediaEvent.findFirst({
      where: { id: ev.id, userId },
      select: { id: true, deletedAt: true, originDeviceId: true },
    });
    const resolvedOrigin = ev.originDeviceId || originDeviceId;
    if (
      !incomingEventWins(
        {
          exists: Boolean(existing),
          deletedAtMs: existing?.deletedAt ? existing.deletedAt.getTime() : null,
          originDeviceId: existing?.originDeviceId ?? "",
        },
        { deletedAtMs: ev.deletedAtMs ?? null, originDeviceId: resolvedOrigin }
      )
    ) {
      skipped++;
      continue;
    }

    const mappedUnitId = ev.unitId
      ? unitIdMap.get(ev.unitId) ?? (unitById.has(ev.unitId) ? ev.unitId : null)
      : null;

    if (existing) {
      await prisma.mediaEvent.update({
        where: { id: existing.id },
        data: {
          deletedAt: ev.deletedAtMs != null ? new Date(ev.deletedAtMs) : null,
          originDeviceId: resolvedOrigin,
        },
      });
    } else {
      await prisma.mediaEvent.create({
        data: {
          id: ev.id,
          userId,
          userMediaId: mediaId,
          unitId: mappedUnitId,
          type: ev.type,
          cycle: ev.cycle,
          rating: ev.rating ?? null,
          progressValue: ev.progressValue ?? null,
          note: ev.note ?? null,
          occurredAt: new Date(ev.occurredAtMs),
          originDeviceId: resolvedOrigin,
          createdAt: new Date(ev.createdAtMs),
          deletedAt: ev.deletedAtMs != null ? new Date(ev.deletedAtMs) : null,
        },
      });
    }
    touchedMediaIds.add(mediaId);
    eventsApplied++;
  }

  for (const mediaId of touchedMediaIds) {
    await recomputeTitleCounters(userId, mediaId);
  }

  return { refsApplied, unitsApplied, eventsApplied, skipped };
}
