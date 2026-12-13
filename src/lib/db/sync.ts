/**
 * Core Local-Only P2P Sync Engine (Desktop Side)
 *
 * Implements per-user sync namespace configuration, journal reading,
 * deterministic LWW + tombstone conflict resolution, offline natural-key
 * canonical deduplication with SyncIdAlias, and loop prevention.
 */

import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { openSecret, sealSecret } from "@/lib/secret-box";
import {
  DEFAULT_LAN_SYNC_PORT,
  SyncDataSchemas,
  changeVersionMs,
  coalesceChanges,
  incomingWins,
  parseChangeData,
  shouldCanonicalBeatLocal,
  type ApplyResult,
  type SyncEntity,
  type WireChange,
} from "@/lib/domain/sync";
import { emitSyncChanged } from "@/lib/sync-events";

type Tx = Prisma.TransactionClient;
type Row = Record<string, unknown> & { id: string };

interface Delegate {
  findUnique(args: { where: { id: string } }): Promise<Row | null>;
  create(args: { data: Record<string, unknown> }): Promise<unknown>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  delete(args: { where: { id: string } }): Promise<unknown>;
}

function delegate(db: Tx | typeof prisma, entity: SyncEntity): Delegate {
  switch (entity) {
    case "UserMedia":
      return db.userMedia as unknown as Delegate;
    case "MediaSource":
      return db.mediaSource as unknown as Delegate;
    case "Collection":
      return db.collection as unknown as Delegate;
    case "CollectionItem":
      return db.collectionItem as unknown as Delegate;
    case "ActivitySession":
      return db.activitySession as unknown as Delegate;
  }
}

const TABLE: Record<SyncEntity, string> = {
  UserMedia: "UserMedia",
  MediaSource: "MediaSource",
  Collection: "Collection",
  CollectionItem: "CollectionItem",
  ActivitySession: "ActivitySession",
};

const OWNED_DIRECTLY = new Set<SyncEntity>([
  "UserMedia",
  "Collection",
  "ActivitySession",
]);

const fieldsOf = (entity: SyncEntity) => Object.keys(SyncDataSchemas[entity].shape);
const DATE_FIELDS = new Set([
  "startDate",
  "endDate",
  "createdAt",
  "updatedAt",
  "startedAt",
  "endedAt",
  "lastHeartbeatAt",
]);

const isSealedSession = (row: Row) =>
  row.status !== "active" && row.status !== "paused";

async function ownerOf(
  db: Tx | typeof prisma,
  entity: SyncEntity,
  row: Row
): Promise<string | null> {
  if (OWNED_DIRECTLY.has(entity)) return (row.userId as string) ?? null;
  if (entity === "MediaSource") {
    const m = await db.userMedia.findUnique({
      where: { id: row.userMediaId as string },
      select: { userId: true },
    });
    return m?.userId ?? null;
  }
  const c = await db.collection.findUnique({
    where: { id: row.collectionId as string },
    select: { userId: true },
  });
  return c?.userId ?? null;
}

export function serializeRow(
  entity: SyncEntity,
  row: Row
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fieldsOf(entity)) {
    const value = row[field];
    out[field] = value instanceof Date ? value.toISOString() : value ?? null;
  }
  return out;
}

function toPrismaData(
  entity: SyncEntity,
  data: Record<string, unknown>,
  userId: string
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(data)) {
    out[field] =
      DATE_FIELDS.has(field) && typeof value === "string"
        ? new Date(value)
        : value;
  }
  if (OWNED_DIRECTLY.has(entity)) out.userId = userId;
  return out;
}

function rowVersionMs(row: Row): number {
  const v = (row.updatedAt ?? row.createdAt) as Date | string;
  return new Date(v).getTime();
}

export async function withOrigin<T>(
  origin: string,
  fn: (tx: Tx) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.syncState.upsert({
      where: { key: "applying" },
      create: { key: "applying", value: origin },
      update: { value: origin },
    });
    try {
      return await fn(tx);
    } finally {
      await tx.syncState.deleteMany({ where: { key: "applying" } });
    }
  });
}

async function rekey(
  tx: Tx,
  userId: string,
  entity: SyncEntity,
  from: string,
  to: string
): Promise<void> {
  await tx.syncState.upsert({
    where: { key: "rekey" },
    create: { key: "rekey", value: "1" },
    update: { value: "1" },
  });
  try {
    await tx.$executeRawUnsafe(
      `UPDATE "${TABLE[entity]}" SET "id" = ? WHERE "id" = ?`,
      to,
      from
    );
  } finally {
    await tx.syncState.deleteMany({ where: { key: "rekey" } });
  }
  await tx.syncIdAlias.upsert({
    where: { userId_entity_aliasId: { userId, entity, aliasId: from } },
    create: { userId, entity, aliasId: from, canonicalId: to },
    update: { canonicalId: to },
  });
}

async function resolveAlias(
  tx: Tx,
  userId: string,
  entity: SyncEntity,
  id: string
): Promise<string> {
  let current = id;
  for (let depth = 0; depth < 5; depth++) {
    const alias = await tx.syncIdAlias.findUnique({
      where: { userId_entity_aliasId: { userId, entity, aliasId: current } },
      select: { canonicalId: true },
    });
    if (!alias || alias.canonicalId === current) break;
    current = alias.canonicalId;
  }
  return current;
}

async function enqueueLocal(
  tx: Tx,
  entity: SyncEntity,
  entityId: string,
  userId: string
): Promise<void> {
  await tx.syncChange.create({
    data: {
      entity,
      entityId,
      userId,
      op: "upsert",
      origin: null,
      changedAt: new Date(),
    },
  });
}

async function enqueueChildren(
  tx: Tx,
  userMediaId: string,
  userId: string
): Promise<void> {
  const [sources, items, sessions] = await Promise.all([
    tx.mediaSource.findMany({ where: { userMediaId }, select: { id: true } }),
    tx.collectionItem.findMany({ where: { userMediaId }, select: { id: true } }),
    tx.activitySession.findMany({
      where: { userMediaId, userId, status: { notIn: ["active", "paused"] } },
      select: { id: true },
    }),
  ]);
  for (const r of sources) await enqueueLocal(tx, "MediaSource", r.id, userId);
  for (const r of items) await enqueueLocal(tx, "CollectionItem", r.id, userId);
  for (const r of sessions) await enqueueLocal(tx, "ActivitySession", r.id, userId);
}

async function getLatestRowOrigin(
  tx: Tx,
  userId: string,
  entity: SyncEntity,
  entityId: string
): Promise<string | null> {
  const latest = await tx.syncChange.findFirst({
    where: { userId, entity, entityId },
    orderBy: { id: "desc" },
    select: { origin: true },
  });
  return latest?.origin ?? null;
}

const OWNER_FILTER: Record<SyncEntity, string> = {
  UserMedia: `t."userId" = ?`,
  Collection: `t."userId" = ?`,
  ActivitySession: `t."userId" = ? AND t."status" NOT IN ('active', 'paused')`,
  MediaSource: `t."userMediaId" IN (SELECT "id" FROM "UserMedia" WHERE "userId" = ?)`,
  CollectionItem: `t."collectionId" IN (SELECT "id" FROM "Collection" WHERE "userId" = ?)`,
};

/**
 * Seeds SyncChange entries for pre-existing local records so a newly paired
 * mobile device receives the full library on first pull.
 */
export async function seedJournal(
  userId: string,
  onlyMissing = true
): Promise<void> {
  const now = Date.now();
  for (const entity of [
    "UserMedia",
    "Collection",
    "MediaSource",
    "CollectionItem",
    "ActivitySession",
  ] as SyncEntity[]) {
    const missing = onlyMissing
      ? ` AND NOT EXISTS (SELECT 1 FROM "SyncChange" c WHERE c."entity" = '${entity}' AND c."entityId" = t."id")`
      : "";
    await prisma.$executeRawUnsafe(
      `INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
       SELECT '${entity}', t."id", ?, 'upsert', NULL, ? FROM "${TABLE[entity]}" t WHERE ${OWNER_FILTER[entity]}${missing}`,
      userId,
      now,
      userId
    );
  }
}

/**
 * Keeps only the latest SyncChange row per entity+entityId for a user, while
 * keeping SyncTombstone authoritative for deletions.
 */
export async function compactJournal(userId: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `DELETE FROM "SyncChange" WHERE "userId" = ? AND "id" NOT IN
       (SELECT MAX("id") FROM "SyncChange" WHERE "userId" = ? GROUP BY "entity", "entityId")`,
    userId,
    userId
  );
}

/**
 * Ensures the user has a local sync namespace, desktop device ID, and sealed
 * 256-bit folder encryption key, and seeds pre-existing rows into the journal.
 */
export async function ensureSyncConfig(userId: string) {
  let config = await prisma.userSyncConfig.findUnique({ where: { userId } });
  if (!config) {
    const folderKey = crypto.randomBytes(32).toString("base64");
    config = await prisma.userSyncConfig.create({
      data: {
        userId,
        syncNamespaceId: `ns_${crypto.randomBytes(12).toString("base64url")}`,
        desktopDeviceId: `desk_${crypto.randomBytes(8).toString("base64url")}`,
        folderKeyCipher: sealSecret(folderKey),
        lanSyncEnabled: true,
        lanSyncPort: DEFAULT_LAN_SYNC_PORT,
      },
    });
  }
  await seedJournal(userId, true);
  return config;
}

export function getFolderKeyBase64(config: { folderKeyCipher: string }): string {
  return openSecret(config.folderKeyCipher);
}

async function applyChange(
  tx: Tx,
  userId: string,
  originDeviceId: string,
  change: WireChange
): Promise<ApplyResult> {
  const { entity } = change;
  const incomingOrigin = change.originDeviceId ?? originDeviceId;
  const targetId = await resolveAlias(tx, userId, entity, change.entityId);
  const result = (
    status: ApplyResult["status"],
    extra?: Partial<ApplyResult>
  ): ApplyResult => ({
    entity,
    entityId: change.entityId,
    status,
    ...extra,
  });

  const tombstone = await tx.syncTombstone.findUnique({
    where: { userId_entity_entityId: { userId, entity, entityId: targetId } },
  });

  if (change.op === "delete") {
    const delMs = changeVersionMs(change, null);
    if (
      tombstone &&
      !incomingWins(
        {
          versionMs: tombstone.deletedAt.getTime(),
          originDeviceId: tombstone.originDeviceId,
        },
        { versionMs: delMs, originDeviceId: incomingOrigin }
      )
    ) {
      return result("ignored");
    }

    const existing = await delegate(tx, entity).findUnique({
      where: { id: targetId },
    });
    if (existing) {
      const owner = await ownerOf(tx, entity, existing);
      if (owner !== userId) {
        return result("rejected", { reason: "Ownership mismatch" });
      }
      const existingOrigin = await getLatestRowOrigin(tx, userId, entity, targetId);
      if (
        !incomingWins(
          { versionMs: rowVersionMs(existing), originDeviceId: existingOrigin },
          { versionMs: delMs, originDeviceId: incomingOrigin }
        )
      ) {
        return result("ignored");
      }
      await delegate(tx, entity).delete({ where: { id: targetId } });
    }

    await tx.syncTombstone.upsert({
      where: { userId_entity_entityId: { userId, entity, entityId: targetId } },
      create: {
        userId,
        entity,
        entityId: targetId,
        deletedAt: new Date(delMs),
        originDeviceId: incomingOrigin,
      },
      update: {
        deletedAt: new Date(delMs),
        originDeviceId: incomingOrigin,
      },
    });
    return result("applied");
  }

  // Upsert path
  const parsed = parseChangeData(entity, change.data);
  if (!parsed) {
    return result("rejected", { reason: "Invalid sync entity data" });
  }

  const inData = { ...parsed } as Record<string, unknown>;
  // Resolve parent aliases before checking ownership
  if (entity === "MediaSource" || entity === "ActivitySession") {
    inData.userMediaId = await resolveAlias(
      tx,
      userId,
      "UserMedia",
      String(inData.userMediaId)
    );
    if (entity === "ActivitySession" && inData.sourceId) {
      inData.sourceId = await resolveAlias(
        tx,
        userId,
        "MediaSource",
        String(inData.sourceId)
      );
    }
  } else if (entity === "CollectionItem") {
    inData.collectionId = await resolveAlias(
      tx,
      userId,
      "Collection",
      String(inData.collectionId)
    );
    inData.userMediaId = await resolveAlias(
      tx,
      userId,
      "UserMedia",
      String(inData.userMediaId)
    );
  }

  const inMs = changeVersionMs(change, parsed as { updatedAt?: string; createdAt?: string });
  if (
    tombstone &&
    !incomingWins(
      {
        versionMs: tombstone.deletedAt.getTime(),
        originDeviceId: tombstone.originDeviceId,
      },
      { versionMs: inMs, originDeviceId: incomingOrigin }
    )
  ) {
    return result("ignored");
  }

  // Verify parent existence & ownership
  if (entity === "MediaSource") {
    const media = await tx.userMedia.findUnique({
      where: { id: String(inData.userMediaId) },
      select: { userId: true },
    });
    if (!media) return result("missing_parent");
    if (media.userId !== userId) {
      return result("rejected", { reason: "Cross-tenant parent reference" });
    }
  } else if (entity === "CollectionItem") {
    const [collection, media] = await Promise.all([
      tx.collection.findUnique({
        where: { id: String(inData.collectionId) },
        select: { userId: true },
      }),
      tx.userMedia.findUnique({
        where: { id: String(inData.userMediaId) },
        select: { userId: true },
      }),
    ]);
    if (!collection || !media) return result("missing_parent");
    if (collection.userId !== userId || media.userId !== userId) {
      return result("rejected", { reason: "Cross-tenant parent reference" });
    }
  } else if (entity === "ActivitySession") {
    const media = await tx.userMedia.findUnique({
      where: { id: String(inData.userMediaId) },
      select: { userId: true },
    });
    if (!media) return result("missing_parent");
    if (media.userId !== userId) {
      return result("rejected", { reason: "Cross-tenant parent reference" });
    }
    if (inData.sourceId) {
      const source = await tx.mediaSource.findUnique({
        where: { id: String(inData.sourceId) },
        select: { userMediaId: true },
      });
      if (!source || source.userMediaId !== String(inData.userMediaId)) {
        inData.sourceId = null;
      }
    }
  }

  const values = toPrismaData(entity, inData, userId);
  const existing = await delegate(tx, entity).findUnique({
    where: { id: targetId },
  });

  if (existing) {
    const owner = await ownerOf(tx, entity, existing);
    if (owner !== userId) {
      return result("rejected", { reason: "Ownership mismatch" });
    }
    const existingOrigin = await getLatestRowOrigin(tx, userId, entity, targetId);
    if (
      !incomingWins(
        { versionMs: rowVersionMs(existing), originDeviceId: existingOrigin },
        { versionMs: inMs, originDeviceId: incomingOrigin }
      )
    ) {
      return result("ignored");
    }
    await delegate(tx, entity).update({
      where: { id: targetId },
      data: values,
    });
    return result("applied");
  }

  // Natural-key collision reconciliation for offline peers
  let naturalMatch: Row | null = null;
  if (entity === "UserMedia" && inData.externalId) {
    naturalMatch = (await tx.userMedia.findUnique({
      where: {
        userId_mediaType_externalId: {
          userId,
          mediaType: String(inData.mediaType),
          externalId: String(inData.externalId),
        },
      },
    })) as Row | null;
  } else if (entity === "CollectionItem") {
    naturalMatch = (await tx.collectionItem.findUnique({
      where: {
        collectionId_userMediaId: {
          collectionId: String(inData.collectionId),
          userMediaId: String(inData.userMediaId),
        },
      },
    })) as Row | null;
  } else if (entity === "MediaSource") {
    naturalMatch = (await tx.mediaSource.findFirst({
      where: {
        userMediaId: String(inData.userMediaId),
        url: String(inData.url),
      },
    })) as Row | null;
  }

  if (naturalMatch) {
    const incomingCreatedMs = Date.parse(String(inData.createdAt));
    const localCreatedMs = (naturalMatch.createdAt as Date).getTime();
    const incomingBeats = shouldCanonicalBeatLocal(
      { createdAtMs: localCreatedMs, id: naturalMatch.id },
      { createdAtMs: incomingCreatedMs, id: targetId }
    );

    if (!incomingBeats) {
      await tx.syncIdAlias.upsert({
        where: {
          userId_entity_aliasId: { userId, entity, aliasId: targetId },
        },
        create: { userId, entity, aliasId: targetId, canonicalId: naturalMatch.id },
        update: { canonicalId: naturalMatch.id },
      });
      const existingOrigin = await getLatestRowOrigin(
        tx,
        userId,
        entity,
        naturalMatch.id
      );
      if (
        incomingWins(
          { versionMs: rowVersionMs(naturalMatch), originDeviceId: existingOrigin },
          { versionMs: inMs, originDeviceId: incomingOrigin }
        )
      ) {
        const updatePayload = { ...values };
        delete updatePayload.createdAt;
        await delegate(tx, entity).update({
          where: { id: naturalMatch.id },
          data: updatePayload,
        });
      }
      return result("remap", { remapTo: naturalMatch.id });
    }

    // Incoming created first -> rekey local row to incoming canonical ID
    const oldId = naturalMatch.id;
    await rekey(tx, userId, entity, oldId, targetId);
    const existingOrigin = await getLatestRowOrigin(tx, userId, entity, targetId);
    if (
      incomingWins(
        { versionMs: rowVersionMs(naturalMatch), originDeviceId: existingOrigin },
        { versionMs: inMs, originDeviceId: incomingOrigin }
      )
    ) {
      await delegate(tx, entity).update({
        where: { id: targetId },
        data: values,
      });
    }
    if (entity === "UserMedia") {
      await enqueueChildren(tx, targetId, userId);
    }
    return result("applied");
  }

  // Fresh insert
  await delegate(tx, entity).create({
    data: { id: targetId, ...values },
  });
  return result("applied");
}

/**
 * Applies a batch of incoming changes with two-pass parent-child retry so
 * children arriving before their parent inside the same batch still succeed.
 */
export async function applyBatch(
  userId: string,
  originDeviceId: string,
  changes: WireChange[],
  source: "lan" | "folder" = "lan"
): Promise<ApplyResult[]> {
  const ordered = coalesceChanges(changes.map((c, seq) => ({ ...c, seq })));
  const results: ApplyResult[] = [];
  const deferred: WireChange[] = [];

  for (const { seq: _seq, ...change } of ordered) {
    void _seq;
    try {
      const r = await withOrigin(originDeviceId, (tx) =>
        applyChange(tx, userId, originDeviceId, change)
      );
      if (r.status === "missing_parent") deferred.push(change);
      else results.push(r);
    } catch (err) {
      console.error("sync apply error:", change.entity, change.entityId, err);
      results.push({
        entity: change.entity,
        entityId: change.entityId,
        status: "rejected",
        reason: "Could not be saved",
      });
    }
  }

  for (const change of deferred) {
    try {
      results.push(
        await withOrigin(originDeviceId, (tx) =>
          applyChange(tx, userId, originDeviceId, change)
        )
      );
    } catch (err) {
      console.error("sync deferred apply error:", change.entity, change.entityId, err);
      results.push({
        entity: change.entity,
        entityId: change.entityId,
        status: "rejected",
        reason: "Could not be saved",
      });
    }
  }

  if (results.some((r) => r.status === "applied" || r.status === "remap")) {
    emitSyncChanged(userId, { source, deviceId: originDeviceId });
  }
  return results;
}

/**
 * Converts SyncChange journal rows into validated WireChange payloads.
 */
export async function journalToWire(
  userId: string,
  rows: {
    id: number;
    entity: string;
    entityId: string;
    op: string;
    origin: string | null;
    changedAt: Date;
  }[]
): Promise<WireChange[]> {
  const coalesced = coalesceChanges(
    rows.map((r) => ({
      ...r,
      entity: r.entity as SyncEntity,
      versionTs: r.changedAt.getTime(),
      seq: r.id,
    }))
  );
  const out: WireChange[] = [];
  for (const r of coalesced) {
    const versionTs = r.changedAt.getTime();
    const deleted: WireChange = {
      entity: r.entity,
      entityId: r.entityId,
      op: "delete",
      versionTs,
      originDeviceId: r.origin,
      changedAt: r.changedAt.toISOString(),
    };
    if (r.op === "delete") {
      out.push(deleted);
      continue;
    }
    const row = await delegate(prisma, r.entity).findUnique({
      where: { id: r.entityId },
    });
    if (!row) {
      out.push(deleted);
      continue;
    }
    if ((await ownerOf(prisma, r.entity, row)) !== userId) continue;
    if (r.entity === "ActivitySession" && !isSealedSession(row)) continue;
    const data = serializeRow(r.entity, row);
    out.push({
      entity: r.entity,
      entityId: r.entityId,
      op: "upsert",
      versionTs: rowVersionMs(row),
      originDeviceId: r.origin,
      changedAt: r.changedAt.toISOString(),
      data,
    });
  }
  return out;
}

/**
 * Pulls changes for a paired LAN device since `cursor`, omitting changes that
 * originated from that same device.
 */
export async function pullChanges(
  userId: string,
  deviceId: string,
  cursor: number,
  limit: number
) {
  const rows = await prisma.syncChange.findMany({
    where: {
      userId,
      id: { gt: cursor },
      OR: [{ origin: null }, { origin: { not: deviceId } }],
    },
    orderBy: { id: "asc" },
    take: limit,
  });
  return {
    changes: await journalToWire(userId, rows),
    cursor: rows.length ? rows[rows.length - 1].id : cursor,
    more: rows.length === limit,
    serverTimeMs: Date.now(),
  };
}
