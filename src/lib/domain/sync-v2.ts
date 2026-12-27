/**
 * Pure Domain: SyncProtocol v2 History Delta Extension
 *
 * Backwards-compatible optional payload carrying Title-Unit-Event entities
 * (`MediaProviderRef`, `MediaUnit`, `MediaEvent`) alongside v1's 5 core entities.
 * Uses deterministic LWW + tombstone conflict rules; never syncs raw SQLite files.
 */

import { z } from "zod";
import { SafeIdSchema } from "./validation";
import { isValidSourceUrl } from "./source-domain";
import { MEDIA_EVENT_TYPES, MEDIA_UNIT_KINDS } from "./media-history";

export const SYNC_PROTOCOL_V2 = 2 as const;
export const MAX_HISTORY_REFS_SYNC = 1000;
export const MAX_HISTORY_UNITS_SYNC = 3000;
export const MAX_HISTORY_EVENTS_SYNC = 3000;

const optionalHttpUrl = z
  .string()
  .max(2000)
  .refine(isValidSourceUrl, "Only http:// and https:// URLs are permitted")
  .nullable()
  .optional();

export const HistoryProviderRefWireSchema = z.object({
  id: SafeIdSchema,
  userMediaId: SafeIdSchema,
  provider: z.string().trim().min(1).max(64),
  externalId: z.string().trim().min(1).max(255),
  url: optionalHttpUrl,
  isPrimary: z.boolean().default(false),
  createdAtMs: z.number().int().min(0),
  updatedAtMs: z.number().int().min(0),
});
export type HistoryProviderRefWire = z.infer<typeof HistoryProviderRefWireSchema>;

export const HistoryUnitWireSchema = z.object({
  id: SafeIdSchema,
  userMediaId: SafeIdSchema,
  unitKey: z.string().trim().min(1).max(160),
  kind: z.enum(MEDIA_UNIT_KINDS),
  number: z.number().int().min(0).max(1_000_000),
  parentUnitId: SafeIdSchema.nullable().optional(),
  name: z.string().max(300).nullable().optional(),
  releaseDateMs: z.number().int().nullable().optional(),
  durationMinutes: z.number().int().min(0).max(100_000).nullable().optional(),
  createdAtMs: z.number().int().min(0),
  updatedAtMs: z.number().int().min(0),
  deletedAtMs: z.number().int().min(0).nullable().optional(),
});
export type HistoryUnitWire = z.infer<typeof HistoryUnitWireSchema>;

export const HistoryEventWireSchema = z.object({
  id: SafeIdSchema,
  userMediaId: SafeIdSchema,
  unitId: SafeIdSchema.nullable().optional(),
  type: z.enum(MEDIA_EVENT_TYPES),
  cycle: z.number().int().min(1).max(10_000).default(1),
  rating: z.number().min(0).max(10).nullable().optional(),
  progressValue: z.number().min(0).max(1_000_000).nullable().optional(),
  note: z.string().max(5000).nullable().optional(),
  occurredAtMs: z.number().int().min(0),
  originDeviceId: z.string().max(128).default("desktop"),
  createdAtMs: z.number().int().min(0),
  deletedAtMs: z.number().int().min(0).nullable().optional(),
});
export type HistoryEventWire = z.infer<typeof HistoryEventWireSchema>;

export const SyncHistoryBundleSchema = z.object({
  version: z.literal(2).default(2),
  providerRefs: z.array(HistoryProviderRefWireSchema).max(MAX_HISTORY_REFS_SYNC).default([]),
  units: z.array(HistoryUnitWireSchema).max(MAX_HISTORY_UNITS_SYNC).default([]),
  events: z.array(HistoryEventWireSchema).max(MAX_HISTORY_EVENTS_SYNC).default([]),
});
export type SyncHistoryBundle = z.infer<typeof SyncHistoryBundleSchema>;

export function incomingProviderRefWins(
  local: { updatedAtMs: number } | null,
  incoming: { updatedAtMs: number }
): boolean {
  if (!local) return true;
  return incoming.updatedAtMs > local.updatedAtMs;
}

export function incomingUnitWins(
  local: { updatedAtMs: number; deletedAtMs?: number | null } | null,
  incoming: { updatedAtMs: number; deletedAtMs?: number | null }
): boolean {
  if (!local) return true;
  const localStamp = Math.max(local.updatedAtMs, local.deletedAtMs ?? 0);
  const incomingStamp = Math.max(incoming.updatedAtMs, incoming.deletedAtMs ?? 0);
  return incomingStamp > localStamp;
}

/**
 * Event rows are immutable once recorded except for tombstone deletion (`deletedAtMs`).
 * A tombstone wins over a live row, and a live row never resurrects a tombstone.
 */
export function incomingEventWins(
  local: { exists: boolean; deletedAtMs: number | null; originDeviceId: string },
  incoming: { deletedAtMs: number | null; originDeviceId: string }
): boolean {
  if (!local.exists) return true;
  if (incoming.deletedAtMs !== null && local.deletedAtMs === null) return true;
  if (incoming.deletedAtMs === null && local.deletedAtMs !== null) return false;
  if (incoming.deletedAtMs !== null && local.deletedAtMs !== null) {
    if (incoming.deletedAtMs > local.deletedAtMs) return true;
    if (incoming.deletedAtMs < local.deletedAtMs) return false;
    return incoming.originDeviceId > local.originDeviceId;
  }
  return false;
}

export function shouldIncludeHistory(protocolParam: string | null | undefined): boolean {
  return protocolParam === "2";
}
