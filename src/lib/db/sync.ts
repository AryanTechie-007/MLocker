/**
 * Sync engine shared by the server (a Media Locker other devices sync with)
 * and the client (a Media Locker that syncs with a server). Database
 * triggers write every change to SyncChange; this module turns journal rows
 * into wire changes and applies incoming ones under the rules in
 * src/lib/domain/sync.ts.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  SyncDataSchemas,
  changeVersion,
  coalesceChanges,
  incomingWins,
  parseChangeData,
  type ApplyResult,
  type SyncEntity,
  type WireChange,
} from "@/lib/domain/sync";

type Tx = Prisma.TransactionClient;
type Row = Record<string, unknown> & { id: string };
export type ApplyMode = "server" | "client";

/** Narrow facade over the five synced Prisma models. */
interface Delegate {
  findUnique(args: { where: { id: string } }): Promise<Row | null>;
  create(args: { data: Record<string, unknown> }): Promise<unknown>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  delete(args: { where: { id: string } }): Promise<unknown>;
}

function delegate(db: Tx, entity: SyncEntity): Delegate {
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

/** Table names for the few raw statements (fixed list, never user input). */
const TABLE: Record<SyncEntity, string> = {
  UserMedia: "UserMedia",
  MediaSource: "MediaSource",
  Collection: "Collection",
  CollectionItem: "CollectionItem",
  ActivitySession: "ActivitySession",
};

const OWNED_DIRECTLY = new Set<SyncEntity>(["UserMedia", "Collection", "ActivitySession"]);
const fieldsOf = (entity: SyncEntity) => Object.keys(SyncDataSchemas[entity].shape);
const DATE_FIELDS = new Set(["startDate", "endDate", "createdAt", "updatedAt", "startedAt", "endedAt", "lastHeartbeatAt"]);

async function ownerOf(db: Tx, entity: SyncEntity, row: Row): Promise<string | null> {
  if (OWNED_DIRECTLY.has(entity)) return (row.userId as string) ?? null;
  if (entity === "MediaSource") {
    const m = await db.userMedia.findUnique({ where: { id: row.userMediaId as string }, select: { userId: true } });
    return m?.userId ?? null;
  }
  const c = await db.collection.findUnique({ where: { id: row.collectionId as string }, select: { userId: true } });
  return c?.userId ?? null;
}

/** A row as wire data: every synced field, dates as ISO strings, no id or owner. */
export function serializeRow(entity: SyncEntity, row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fieldsOf(entity)) {
    const value = row[field];
    out[field] = value instanceof Date ? value.toISOString() : value ?? null;
  }
  return out;
}

function toPrismaData(entity: SyncEntity, data: Record<string, unknown>, userId: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(data)) {
    out[field] = DATE_FIELDS.has(field) && typeof value === "string" ? new Date(value) : value;
  }
  if (OWNED_DIRECTLY.has(entity)) out.userId = userId;
  return out;
}

function rowVersion(row: Row): number {
  const v = (row.updatedAt ?? row.createdAt) as Date | string;
  return new Date(v).getTime();
}

const isSealedSession = (row: Row) => row.status !== "active" && row.status !== "paused";

/**
 * Runs `fn` in a transaction while SyncState.applying names where the
 * changes come from, so the journal triggers record it as their origin
 * (and those changes aren't sent back to where they came from).
 */
export async function withOrigin<T>(origin: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.syncState.upsert({ where: { key: "applying" }, create: { key: "applying", value: origin }, update: { value: origin } });
    const result = await fn(tx);
    await tx.syncState.deleteMany({ where: { key: "applying" } });
    return result;
  });
}

/** Gives a row a new id; children follow through ON UPDATE CASCADE. */
export async function rekey(tx: Tx, entity: SyncEntity, from: string, to: string): Promise<void> {
  await tx.syncState.upsert({ where: { key: "rekey" }, create: { key: "rekey", value: "1" }, update: { value: "1" } });
  await tx.$executeRawUnsafe(`UPDATE "${TABLE[entity]}" SET "id" = ? WHERE "id" = ?`, to, from);
  await tx.syncState.deleteMany({ where: { key: "rekey" } });
}

/** Queues a local change to send on the next push. */
export async function enqueueLocal(tx: Tx, entity: SyncEntity, entityId: string, userId: string): Promise<void> {
  await tx.syncChange.create({ data: { entity, entityId, userId, op: "upsert", origin: null, changedAt: new Date() } });
}

async function checkParents(
  tx: Tx,
  entity: SyncEntity,
  data: Record<string, unknown>,
  userId: string
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false }> {
  const ownsMedia = async (id: unknown) =>
    typeof id === "string" && (await tx.userMedia.count({ where: { id, userId } })) === 1;
  switch (entity) {
    case "MediaSource":
      return (await ownsMedia(data.userMediaId)) ? { ok: true, data } : { ok: false };
    case "CollectionItem": {
      const list = await tx.collection.count({ where: { id: data.collectionId as string, userId } });
      return list === 1 && (await ownsMedia(data.userMediaId)) ? { ok: true, data } : { ok: false };
    }
    case "ActivitySession": {
      if (!(await ownsMedia(data.userMediaId))) return { ok: false };
      if (data.sourceId) {
        const source = await tx.mediaSource.count({ where: { id: data.sourceId as string, userMediaId: data.userMediaId as string } });
        if (source !== 1) return { ok: true, data: { ...data, sourceId: null } };
      }
      return { ok: true, data };
    }
    default:
      return { ok: true, data };
  }
}

/** Another row of this user that is the same title (type + catalogue id) or the same list entry. */
async function naturalDuplicate(tx: Tx, entity: SyncEntity, entityId: string, data: Record<string, unknown>, userId: string): Promise<string | null> {
  if (entity === "UserMedia" && data.externalId) {
    const dup = await tx.userMedia.findFirst({
      where: { userId, mediaType: data.mediaType as string, externalId: data.externalId as string, id: { not: entityId } },
      select: { id: true },
    });
    return dup?.id ?? null;
  }
  if (entity === "CollectionItem") {
    const dup = await tx.collectionItem.findFirst({
      where: { collectionId: data.collectionId as string, userMediaId: data.userMediaId as string, id: { not: entityId } },
      select: { id: true },
    });
    return dup?.id ?? null;
  }
  return null;
}

/**
 * Applies one incoming change for `userId`. The server answers a duplicate
 * title with "remap" (the sender adopts the server's id); a client adopts the
 * server's id for its own copy itself.
 */
export async function applyChange(tx: Tx, mode: ApplyMode, userId: string, change: WireChange): Promise<ApplyResult> {
  const { entity, entityId } = change;
  const result = (status: ApplyResult["status"], extra: Partial<ApplyResult> = {}): ApplyResult => ({ entity, entityId, status, ...extra });
  const d = delegate(tx, entity);

  let existing = await d.findUnique({ where: { id: entityId } });
  if (existing && (await ownerOf(tx, entity, existing)) !== userId) {
    return result("rejected", { reason: "Belongs to another account" });
  }

  if (change.op === "delete") {
    if (!existing) return result("ignored", { reason: "Already gone" });
    if (rowVersion(existing) > Date.parse(change.changedAt)) return result("ignored", { reason: "Changed after it was deleted" });
    await d.delete({ where: { id: entityId } });
    return result("applied");
  }

  const data = parseChangeData(entity, change.data);
  if (!data) return result("rejected", { reason: "Invalid data" });
  const incoming = changeVersion(change, data as { updatedAt?: string; createdAt?: string });
  if (Number.isNaN(incoming)) return result("rejected", { reason: "Invalid date" });

  const parents = await checkParents(tx, entity, data as Record<string, unknown>, userId);
  if (!parents.ok) return result("missing_parent");
  const values = toPrismaData(entity, parents.data, userId);

  if (!existing) {
    const tombstone = await tx.syncChange.findFirst({
      where: { entity, entityId, op: "delete" },
      orderBy: { id: "desc" },
      select: { changedAt: true },
    });
    if (tombstone && tombstone.changedAt.getTime() >= incoming) return result("ignored", { reason: "Deleted" });

    const dup = await naturalDuplicate(tx, entity, entityId, parents.data, userId);
    if (dup) {
      if (mode === "server") return result("remap", { remapTo: dup });
      // Our own copy of the same title: take the server's id for it, then merge.
      await rekey(tx, entity, dup, entityId);
      if (entity === "UserMedia") await enqueueChildren(tx, entityId, userId);
      existing = await d.findUnique({ where: { id: entityId } });
      if (existing && !incomingWins(rowVersion(existing), incoming)) {
        await enqueueLocal(tx, entity, entityId, userId);
        return result("applied", { reason: "Merged; this device's copy is newer" });
      }
      await d.update({ where: { id: entityId }, data: values });
      return result("applied", { reason: "Merged with this device's copy" });
    }

    await d.create({ data: { id: entityId, ...values } });
    return result("applied");
  }

  if (!incomingWins(rowVersion(existing), incoming)) return result("ignored", { reason: "Older than what's here" });
  if (await naturalDuplicate(tx, entity, entityId, parents.data, userId)) {
    return result("rejected", { reason: "Would duplicate another title" });
  }
  await d.update({ where: { id: entityId }, data: values });
  return result("applied");
}

/** Applies a batch, each change in its own transaction so one bad change doesn't block the rest. */
export async function applyBatch(mode: ApplyMode, userId: string, origin: string, changes: WireChange[]): Promise<ApplyResult[]> {
  const ordered = coalesceChanges(changes.map((c, seq) => ({ ...c, seq })));
  const results: ApplyResult[] = [];
  for (const { seq: _seq, ...change } of ordered) {
    void _seq;
    try {
      results.push(await withOrigin(origin, (tx) => applyChange(tx, mode, userId, change)));
    } catch (error) {
      console.error("sync apply error:", change.entity, change.entityId, error);
      results.push({ entity: change.entity, entityId: change.entityId, status: "rejected", reason: "Could not be saved" });
    }
  }
  return results;
}

/**
 * Wire changes for journal rows: the current row for upserts (or a delete if
 * it's gone), owner-checked. Running sessions are left out.
 */
export async function journalToWire(
  userId: string,
  rows: { id: number; entity: string; entityId: string; op: string; changedAt: Date }[]
): Promise<WireChange[]> {
  const coalesced = coalesceChanges(rows.map((r) => ({ ...r, entity: r.entity as SyncEntity, seq: r.id })));
  const out: WireChange[] = [];
  for (const r of coalesced) {
    const deleted = { entity: r.entity, entityId: r.entityId, op: "delete" as const, changedAt: r.changedAt.toISOString() };
    if (r.op === "delete") {
      out.push(deleted);
      continue;
    }
    const row = await delegate(prisma, r.entity).findUnique({ where: { id: r.entityId } });
    if (!row) {
      out.push(deleted);
      continue;
    }
    if ((await ownerOf(prisma, r.entity, row)) !== userId) continue;
    if (r.entity === "ActivitySession" && !isSealedSession(row)) continue;
    out.push({ entity: r.entity, entityId: r.entityId, op: "upsert", changedAt: r.changedAt.toISOString(), data: serializeRow(r.entity, row) });
  }
  return out;
}

/** Server: changes for a device since its cursor, leaving out what it sent itself. */
export async function pullChanges(userId: string, deviceId: string, cursor: number, limit: number) {
  const rows = await prisma.syncChange.findMany({
    where: { userId, id: { gt: cursor }, OR: [{ origin: null }, { origin: { not: deviceId } }] },
    orderBy: { id: "asc" },
    take: limit,
  });
  return {
    changes: await journalToWire(userId, rows),
    cursor: rows.length ? rows[rows.length - 1].id : cursor,
    more: rows.length === limit,
  };
}

const OWNER_FILTER: Record<SyncEntity, string> = {
  UserMedia: `t."userId" = ?`,
  Collection: `t."userId" = ?`,
  ActivitySession: `t."userId" = ? AND t."status" NOT IN ('active', 'paused')`,
  MediaSource: `t."userMediaId" IN (SELECT "id" FROM "UserMedia" WHERE "userId" = ?)`,
  CollectionItem: `t."collectionId" IN (SELECT "id" FROM "Collection" WHERE "userId" = ?)`,
};

/**
 * Adds journal rows for a user's existing data, so rows from before sync was
 * set up are sent too. `onlyMissing` skips rows already in the journal.
 */
export async function seedJournal(userId: string, onlyMissing: boolean): Promise<void> {
  const now = Date.now();
  for (const entity of ["UserMedia", "Collection", "MediaSource", "CollectionItem", "ActivitySession"] as SyncEntity[]) {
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

/** Keeps only the latest journal row per synced row (tombstones included) for one user. */
export async function compactJournal(userId: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `DELETE FROM "SyncChange" WHERE "userId" = ? AND "id" NOT IN
       (SELECT MAX("id") FROM "SyncChange" WHERE "userId" = ? GROUP BY "entity", "entityId")`,
    userId,
    userId
  );
}

/** Rows that point at a title, so they can be sent again after it changed id. */
export async function enqueueChildren(tx: Tx, userMediaId: string, userId: string): Promise<void> {
  const [sources, items, sessions] = await Promise.all([
    tx.mediaSource.findMany({ where: { userMediaId }, select: { id: true } }),
    tx.collectionItem.findMany({ where: { userMediaId }, select: { id: true } }),
    tx.activitySession.findMany({ where: { userMediaId, userId, status: { notIn: ["active", "paused"] } }, select: { id: true } }),
  ]);
  for (const r of sources) await enqueueLocal(tx, "MediaSource", r.id, userId);
  for (const r of items) await enqueueLocal(tx, "CollectionItem", r.id, userId);
  for (const r of sessions) await enqueueLocal(tx, "ActivitySession", r.id, userId);
}
