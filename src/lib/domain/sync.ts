/**
 * Sync protocol: which tables sync, the shape of a change on the wire, and
 * the conflict rules. No database or network access here.
 *
 * Rules (see docs in implementation-plan.md, Milestone 7):
 *  - Rows keep the same id on every device (cuids are globally unique).
 *  - Last writer wins per row, by the row's updatedAt (createdAt for list
 *    entries, which have no updatedAt).
 *  - A delete is kept as a tombstone. An older change from a device that
 *    hadn't heard about the delete can't bring the row back.
 *  - Two devices that added the same catalogue title (same type + external id)
 *    or put the same title in the same list end up with the server's row.
 */
import { z } from "zod";
import { DeviceNameSchema, MediaStatusEnum, MediaTypeEnum, SafeIdSchema, SourceTypeEnum } from "./validation";
import { SESSION_CLOSE_REASONS, SESSION_SOURCE_TYPES } from "./session-engine";

export const SYNC_ENTITIES = ["UserMedia", "MediaSource", "Collection", "CollectionItem", "ActivitySession"] as const;
export type SyncEntity = (typeof SYNC_ENTITIES)[number];

/** Parents before children, so an upsert never arrives before what it points to. */
export const ENTITY_ORDER: Record<SyncEntity, number> = {
  UserMedia: 0,
  Collection: 1,
  MediaSource: 2,
  CollectionItem: 3,
  ActivitySession: 4,
};

export const MAX_PUSH_CHANGES = 200;
export const MAX_PULL_CHANGES = 500;

const iso = z.string().datetime({ offset: true });
const isoOrNull = iso.nullable();
const httpUrl = z
  .string()
  .max(2000)
  .refine((v) => /^https?:\/\//i.test(v), "Must be an http(s) URL");
const count = z.number().int().min(0).max(1_000_000).nullable();

export const SyncDataSchemas = {
  UserMedia: z.object({
    mediaType: MediaTypeEnum,
    externalId: z.string().max(255).nullable(),
    externalSource: z.string().max(100).nullable(),
    title: z.string().min(1).max(500),
    posterUrl: httpUrl.nullable(),
    year: z.number().int().min(1800).max(2200).nullable(),
    genres: z.string().max(5000).nullable(),
    overview: z.string().max(10000).nullable(),
    status: MediaStatusEnum,
    rating: z.number().min(0).max(10).nullable(),
    review: z.string().max(10000).nullable(),
    isFavorite: z.boolean(),
    totalEpisodes: count,
    watchedEpisodes: count,
    totalChapters: count,
    readChapters: count,
    hoursPlayed: z.number().min(0).max(1_000_000).nullable(),
    startDate: isoOrNull,
    endDate: isoOrNull,
    tags: z.string().max(5000).nullable(),
    createdAt: iso,
    updatedAt: iso,
  }),
  MediaSource: z.object({
    userMediaId: SafeIdSchema,
    name: z.string().min(1).max(200),
    url: httpUrl,
    normalizedDomain: z.string().max(255),
    sourceType: SourceTypeEnum,
    createdAt: iso,
    updatedAt: iso,
  }),
  Collection: z.object({
    name: z.string().min(1).max(150),
    description: z.string().max(1000).nullable(),
    coverUrl: httpUrl.nullable(),
    createdAt: iso,
    updatedAt: iso,
  }),
  CollectionItem: z.object({
    collectionId: SafeIdSchema,
    userMediaId: SafeIdSchema,
    order: z.number().int().min(0).max(1_000_000),
    createdAt: iso,
  }),
  ActivitySession: z.object({
    userMediaId: SafeIdSchema,
    sourceId: SafeIdSchema.nullable(),
    startedAt: iso,
    endedAt: isoOrNull,
    lastHeartbeatAt: isoOrNull,
    activeSeconds: z.number().int().min(0).max(86400),
    lastSequenceNumber: z.number().int().min(0),
    lastClientNonce: z.string().max(128).nullable(),
    sourceType: z.enum(SESSION_SOURCE_TYPES),
    isManual: z.boolean(),
    // Only finished sessions sync; running ones stay on the device running them.
    status: z.enum(["completed", "recovered", "abandoned"]),
    closeReason: z.enum(SESSION_CLOSE_REASONS).nullable(),
    notes: z.string().max(10000).nullable(),
    progressStart: z.number().int().nullable(),
    progressEnd: z.number().int().nullable(),
    createdAt: iso,
    updatedAt: iso,
  }),
} satisfies Record<SyncEntity, z.ZodTypeAny>;

export type SyncData<E extends SyncEntity> = z.infer<(typeof SyncDataSchemas)[E]>;

/** One change on the wire. `data` is the full row (without ids/owner) for upserts. */
export const WireChangeSchema = z.object({
  entity: z.enum(SYNC_ENTITIES),
  entityId: SafeIdSchema,
  op: z.enum(["upsert", "delete"]),
  changedAt: iso,
  data: z.unknown().optional(),
});
export type WireChange = z.infer<typeof WireChangeSchema>;

export const PushBodySchema = z.object({
  changes: z.array(WireChangeSchema).max(MAX_PUSH_CHANGES),
});

export const PullQuerySchema = z.object({
  cursor: z.coerce.number().int().min(0).default(0),
});

export const SyncConnectSchema = z.object({
  serverUrl: z.string().trim().min(1, "Enter the address of your Media Locker server").max(500),
  code: z.string().trim().min(1, "Enter the pairing code").max(20),
  name: DeviceNameSchema.optional(),
});

/** What a sync server answers to a push. */
export const PushResponseSchema = z.object({
  results: z.array(
    z.object({
      entity: z.enum(SYNC_ENTITIES),
      entityId: z.string(),
      status: z.enum(["applied", "ignored", "remap", "missing_parent", "rejected"]),
      remapTo: SafeIdSchema.optional(),
      reason: z.string().optional(),
    })
  ),
});

/** What a sync server answers to a pull. */
export const PullResponseSchema = z.object({
  changes: z.array(WireChangeSchema).max(MAX_PULL_CHANGES),
  cursor: z.number().int().min(0),
  more: z.boolean(),
});

export type ApplyStatus = "applied" | "ignored" | "remap" | "missing_parent" | "rejected";
export interface ApplyResult {
  entity: SyncEntity;
  entityId: string;
  status: ApplyStatus;
  /** For "remap": the id this side already uses for the same title / list entry. */
  remapTo?: string;
  reason?: string;
}

/** Validates an upsert's data for its entity; null if it doesn't fit. */
export function parseChangeData<E extends SyncEntity>(entity: E, data: unknown): SyncData<E> | null {
  const parsed = SyncDataSchemas[entity].safeParse(data);
  return parsed.success ? (parsed.data as SyncData<E>) : null;
}

/** The time a change speaks for: the row's updatedAt (createdAt for list entries), or when it was deleted. */
export function changeVersion(change: Pick<WireChange, "op" | "changedAt">, data: { updatedAt?: string; createdAt?: string } | null): number {
  if (change.op === "upsert" && data) return Date.parse(data.updatedAt ?? data.createdAt ?? change.changedAt);
  return Date.parse(change.changedAt);
}

/** Last writer wins. Ties keep what's already there (so replays are no-ops). */
export function incomingWins(existingVersion: number | null, incomingVersion: number): boolean {
  return existingVersion === null || incomingVersion > existingVersion;
}

/**
 * Keeps the latest change per row and orders them so parents are created
 * before children and children deleted before parents.
 */
export function coalesceChanges<T extends { entity: SyncEntity; entityId: string; op: string; seq: number }>(changes: T[]): T[] {
  const latest = new Map<string, T>();
  for (const c of changes) {
    const key = `${c.entity}|${c.entityId}`;
    const prev = latest.get(key);
    if (!prev || c.seq > prev.seq) latest.set(key, c);
  }
  const all = [...latest.values()];
  const upserts = all.filter((c) => c.op === "upsert").sort((a, b) => ENTITY_ORDER[a.entity] - ENTITY_ORDER[b.entity] || a.seq - b.seq);
  const deletes = all.filter((c) => c.op === "delete").sort((a, b) => ENTITY_ORDER[b.entity] - ENTITY_ORDER[a.entity] || a.seq - b.seq);
  return [...upserts, ...deletes];
}

/** Sync servers must use https, except on this computer. */
export function normalizeSyncServerUrl(input: string): string | null {
  let value = input.trim();
  if (!value) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value)) return null;
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  if (url.username || url.password) return null;
  return url.origin;
}
