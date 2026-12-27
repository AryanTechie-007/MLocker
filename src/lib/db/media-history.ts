/**
 * Tenant-isolated DB repository for MLocker v4.0 Title-Unit-Event history.
 *
 * Uses pure-domain replay & counter projection logic from src/lib/domain/media-history.ts
 * while keeping cached progress counters on UserMedia synchronized inside atomic transactions.
 */

import { prisma } from "@/lib/prisma";
import {
  deriveProgressCounters,
  deriveTitleHistorySummary,
  makeDefaultUnitKey,
  type MediaEventSpec,
  type MediaEventType,
  type MediaUnitKind,
  type MediaUnitSpec,
  type TitleHistorySummary,
} from "@/lib/domain/media-history";

function toUnitSpec(row: {
  id: string;
  userMediaId: string;
  kind: string;
  number: number;
  parentUnitId: string | null;
  name: string | null;
  releaseDate: Date | null;
  durationMinutes: number | null;
}): MediaUnitSpec {
  return {
    id: row.id,
    titleId: row.userMediaId,
    kind: row.kind as MediaUnitKind,
    number: row.number,
    parentUnitId: row.parentUnitId,
    name: row.name,
    releaseDateMs: row.releaseDate ? row.releaseDate.getTime() : null,
    durationMinutes: row.durationMinutes,
  };
}

function toEventSpec(row: {
  id: string;
  userMediaId: string;
  unitId: string | null;
  type: string;
  cycle: number;
  rating: number | null;
  progressValue: number | null;
  note: string | null;
  occurredAt: Date;
  originDeviceId: string;
  deletedAt: Date | null;
}): MediaEventSpec {
  return {
    id: row.id,
    titleId: row.userMediaId,
    unitId: row.unitId,
    type: row.type as MediaEventType,
    cycle: row.cycle,
    rating: row.rating,
    progressValue: row.progressValue,
    note: row.note,
    occurredAtMs: row.occurredAt.getTime(),
    originDeviceId: row.originDeviceId,
    deletedAtMs: row.deletedAt ? row.deletedAt.getTime() : null,
  };
}

export async function recomputeTitleCounters(
  userId: string,
  userMediaId: string,
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0] | typeof prisma = prisma
): Promise<TitleHistorySummary | null> {
  const media = await tx.userMedia.findFirst({
    where: { id: userMediaId, userId },
    select: {
      id: true,
      mediaType: true,
      watchedEpisodes: true,
      totalEpisodes: true,
      readChapters: true,
      totalChapters: true,
      repeatCount: true,
    },
  });
  if (!media) return null;

  const [units, events] = await Promise.all([
    tx.mediaUnit.findMany({
      where: { userId, userMediaId, deletedAt: null },
      orderBy: [{ kind: "asc" }, { number: "asc" }],
    }),
    tx.mediaEvent.findMany({
      where: { userId, userMediaId },
      orderBy: [{ occurredAt: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const unitSpecs = units.map(toUnitSpec);
  const eventSpecs = events.map(toEventSpec);
  const summary = deriveTitleHistorySummary(unitSpecs, eventSpecs);
  const projected = deriveProgressCounters(media.mediaType, unitSpecs, eventSpecs);

  const hasTrackableUnits = summary.trackableUnitCount > 0;
  const maxCycleRestarts = eventSpecs
    .filter((e) => e.deletedAtMs === null && e.type === "restarted")
    .reduce((max, e) => Math.max(max, Math.max(0, e.cycle - 1)), 0);
  const effectiveRepeatCount = Math.max(summary.repeatCount, maxCycleRestarts);

  await tx.userMedia.update({
    where: { id: media.id },
    data: {
      // Only overwrite episode/chapter counters once real units exist so counter-only titles are never wiped.
      ...(hasTrackableUnits && projected.watchedEpisodes !== null
        ? {
            watchedEpisodes: projected.watchedEpisodes,
            totalEpisodes:
              media.totalEpisodes !== null
                ? Math.max(media.totalEpisodes, projected.totalEpisodes ?? 0)
                : projected.totalEpisodes,
          }
        : {}),
      ...(hasTrackableUnits && projected.readChapters !== null
        ? {
            readChapters: projected.readChapters,
            totalChapters:
              media.totalChapters !== null
                ? Math.max(media.totalChapters, projected.totalChapters ?? 0)
                : projected.totalChapters,
          }
        : {}),
      repeatCount: effectiveRepeatCount,
      ...(summary.lastActivityAtMs !== null
        ? { lastActivityAt: new Date(summary.lastActivityAtMs) }
        : {}),
    },
  });

  return {
    ...summary,
    repeatCount: effectiveRepeatCount,
  };
}

/**
 * Idempotently backfills legacy external provider IDs, ProgressLog entries, and
 * RatingHistory entries for one title into MediaProviderRef / MediaEvent.
 */
export async function migrateLegacyHistoryForTitle(
  userId: string,
  userMediaId: string
): Promise<{ providersCreated: number; eventsCreated: number }> {
  const media = await prisma.userMedia.findFirst({
    where: { id: userMediaId, userId },
    select: {
      id: true,
      externalSource: true,
      externalId: true,
    },
  });
  if (!media) return { providersCreated: 0, eventsCreated: 0 };

  let providersCreated = 0;
  let eventsCreated = 0;

  // 1. Primary provider ref from legacy UserMedia.externalSource/externalId
  if (media.externalSource && media.externalId && media.externalSource !== "manual") {
    const provider = media.externalSource.trim().toLowerCase();
    const externalId = media.externalId.trim();
    if (provider && externalId) {
      const existing = await prisma.mediaProviderRef.findUnique({
        where: { userId_provider_externalId: { userId, provider, externalId } },
      });
      if (!existing) {
        await prisma.mediaProviderRef.create({
          data: {
            userId,
            userMediaId: media.id,
            provider,
            externalId,
            isPrimary: true,
          },
        });
        providersCreated += 1;
      }
    }
  }

  // 2. Migrate ProgressLog -> MediaEvent with stable deterministic IDs
  const progressLogs = await prisma.progressLog.findMany({
    where: { userId, userMediaId: media.id },
    orderBy: { recordedAt: "asc" },
  });
  for (const log of progressLogs) {
    const stableId = `legacy-pl-${log.id}`;
    const exists = await prisma.mediaEvent.findUnique({ where: { id: stableId } });
    if (exists) continue;
    const numVal = log.newValue !== null ? Number(log.newValue) : null;
    await prisma.mediaEvent.create({
      data: {
        id: stableId,
        userId,
        userMediaId: media.id,
        unitId: null,
        type: log.field === "status" && log.newValue === "completed" ? "completed" : "progressed",
        cycle: 1,
        progressValue: numVal !== null && Number.isFinite(numVal) ? numVal : null,
        note: log.note ?? `${log.field}: ${log.previousValue ?? "0"} → ${log.newValue ?? ""}`,
        occurredAt: log.recordedAt,
        originDeviceId: "legacy-migration",
      },
    });
    eventsCreated += 1;
  }

  // 3. Migrate RatingHistory -> MediaEvent with stable deterministic IDs
  const ratings = await prisma.ratingHistory.findMany({
    where: { userId, userMediaId: media.id },
    orderBy: { recordedAt: "asc" },
  });
  for (const rh of ratings) {
    const stableId = `legacy-rh-${rh.id}`;
    const exists = await prisma.mediaEvent.findUnique({ where: { id: stableId } });
    if (exists) continue;
    await prisma.mediaEvent.create({
      data: {
        id: stableId,
        userId,
        userMediaId: media.id,
        unitId: null,
        type: "rated",
        cycle: 1,
        rating: rh.rating,
        note: rh.note ?? null,
        occurredAt: rh.recordedAt,
        originDeviceId: "legacy-migration",
      },
    });
    eventsCreated += 1;
  }

  if (eventsCreated > 0) {
    await recomputeTitleCounters(userId, media.id);
  }

  return { providersCreated, eventsCreated };
}

export async function migrateLegacyHistoryForUser(
  userId: string
): Promise<{ titlesScanned: number; providersCreated: number; eventsCreated: number }> {
  const titles = await prisma.userMedia.findMany({
    where: { userId },
    select: { id: true },
  });
  let providersCreated = 0;
  let eventsCreated = 0;
  for (const t of titles) {
    const res = await migrateLegacyHistoryForTitle(userId, t.id);
    providersCreated += res.providersCreated;
    eventsCreated += res.eventsCreated;
  }
  return { titlesScanned: titles.length, providersCreated, eventsCreated };
}

export async function listTitleHistory(userId: string, userMediaId: string) {
  const media = await prisma.userMedia.findFirst({
    where: { id: userMediaId, userId },
    select: { id: true, mediaType: true, repeatCount: true },
  });
  if (!media) return null;

  await migrateLegacyHistoryForTitle(userId, userMediaId);

  const [providerRefs, units, events] = await Promise.all([
    prisma.mediaProviderRef.findMany({
      where: { userId, userMediaId },
      orderBy: [{ isPrimary: "desc" }, { provider: "asc" }],
    }),
    prisma.mediaUnit.findMany({
      where: { userId, userMediaId, deletedAt: null },
      orderBy: [{ kind: "asc" }, { number: "asc" }],
    }),
    prisma.mediaEvent.findMany({
      where: { userId, userMediaId, deletedAt: null },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
    }),
  ]);

  const unitSpecs = units.map(toUnitSpec);
  const eventSpecs = events.map(toEventSpec);
  const baseSummary = deriveTitleHistorySummary(unitSpecs, eventSpecs);
  const maxCycleRestarts = eventSpecs
    .filter((e) => e.type === "restarted")
    .reduce((max, e) => Math.max(max, Math.max(0, e.cycle - 1)), 0);
  const summary: TitleHistorySummary = {
    ...baseSummary,
    repeatCount: Math.max(baseSummary.repeatCount, maxCycleRestarts, media.repeatCount),
  };

  return { providerRefs, units, events, summary };
}

export async function generateBatchUnits(
  userId: string,
  userMediaId: string,
  input: {
    kind: MediaUnitKind;
    count: number;
    startNumber?: number;
    parentSeasonNumber?: number | null;
    namePrefix?: string | null;
    labels?: string[] | null;
  }
) {
  const media = await prisma.userMedia.findFirst({
    where: { id: userMediaId, userId },
    select: { id: true, mediaType: true },
  });
  if (!media) return null;

  const start = input.startNumber ?? 1;
  const parentSeasonNum = input.parentSeasonNumber ?? null;

  await prisma.$transaction(async (tx) => {
    let parentUnitId: string | null = null;
    if (parentSeasonNum !== null && (input.kind === "episode" || input.kind === "chapter")) {
      const parentKind: MediaUnitKind = input.kind === "episode" ? "season" : "volume";
      const parentKey = makeDefaultUnitKey(media.mediaType, parentKind, parentSeasonNum);
      const parent = await tx.mediaUnit.upsert({
        where: { userMediaId_unitKey: { userMediaId, unitKey: parentKey } },
        create: {
          userId,
          userMediaId,
          unitKey: parentKey,
          kind: parentKind,
          number: parentSeasonNum,
          name: parentKind === "season" ? `Season ${parentSeasonNum}` : `Volume ${parentSeasonNum}`,
        },
        update: { deletedAt: null },
      });
      parentUnitId = parent.id;
    }

    for (let i = 0; i < input.count; i++) {
      const num = start + i;
      const unitKey = makeDefaultUnitKey(media.mediaType, input.kind, num, parentSeasonNum);
      const customLabel = input.labels?.[i]?.trim();
      const defaultName =
        customLabel ||
        (input.namePrefix
          ? `${input.namePrefix} ${num}`
          : input.kind === "episode"
            ? `Episode ${num}`
            : input.kind === "chapter"
              ? `Chapter ${num}`
              : input.kind === "volume"
                ? `Volume ${num}`
                : input.kind === "season"
                  ? `Season ${num}`
                  : input.kind === "milestone"
                    ? `Milestone ${num}`
                    : input.kind === "part"
                      ? `Part ${num}`
                      : `Feature`);

      await tx.mediaUnit.upsert({
        where: { userMediaId_unitKey: { userMediaId, unitKey } },
        create: {
          userId,
          userMediaId,
          unitKey,
          kind: input.kind,
          number: num,
          parentUnitId,
          name: defaultName,
        },
        update: {
          deletedAt: null,
          ...(customLabel ? { name: customLabel } : {}),
        },
      });
    }

    await recomputeTitleCounters(userId, userMediaId, tx);
  });

  return listTitleHistory(userId, userMediaId);
}

export async function recordMediaEvent(
  userId: string,
  userMediaId: string,
  input: {
    unitId?: string | null;
    type: MediaEventType;
    cycle?: number;
    rating?: number | null;
    progressValue?: number | null;
    note?: string | null;
    occurredAt?: Date;
    originDeviceId?: string;
  }
) {
  const media = await prisma.userMedia.findFirst({
    where: { id: userMediaId, userId },
    select: { id: true },
  });
  if (!media) return { error: "not_found" as const };

  if (input.unitId) {
    const unit = await prisma.mediaUnit.findFirst({
      where: { id: input.unitId, userId, userMediaId, deletedAt: null },
      select: { id: true },
    });
    if (!unit) return { error: "unit_not_found" as const };
  }

  const created = await prisma.$transaction(async (tx) => {
    const ev = await tx.mediaEvent.create({
      data: {
        userId,
        userMediaId,
        unitId: input.unitId ?? null,
        type: input.type,
        cycle: input.cycle ?? 1,
        rating: input.rating ?? null,
        progressValue: input.progressValue ?? null,
        note: input.note?.trim() || null,
        occurredAt: input.occurredAt ?? new Date(),
        originDeviceId: input.originDeviceId ?? "local",
      },
    });
    const summary = await recomputeTitleCounters(userId, userMediaId, tx);
    return { event: ev, summary };
  });

  return { ok: true as const, ...created };
}

export async function tombstoneMediaEvent(
  userId: string,
  userMediaId: string,
  eventId: string
) {
  const existing = await prisma.mediaEvent.findFirst({
    where: { id: eventId, userId, userMediaId, deletedAt: null },
    select: { id: true },
  });
  if (!existing) return null;

  await prisma.$transaction(async (tx) => {
    await tx.mediaEvent.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });
    await recomputeTitleCounters(userId, userMediaId, tx);
  });
  return listTitleHistory(userId, userMediaId);
}

export async function startNewRepeatCycle(
  userId: string,
  userMediaId: string,
  note?: string | null
) {
  const history = await listTitleHistory(userId, userMediaId);
  if (!history) return null;

  const nextCycle = Math.max(history.summary.latestCycle, history.summary.repeatCount + 1) + 1;
  const created = await recordMediaEvent(userId, userMediaId, {
    type: "restarted",
    cycle: nextCycle,
    note: note?.trim() || `Started cycle ${nextCycle}`,
    occurredAt: new Date(),
  });
  if (!("ok" in created)) return null;
  return {
    cycle: nextCycle,
    event: created.event,
    history: await listTitleHistory(userId, userMediaId),
  };
}
