/**
 * This Media Locker as a sync client: pairs with another Media Locker (the
 * sync server), then sends local changes and brings in the server's. The
 * server is only ever reached from here, server-side; the browser never sees
 * the device token.
 */
import { prisma } from "@/lib/prisma";
import { openSecret, sealSecret } from "@/lib/secret-box";
import {
  MAX_PUSH_CHANGES,
  PullResponseSchema,
  PushResponseSchema,
  normalizeSyncServerUrl,
  type WireChange,
} from "@/lib/domain/sync";
import { applyBatch, compactJournal, enqueueChildren, enqueueLocal, journalToWire, rekey, seedJournal } from "@/lib/db/sync";

const REQUEST_TIMEOUT_MS = 20 * 1000;
const MAX_ROUNDS = 1000;
/** Origin recorded on rows written while applying the server's changes, so they aren't sent back. */
const SERVER_ORIGIN = "server";

export class SyncError extends Error {
  constructor(
    message: string,
    public code: string,
    public status = 400
  ) {
    super(message);
  }
}

export interface SyncStatus {
  connected: boolean;
  serverUrl: string | null;
  deviceName: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  pending: number;
}

export interface SyncSummary {
  pushed: number;
  pulled: number;
  skipped: number;
}

async function remote<T>(
  serverUrl: string,
  path: string,
  init: { method: string; token?: string; body?: unknown },
  parse: (body: unknown) => T | null
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${serverUrl}${path}`, {
      method: init.method,
      cache: "no-store",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new SyncError("Can't reach the sync server. Check the address and your connection.", "SYNC_UNREACHABLE", 502);
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.status === 401) {
    throw new SyncError("The sync server no longer accepts this device. Connect it again.", "SYNC_REVOKED", 401);
  }
  if (!res.ok) {
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : `The sync server answered ${res.status}.`;
    throw new SyncError(message, "SYNC_SERVER_ERROR", 502);
  }
  const parsed = parse(body);
  if (parsed === null) throw new SyncError("The sync server sent something this version doesn't understand.", "SYNC_BAD_RESPONSE", 502);
  return parsed;
}

export async function getSyncStatus(userId: string): Promise<SyncStatus> {
  const conn = await prisma.syncConnection.findUnique({ where: { userId } });
  if (!conn) return { connected: false, serverUrl: null, deviceName: null, lastSyncAt: null, lastError: null, pending: 0 };
  const pending = await prisma.syncChange.count({ where: { userId, origin: null, id: { gt: conn.pushedUpTo } } });
  return {
    connected: true,
    serverUrl: conn.serverUrl,
    deviceName: conn.deviceName,
    lastSyncAt: conn.lastSyncAt?.toISOString() ?? null,
    lastError: conn.lastError,
    pending,
  };
}

/** Pairs with a server using a code made there, then queues everything here to be sent. */
export async function connectSync(userId: string, input: { serverUrl: string; code: string; name?: string }): Promise<SyncStatus> {
  const serverUrl = normalizeSyncServerUrl(input.serverUrl);
  if (!serverUrl) {
    throw new SyncError("Use an https:// address (http:// only works for this computer).", "INVALID_SERVER_URL");
  }
  if (await prisma.syncConnection.findUnique({ where: { userId }, select: { userId: true } })) {
    throw new SyncError("Cloud sync is already set up. Disconnect first to use another server.", "ALREADY_CONNECTED", 409);
  }
  const name = input.name ?? "Media Locker";
  const paired = await remote(serverUrl, "/api/devices/pair", { method: "POST", body: { code: input.code, name } }, (b) => {
    const body = b as { token?: unknown; device?: { id?: unknown; name?: unknown; kind?: unknown } } | null;
    if (typeof body?.token !== "string" || typeof body.device?.id !== "string") return null;
    return { token: body.token, deviceId: body.device.id, name: String(body.device.name ?? name), kind: body.device.kind };
  });
  if (paired.kind !== "sync") {
    throw new SyncError("That code is for the browser extension. Create a cloud sync code on the server instead.", "WRONG_DEVICE_KIND");
  }

  const last = await prisma.syncChange.aggregate({ _max: { id: true } });
  await prisma.syncConnection.create({
    data: {
      userId,
      serverUrl,
      deviceId: paired.deviceId,
      deviceName: paired.name,
      tokenCipher: sealSecret(paired.token),
      cursor: 0,
      pushedUpTo: last._max.id ?? 0,
    },
  });
  // Everything already here goes up on the first sync.
  await seedJournal(userId, false);
  return getSyncStatus(userId);
}

/** Forgets the server (and tells it, if it can be reached). Data here is kept. */
export async function disconnectSync(userId: string): Promise<void> {
  const conn = await prisma.syncConnection.findUnique({ where: { userId } });
  if (!conn) return;
  try {
    await remote(conn.serverUrl, "/api/sync/disconnect", { method: "POST", token: openSecret(conn.tokenCipher), body: {} }, () => ({}));
  } catch {
    // The server may be offline or have revoked us already; the connection goes either way.
  }
  await prisma.syncConnection.deleteMany({ where: { userId } });
}

const running = new Map<string, Promise<SyncSummary>>();

/** Sends local changes, then brings in the server's. One run per user at a time. */
export function runSync(userId: string): Promise<SyncSummary> {
  const inFlight = running.get(userId);
  if (inFlight) return inFlight;
  const run = syncOnce(userId).finally(() => running.delete(userId));
  running.set(userId, run);
  return run;
}

async function syncOnce(userId: string): Promise<SyncSummary> {
  const conn = await prisma.syncConnection.findUnique({ where: { userId } });
  if (!conn) throw new SyncError("Cloud sync isn't set up.", "NOT_CONNECTED", 404);
  let token: string;
  try {
    token = openSecret(conn.tokenCipher);
  } catch {
    throw new SyncError("This device's sync key can't be read (the app's secret changed). Disconnect and connect again.", "SYNC_KEY_UNREADABLE", 409);
  }

  const summary: SyncSummary = { pushed: 0, pulled: 0, skipped: 0 };
  let pushedUpTo = conn.pushedUpTo;
  let cursor = conn.cursor;
  try {
    // 1. Push local changes, in journal order.
    const retryLater: { entity: WireChange["entity"]; entityId: string }[] = [];
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const rows = await prisma.syncChange.findMany({
        where: { userId, origin: null, id: { gt: pushedUpTo } },
        orderBy: { id: "asc" },
        take: MAX_PUSH_CHANGES,
      });
      if (!rows.length) break;
      const changes = await journalToWire(userId, rows);
      if (changes.length) {
        const { results } = await remote(conn.serverUrl, "/api/sync/push", { method: "POST", token, body: { changes } }, (b) => {
          const p = PushResponseSchema.safeParse(b);
          return p.success ? p.data : null;
        });
        for (const r of results) {
          if (r.status === "applied") summary.pushed++;
          else if (r.status === "remap" && r.remapTo && r.remapTo !== r.entityId) {
            // The server already has this title (or list entry): use its id here too.
            const to = r.remapTo;
            await prisma
              .$transaction(async (tx) => {
                await rekey(tx, r.entity, r.entityId, to);
                if (r.entity === "UserMedia") await enqueueChildren(tx, to, userId);
              })
              .catch((error) => {
                console.error("sync remap failed:", r.entity, r.entityId, error);
                summary.skipped++;
              });
          } else if (r.status === "missing_parent") retryLater.push(r);
          else if (r.status === "rejected") summary.skipped++;
        }
      }
      pushedUpTo = rows[rows.length - 1].id;
      await prisma.syncConnection.update({ where: { userId }, data: { pushedUpTo } });
    }

    // 2. Pull the server's changes.
    const deferred: WireChange[] = [];
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const page = await remote(conn.serverUrl, `/api/sync/pull?cursor=${cursor}`, { method: "GET", token }, (b) => {
        const p = PullResponseSchema.safeParse(b);
        return p.success ? p.data : null;
      });
      const results = await applyBatch("client", userId, SERVER_ORIGIN, page.changes);
      results.forEach((r) => {
        if (r.status === "applied") summary.pulled++;
        else if (r.status === "missing_parent") {
          const change = page.changes.find((c) => c.entity === r.entity && c.entityId === r.entityId);
          if (change) deferred.push(change);
        } else if (r.status === "rejected") summary.skipped++;
      });
      cursor = page.cursor;
      await prisma.syncConnection.update({ where: { userId }, data: { cursor } });
      if (!page.more) break;
    }
    // Children that arrived before their parent (on another page) get a second try.
    if (deferred.length) {
      const retried = await applyBatch("client", userId, SERVER_ORIGIN, deferred);
      summary.pulled += retried.filter((r) => r.status === "applied").length;
      summary.skipped += retried.filter((r) => r.status !== "applied" && r.status !== "ignored").length;
    }

    // 3. What the server couldn't place yet goes again next time.
    if (retryLater.length) {
      await prisma.$transaction(async (tx) => {
        for (const r of retryLater) await enqueueLocal(tx, r.entity, r.entityId, userId);
      });
    }

    await compactJournal(userId);
    await prisma.syncConnection.update({ where: { userId }, data: { lastSyncAt: new Date(), lastError: null } });
    return summary;
  } catch (error) {
    const message = error instanceof SyncError ? error.message : "Sync stopped partway. It will pick up from here next time.";
    if (!(error instanceof SyncError)) console.error("sync error:", error);
    await prisma.syncConnection.updateMany({ where: { userId }, data: { lastError: message } });
    throw error instanceof SyncError ? error : new SyncError(message, "SYNC_FAILED", 500);
  }
}
