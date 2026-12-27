/**
 * Pure Domain Sync Protocol (`SyncProtocol v1`)
 *
 * Language-agnostic wire/file schemas, deterministic LWW + tombstone conflict
 * rules, offline canonical ID deduplication, and QR pairing URI builders.
 *
 * ZERO Next.js, Electron, Node OS, or Prisma imports.
 */

import { z } from "zod";
import {
  DeviceNameSchema,
  MediaStatusEnum,
  MediaTypeEnum,
  SafeIdSchema,
  SourceTypeEnum,
} from "./validation";
import { SESSION_CLOSE_REASONS, SESSION_SOURCE_TYPES } from "./session-engine";
import { isValidSourceUrl } from "./source-domain";
import { SyncHistoryBundleSchema } from "./sync-v2";

export const SYNC_PROTOCOL_VERSION = 1 as const;
export const DELTA_PACKET_FORMAT = "mlocker-delta" as const;

export const SYNC_ENTITIES = [
  "UserMedia",
  "Collection",
  "MediaSource",
  "CollectionItem",
  "ActivitySession",
] as const;
export type SyncEntity = (typeof SYNC_ENTITIES)[number];

/** Parents before children for upserts; reverse order for deletes. */
export const ENTITY_ORDER: Record<SyncEntity, number> = {
  UserMedia: 0,
  Collection: 1,
  MediaSource: 2,
  CollectionItem: 3,
  ActivitySession: 4,
};

export const MAX_PUSH_CHANGES = 200;
export const MAX_PULL_CHANGES = 500;
export const MAX_PACKET_CHANGES = 500;
export const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
export const CLOCK_SKEW_WARN_MS = 30 * 1000;
export const DEFAULT_LAN_SYNC_PORT = 47832;

const iso = z.string().datetime({ offset: true });
const isoOrNull = iso.nullable();
const httpUrl = z
  .string()
  .max(2000)
  .refine(isValidSourceUrl, "Only http:// and https:// URLs are permitted");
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
    // Only sealed sessions sync; active/paused ones remain local to the running device.
    status: z.enum(["completed", "recovered", "abandoned"]),
    closeReason: z.enum(SESSION_CLOSE_REASONS).nullable(),
    notes: z.string().max(10000).nullable(),
    progressStart: z.number().int().min(0).max(1_000_000).nullable(),
    progressEnd: z.number().int().min(0).max(1_000_000).nullable(),
    createdAt: iso,
    updatedAt: iso,
  }),
} satisfies Record<SyncEntity, z.ZodTypeAny>;

export type SyncData<E extends SyncEntity> = z.infer<(typeof SyncDataSchemas)[E]>;

export const WireChangeSchema = z.object({
  entity: z.enum(SYNC_ENTITIES),
  entityId: SafeIdSchema,
  op: z.enum(["upsert", "delete"]),
  versionTs: z.number().int().min(0),
  originDeviceId: SafeIdSchema.nullable().optional(),
  changedAt: iso,
  data: z.unknown().optional(),
});
export type WireChange = z.infer<typeof WireChangeSchema>;

export const PushBodySchema = z.object({
  changes: z.array(WireChangeSchema).max(MAX_PUSH_CHANGES),
  historyBundle: SyncHistoryBundleSchema.optional(),
});

export const PullQuerySchema = z.object({
  cursor: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(MAX_PULL_CHANGES).default(MAX_PULL_CHANGES),
});

export const SyncDeltaEnvelopeSchema = z.object({
  format: z.literal(DELTA_PACKET_FORMAT),
  version: z.literal(SYNC_PROTOCOL_VERSION),
  syncNamespaceId: SafeIdSchema,
  originDeviceId: SafeIdSchema,
  seq: z.number().int().min(1),
  sentAt: iso,
  changes: z.array(WireChangeSchema).max(MAX_PACKET_CHANGES),
});
export type SyncDeltaEnvelope = z.infer<typeof SyncDeltaEnvelopeSchema>;

export const MobilePairRequestSchema = z.object({
  code: z.string().trim().min(1, "Pairing code is required").max(20),
  name: DeviceNameSchema.optional().default("Android device"),
  platform: z.enum(["android"]).optional().default("android"),
});

export const SyncConfigUpdateSchema = z.object({
  lanSyncEnabled: z.boolean().optional(),
  lanSyncPort: z.number().int().min(1024).max(65535).optional(),
  syncFolderPath: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
});

export type ApplyStatus =
  | "applied"
  | "ignored"
  | "remap"
  | "missing_parent"
  | "rejected";

export interface ApplyResult {
  entity: SyncEntity;
  entityId: string;
  status: ApplyStatus;
  remapTo?: string;
  reason?: string;
}

export interface VersionStamp {
  versionMs: number;
  originDeviceId?: string | null;
}

export function parseChangeData<E extends SyncEntity>(
  entity: E,
  data: unknown
): SyncData<E> | null {
  const parsed = SyncDataSchemas[entity].safeParse(data);
  return parsed.success ? (parsed.data as SyncData<E>) : null;
}

export function changeVersionMs(
  change: Pick<WireChange, "op" | "versionTs" | "changedAt">,
  data: { updatedAt?: string; createdAt?: string } | null
): number {
  if (change.op === "upsert" && data) {
    const parsed = Date.parse(data.updatedAt ?? data.createdAt ?? change.changedAt);
    if (!Number.isNaN(parsed)) return Math.max(0, parsed);
  }
  const ts = change.versionTs ?? Date.parse(change.changedAt);
  return Number.isFinite(ts) && ts >= 0 ? ts : 0;
}

/**
 * Deterministic Last-Write-Wins comparison across decentralized peers.
 * Ties break lexicographically by originDeviceId; identical replays return false.
 */
export function incomingWins(
  existing: VersionStamp | null,
  incoming: VersionStamp
): boolean {
  if (!existing) return true;
  if (incoming.versionMs > existing.versionMs) return true;
  if (incoming.versionMs < existing.versionMs) return false;
  const inOrigin = incoming.originDeviceId ?? "";
  const curOrigin = existing.originDeviceId ?? "";
  if (!inOrigin && !curOrigin) return false;
  return inOrigin > curOrigin;
}

/**
 * Deterministic canonical tie-breaker when two offline peers independently
 * create the same natural-key entity (e.g. UserMedia on (mediaType, externalId)).
 * Returns true if the incoming row's id should supersede the local row's id.
 */
export function shouldCanonicalBeatLocal(
  local: { createdAtMs: number; id: string },
  incoming: { createdAtMs: number; id: string }
): boolean {
  if (local.id === incoming.id) return false;
  if (incoming.createdAtMs < local.createdAtMs) return true;
  if (incoming.createdAtMs > local.createdAtMs) return false;
  return incoming.id < local.id;
}

/**
 * Deduplicates changes per entity+entityId (keeping latest versionTs / seq) and
 * orders upserts parent-before-child and deletes child-before-parent.
 */
export function coalesceChanges<
  T extends { entity: SyncEntity; entityId: string; op: string; versionTs?: number; seq: number }
>(changes: T[]): T[] {
  const latest = new Map<string, T>();
  for (const c of changes) {
    const key = `${c.entity}|${c.entityId}`;
    const prev = latest.get(key);
    if (!prev) {
      latest.set(key, c);
      continue;
    }
    const prevTs = prev.versionTs ?? 0;
    const curTs = c.versionTs ?? 0;
    if (curTs > prevTs || (curTs === prevTs && c.seq >= prev.seq)) {
      latest.set(key, c);
    }
  }
  const all = [...latest.values()];
  const upserts = all
    .filter((c) => c.op === "upsert")
    .sort((a, b) => ENTITY_ORDER[a.entity] - ENTITY_ORDER[b.entity] || a.seq - b.seq);
  const deletes = all
    .filter((c) => c.op === "delete")
    .sort((a, b) => ENTITY_ORDER[b.entity] - ENTITY_ORDER[a.entity] || a.seq - b.seq);
  return [...upserts, ...deletes];
}

export interface PairingQrPayload {
  addrs: string[];
  code: string;
  pin: string;
  account: string;
  desktopName: string;
}

const HOST_PORT_RE = /^[a-zA-Z0-9.\[\]:-]+:\d{1,5}$/;

export function buildPairingQrUri(payload: PairingQrPayload): string {
  const params = new URLSearchParams();
  params.set("addrs", payload.addrs.join(","));
  params.set("code", payload.code);
  params.set("pin", payload.pin);
  params.set("acct", payload.account);
  params.set("desk", payload.desktopName);
  return `mlocker://pair/v1?${params.toString()}`;
}

export function parsePairingQrUri(uri: string): PairingQrPayload | null {
  let parsed: URL;
  try {
    parsed = new URL(uri.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "mlocker:" || parsed.hostname !== "pair" || parsed.pathname !== "/v1") {
    return null;
  }
  const addrsRaw = parsed.searchParams.get("addrs") ?? "";
  const addrs = addrsRaw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => HOST_PORT_RE.test(s));
  const code = (parsed.searchParams.get("code") ?? "").trim();
  const pin = (parsed.searchParams.get("pin") ?? "").trim();
  const account = (parsed.searchParams.get("acct") ?? "").trim();
  const desktopName = (parsed.searchParams.get("desk") ?? "").trim();
  if (addrs.length === 0 || !code || !/^sha256\/[A-Za-z0-9+/=_-]{32,64}$/.test(pin) || !account) {
    return null;
  }
  return {
    addrs,
    code,
    pin,
    account,
    desktopName: desktopName || "MLocker Desktop",
  };
}
