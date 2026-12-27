/**
 * Pure Domain: MLocker v4.0 Title-Unit-Event Media History Model.
 *
 * Zero Next.js, Electron, or Prisma imports. Shared contract mirrored 1:1 in
 * Kotlin at android/app/src/main/java/com/medialocker/app/core/domain/MediaHistoryModel.kt
 * and verified against shared/fixtures/media-history-v4.json.
 *
 * Naming note: Prisma already uses `ActivityEvent` for raw session-heartbeat
 * pulse auditing. v4.0 title/unit consumption history uses `MediaUnit` and
 * `MediaEvent`, keeping cached progress counters on `UserMedia` as projections.
 */

import { z } from "zod";

export const MEDIA_UNIT_KINDS = [
  "season",
  "episode",
  "volume",
  "chapter",
  "part",
  "milestone",
  "movie",
] as const;

export type MediaUnitKind = (typeof MEDIA_UNIT_KINDS)[number];

export const MEDIA_EVENT_TYPES = [
  "completed",
  "progressed",
  "rated",
  "started",
  "restarted",
  "dropped",
  "uncompleted",
  "note",
] as const;

export type MediaEventType = (typeof MEDIA_EVENT_TYPES)[number];

/** Container units group child units and are not counted as individual completion targets. */
const CONTAINER_UNIT_KINDS: ReadonlySet<MediaUnitKind> = new Set(["season", "volume"]);

export const MediaProviderRefSchema = z.object({
  provider: z.string().trim().min(1).max(64),
  externalId: z.string().trim().min(1).max(200),
  url: z.string().trim().url().max(2048).optional().nullable(),
  isPrimary: z.boolean().default(false),
});

export type MediaProviderRef = z.infer<typeof MediaProviderRefSchema>;

export const MediaUnitSchema = z.object({
  id: z.string().trim().min(1).max(128),
  titleId: z.string().trim().min(1).max(128),
  kind: z.enum(MEDIA_UNIT_KINDS),
  number: z.number().int().min(0).max(100000),
  parentUnitId: z.string().trim().min(1).max(128).nullable().optional(),
  name: z.string().trim().max(300).nullable().optional(),
  releaseDateMs: z.number().int().nullable().optional(),
  durationMinutes: z.number().int().min(0).max(100000).nullable().optional(),
});

export type MediaUnitSpec = z.infer<typeof MediaUnitSchema>;

export const MediaEventSchema = z.object({
  id: z.string().trim().min(1).max(128),
  titleId: z.string().trim().min(1).max(128),
  unitId: z.string().trim().min(1).max(128).nullable().optional(),
  type: z.enum(MEDIA_EVENT_TYPES),
  cycle: z.number().int().min(1).max(10000).default(1),
  rating: z.number().min(0).max(10).nullable().optional(),
  progressValue: z.number().min(0).max(1000000).nullable().optional(),
  note: z.string().max(4000).nullable().optional(),
  occurredAtMs: z.number().int(),
  originDeviceId: z.string().trim().min(1).max(128),
  deletedAtMs: z.number().int().nullable().optional(),
});

export type MediaEventSpec = z.infer<typeof MediaEventSchema>;

export interface TitleHistorySummary {
  trackableUnitCount: number;
  completedUniqueCount: number;
  totalCompletionEvents: number;
  repeatCount: number;
  latestCycle: number;
  lastActivityAtMs: number | null;
  completionPercent: number;
  averageUnitRating: number | null;
  unitRatings: Record<string, number>;
}

export interface DerivedProgressCounters {
  watchedEpisodes: number | null;
  totalEpisodes: number | null;
  readChapters: number | null;
  totalChapters: number | null;
  repeatCount: number;
  lastActivityAtMs: number | null;
}

export function canonicalMediaType(mediaType: string): string {
  const norm = mediaType.trim().toLowerCase();
  return norm === "book" ? "novel" : norm;
}

export function normalizeProviderKey(provider: string, externalId: string): string {
  return `${provider.trim().toLowerCase()}:${externalId.trim()}`;
}

export function mergeProviderRefs(
  existing: readonly MediaProviderRef[],
  incoming: readonly MediaProviderRef[]
): MediaProviderRef[] {
  const byKey = new Map<string, MediaProviderRef>();
  for (const raw of [...existing, ...incoming]) {
    const provider = raw.provider.trim().toLowerCase();
    const externalId = raw.externalId.trim();
    if (!provider || !externalId) continue;
    const key = normalizeProviderKey(provider, externalId);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        provider,
        externalId,
        url: raw.url ?? null,
        isPrimary: Boolean(raw.isPrimary),
      });
    } else {
      byKey.set(key, {
        ...prev,
        url: prev.url ?? raw.url ?? null,
        isPrimary: prev.isPrimary || Boolean(raw.isPrimary),
      });
    }
  }
  const list = [...byKey.values()];
  if (list.length > 0 && !list.some((r) => r.isPrimary)) {
    list[0] = { ...list[0], isPrimary: true };
  }
  return list;
}

export function makeDefaultUnitKey(
  mediaType: string,
  unitKind: MediaUnitKind,
  number: number,
  parentNumber?: number | null
): string {
  const type = canonicalMediaType(mediaType);
  if (parentNumber !== undefined && parentNumber !== null) {
    return `${type}:s${parentNumber}:${unitKind}:${number}`;
  }
  return `${type}:${unitKind}:${number}`;
}

/** Deterministic chronological sort for replay across devices. */
export function sortMediaEvents(events: readonly MediaEventSpec[]): MediaEventSpec[] {
  return events.slice().sort((a, b) => {
    if (a.occurredAtMs !== b.occurredAtMs) return a.occurredAtMs - b.occurredAtMs;
    if (a.originDeviceId !== b.originDeviceId) {
      return a.originDeviceId.localeCompare(b.originDeviceId);
    }
    return a.id.localeCompare(b.id);
  });
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function deriveTitleHistorySummary(
  units: readonly MediaUnitSpec[],
  events: readonly MediaEventSpec[]
): TitleHistorySummary {
  const trackableIds = new Set(
    units.filter((u) => !CONTAINER_UNIT_KINDS.has(u.kind)).map((u) => u.id)
  );
  const trackableUnitCount = trackableIds.size;

  const liveEvents = sortMediaEvents(
    events.filter((e) => e.deletedAtMs === null || e.deletedAtMs === undefined)
  );

  const completedStateByUnit = new Map<string, boolean>();
  const completionCyclesByUnit = new Map<string, Set<number>>();
  const unitRatingsMap = new Map<string, number>();

  let totalCompletionEvents = 0;
  let latestCycle = 1;
  let lastActivityAtMs: number | null = null;

  for (const ev of liveEvents) {
    if (lastActivityAtMs === null || ev.occurredAtMs > lastActivityAtMs) {
      lastActivityAtMs = ev.occurredAtMs;
    }
    if (ev.cycle > latestCycle) {
      latestCycle = ev.cycle;
    }

    const uid = ev.unitId ?? null;
    if (!uid || !trackableIds.has(uid)) continue;

    if (ev.type === "completed") {
      totalCompletionEvents += 1;
      completedStateByUnit.set(uid, true);
      let cycles = completionCyclesByUnit.get(uid);
      if (!cycles) {
        cycles = new Set<number>();
        completionCyclesByUnit.set(uid, cycles);
      }
      cycles.add(ev.cycle);
    } else if (ev.type === "uncompleted") {
      completedStateByUnit.set(uid, false);
    } else if (ev.type === "rated" && typeof ev.rating === "number" && Number.isFinite(ev.rating)) {
      unitRatingsMap.set(uid, ev.rating);
    }
  }

  let completedUniqueCount = 0;
  for (const isDone of completedStateByUnit.values()) {
    if (isDone) completedUniqueCount += 1;
  }

  let repeatCount = 0;
  for (const cycles of completionCyclesByUnit.values()) {
    if (cycles.size > 1) repeatCount += cycles.size - 1;
  }

  const completionPercent =
    trackableUnitCount > 0
      ? Math.min(100, Math.round((completedUniqueCount / trackableUnitCount) * 100))
      : 0;

  const unitRatings: Record<string, number> = {};
  let ratingSum = 0;
  let ratingCount = 0;
  for (const [k, v] of [...unitRatingsMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    unitRatings[k] = v;
    ratingSum += v;
    ratingCount += 1;
  }
  const averageUnitRating = ratingCount > 0 ? round1(ratingSum / ratingCount) : null;

  return {
    trackableUnitCount,
    completedUniqueCount,
    totalCompletionEvents,
    repeatCount,
    latestCycle,
    lastActivityAtMs,
    completionPercent,
    averageUnitRating,
    unitRatings,
  };
}

/**
 * Projects cached UserMedia counters directly from the event/unit source of truth.
 * Keeps dashboards fast while events remain authoritative.
 */
export function deriveProgressCounters(
  mediaType: string,
  units: readonly MediaUnitSpec[],
  events: readonly MediaEventSpec[]
): DerivedProgressCounters {
  const type = canonicalMediaType(mediaType);
  const summary = deriveTitleHistorySummary(units, events);

  if (type === "anime" || type === "tv") {
    return {
      watchedEpisodes: summary.completedUniqueCount,
      totalEpisodes: summary.trackableUnitCount > 0 ? summary.trackableUnitCount : null,
      readChapters: null,
      totalChapters: null,
      repeatCount: summary.repeatCount,
      lastActivityAtMs: summary.lastActivityAtMs,
    };
  }

  if (type === "manga" || type === "novel") {
    return {
      watchedEpisodes: null,
      totalEpisodes: null,
      readChapters: summary.completedUniqueCount,
      totalChapters: summary.trackableUnitCount > 0 ? summary.trackableUnitCount : null,
      repeatCount: summary.repeatCount,
      lastActivityAtMs: summary.lastActivityAtMs,
    };
  }

  return {
    watchedEpisodes: null,
    totalEpisodes: null,
    readChapters: null,
    totalChapters: null,
    repeatCount: summary.repeatCount,
    lastActivityAtMs: summary.lastActivityAtMs,
  };
}
