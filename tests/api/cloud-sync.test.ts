/**
 * Cloud sync end to end with two real databases: the test database plays the
 * sync server, a second SQLite file plays another Media Locker (the client).
 * Every fetch the client makes is routed to the server's route handlers.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

const { state } = vi.hoisted(() => ({
  state: { active: null as unknown as PrismaClient, userId: null as string | null },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: new Proxy(
    {},
    {
      get(_t, key) {
        const target = state.active as unknown as Record<PropertyKey, unknown>;
        const value = target[key];
        return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    }
  ),
}));
vi.mock("next-auth", () => ({
  default: vi.fn(() => ({ auth: vi.fn((fn: unknown) => fn) })),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => state.userId),
  getOrCreateUserId: vi.fn(async () => state.userId),
}));

import { POST as createDevice } from "@/app/api/devices/route";
import { POST as pairDevice } from "@/app/api/devices/pair/route";
import { DELETE as revokeDevice } from "@/app/api/devices/[id]/route";
import { GET as listSources } from "@/app/api/extension/sources/route";
import { POST as push } from "@/app/api/sync/push/route";
import { GET as pull } from "@/app/api/sync/pull/route";
import { POST as selfDisconnect } from "@/app/api/sync/disconnect/route";
import { GET as getConfig, POST as connect, DELETE as disconnect } from "@/app/api/sync/config/route";
import { POST as runNow } from "@/app/api/sync/run/route";
import { handleProxyRequest } from "@/proxy";

const SERVER = "http://localhost:4100";
const server = new PrismaClient();
let client: PrismaClient;
let clientDir = "";

function migratedCopy(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = require("node:sqlite");
  clientDir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-sync-client-"));
  const file = path.join(clientDir, "client.db");
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON");
  const dir = path.resolve(__dirname, "../../prisma/migrations");
  for (const name of fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    db.exec(fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8"));
  }
  db.close();
  return `file:${file.replace(/\\/g, "/")}`;
}

/** Runs `fn` as one side: its database and its signed-in user. */
async function as<T>(db: PrismaClient, userId: string | null, fn: () => Promise<T>): Promise<T> {
  const prev = { ...state };
  state.active = db;
  state.userId = userId;
  try {
    return await fn();
  } finally {
    state.active = prev.active;
    state.userId = prev.userId;
  }
}

const serverRoutes: Record<string, Record<string, (req: Request) => Promise<Response>>> = {
  "/api/devices/pair": { POST: pairDevice },
  "/api/sync/push": { POST: push },
  "/api/sync/pull": { GET: pull },
  "/api/sync/disconnect": { POST: selfDisconnect },
  "/api/extension/sources": { GET: listSources },
};
let serverOnline = true;

async function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  if (!serverOnline) throw new TypeError("fetch failed");
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.origin !== SERVER) throw new TypeError("fetch failed");
  const handler = serverRoutes[url.pathname]?.[req.method];
  if (!handler) return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  // The proxy runs first on the real server, with no sign-in cookie.
  const gate = handleProxyRequest({ auth: null, nextUrl: { pathname: url.pathname, origin: SERVER }, url: req.url, headers: req.headers });
  if (gate.status === 401) return gate;
  return as(server, null, () => handler(req));
}

const body = (b: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(b),
});

async function serverCode(serverUserId: string, kind: "sync" | "extension" = "sync"): Promise<string> {
  return as(server, serverUserId, async () => {
    const res = await createDevice(new Request(`${SERVER}/api/devices`, body({ kind })));
    expect(res.status).toBe(201);
    return (await res.json()).pairingCode as string;
  });
}

async function syncClient(clientUserId: string) {
  return as(client, clientUserId, async () => {
    const res = await runNow();
    return { status: res.status, body: await res.json() };
  });
}

describe("Cloud sync between two Media Lockers", () => {
  const stamp = Date.now();
  let sUser: { id: string };
  let sOther: { id: string };
  let cUser: { id: string };
  const ids = {} as Record<string, string>;

  beforeAll(async () => {
    vi.stubGlobal("fetch", fakeFetch);
    client = new PrismaClient({ datasourceUrl: migratedCopy() });
    state.active = server;

    sUser = await server.user.create({ data: { email: `sync_server_${stamp}@test.local` } });
    sOther = await server.user.create({ data: { email: `sync_other_${stamp}@test.local` } });
    cUser = await client.user.create({ data: { email: `sync_server_${stamp}@test.local` } });

    // Server: Dune (catalogue title), a list containing it, and a finished session.
    const sDune = await server.userMedia.create({
      data: { userId: sUser.id, mediaType: "movie", title: "Dune", externalId: "tmdb-438631", externalSource: "tmdb", status: "completed", updatedAt: new Date("2026-01-01T00:00:00Z") },
    });
    ids.sDune = sDune.id;
    const list = await server.collection.create({ data: { userId: sUser.id, name: "Sci-fi" } });
    ids.list = list.id;
    await server.collectionItem.create({ data: { collectionId: list.id, userMediaId: sDune.id, order: 0 } });
    const session = await server.activitySession.create({
      data: { userId: sUser.id, userMediaId: sDune.id, startedAt: new Date("2026-01-02T20:00:00Z"), endedAt: new Date("2026-01-02T22:00:00Z"), activeSeconds: 7200, status: "completed", closeReason: "user_stop", sourceType: "manual", isManual: true },
    });
    ids.session = session.id;
    ids.otherMedia = (await server.userMedia.create({ data: { userId: sOther.id, mediaType: "book", title: "Not yours" } })).id;

    // Client: the same Dune under its own id (rated later), a title the server
    // doesn't have with a link, and a session still running.
    const cDune = await client.userMedia.create({
      data: { userId: cUser.id, mediaType: "movie", title: "Dune", externalId: "tmdb-438631", externalSource: "tmdb", status: "completed", rating: 9, updatedAt: new Date("2026-02-01T00:00:00Z") },
    });
    ids.cDune = cDune.id;
    const arrival = await client.userMedia.create({ data: { userId: cUser.id, mediaType: "movie", title: "Arrival", status: "plan_to_consume" } });
    ids.arrival = arrival.id;
    ids.arrivalLink = (
      await client.mediaSource.create({
        data: { userMediaId: arrival.id, name: "Prime Video", url: "https://www.primevideo.com/detail/x", normalizedDomain: "primevideo.com", sourceType: "stream" },
      })
    ).id;
    ids.duneLink = (
      await client.mediaSource.create({
        data: { userMediaId: cDune.id, name: "Max", url: "https://play.max.com/movie/x", normalizedDomain: "max.com", sourceType: "stream" },
      })
    ).id;
    ids.running = (await client.activitySession.create({ data: { userId: cUser.id, userMediaId: arrival.id, startedAt: new Date(), status: "active" } })).id;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await client.$disconnect();
    await server.$disconnect();
    fs.rmSync(clientDir, { recursive: true, force: true });
  });

  it("requires sign-in for the settings endpoints and https for remote servers", async () => {
    const res = await as(client, null, () => getConfig());
    expect(res.status).toBe(401);
    const bad = await as(client, cUser.id, () =>
      connect(new Request("http://localhost/api/sync/config", body({ serverUrl: "http://example.com", code: "ABCD-EFGH" })))
    );
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("INVALID_SERVER_URL");
  });

  it("won't connect with an extension code", async () => {
    const code = await serverCode(sUser.id, "extension");
    const res = await as(client, cUser.id, () => connect(new Request("http://localhost/api/sync/config", body({ serverUrl: SERVER, code }))));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("WRONG_DEVICE_KIND");
    expect(await client.syncConnection.count()).toBe(0);
  });

  it("connects, merges both libraries and keeps one id per title", async () => {
    const code = await serverCode(sUser.id);
    const res = await as(client, cUser.id, () =>
      connect(new Request("http://localhost/api/sync/config", body({ serverUrl: SERVER, code, name: "Work laptop" })))
    );
    expect(res.status).toBe(201);
    const status = await res.json();
    expect(status).toMatchObject({ connected: true, serverUrl: SERVER, deviceName: "Work laptop" });
    // The token is stored sealed, never as-is.
    const conn = await client.syncConnection.findUniqueOrThrow({ where: { userId: cUser.id } });
    expect(conn.tokenCipher.startsWith("v1.")).toBe(true);
    expect(conn.tokenCipher).not.toContain("mlk_");

    const first = await syncClient(cUser.id);
    expect(first.status).toBe(200);

    // Dune: one row, the server's id, the newer rating (from the client).
    const clientDune = await client.userMedia.findMany({ where: { userId: cUser.id, externalId: "tmdb-438631" } });
    expect(clientDune.map((m) => m.id)).toEqual([ids.sDune]);
    const serverDune = await server.userMedia.findUniqueOrThrow({ where: { id: ids.sDune } });
    expect(serverDune.rating).toBe(9);
    // Its link followed the new id and reached the server.
    expect((await client.mediaSource.findUniqueOrThrow({ where: { id: ids.duneLink } })).userMediaId).toBe(ids.sDune);
    expect((await server.mediaSource.findUniqueOrThrow({ where: { id: ids.duneLink } })).userMediaId).toBe(ids.sDune);

    // Arrival and its link went up with the same ids; the running session did not.
    expect((await server.userMedia.findUniqueOrThrow({ where: { id: ids.arrival } })).userId).toBe(sUser.id);
    expect(await server.mediaSource.count({ where: { id: ids.arrivalLink } })).toBe(1);
    expect(await server.activitySession.count({ where: { id: ids.running } })).toBe(0);

    // The server's list, list entry and finished session came down.
    expect((await client.collection.findUniqueOrThrow({ where: { id: ids.list } })).userId).toBe(cUser.id);
    expect(await client.collectionItem.count({ where: { collectionId: ids.list, userMediaId: ids.sDune } })).toBe(1);
    const session = await client.activitySession.findUniqueOrThrow({ where: { id: ids.session } });
    expect(session).toMatchObject({ userId: cUser.id, userMediaId: ids.sDune, activeSeconds: 7200, status: "completed" });

    // A second run has nothing to do.
    const again = await syncClient(cUser.id);
    expect(again.body.summary).toEqual({ pushed: 0, pulled: 0, skipped: 0 });
    expect(again.body.status).toMatchObject({ lastError: null, pending: 0 });
  });

  it("last writer wins in both directions", async () => {
    await client.userMedia.update({ where: { id: ids.arrival }, data: { status: "in_progress", updatedAt: new Date("2027-03-01T00:00:00Z") } });
    await syncClient(cUser.id);
    expect((await server.userMedia.findUniqueOrThrow({ where: { id: ids.arrival } })).status).toBe("in_progress");

    await server.userMedia.update({ where: { id: ids.arrival }, data: { status: "completed", rating: 8, updatedAt: new Date("2027-03-02T00:00:00Z") } });
    await syncClient(cUser.id);
    expect(await client.userMedia.findUniqueOrThrow({ where: { id: ids.arrival } })).toMatchObject({ status: "completed", rating: 8 });

    // An older edit arriving late changes nothing.
    const token = await pairedToken();
    const stale = await sendPush(token, [
      { entity: "UserMedia", entityId: ids.arrival, op: "upsert", changedAt: "2027-02-15T00:00:00.000Z", data: { ...(await wireOf(ids.arrival)), status: "dropped", updatedAt: "2027-02-15T00:00:00.000Z" } },
    ]);
    expect(stale.results[0].status).toBe("ignored");
    expect((await server.userMedia.findUniqueOrThrow({ where: { id: ids.arrival } })).status).toBe("completed");
  });

  it("deletes travel as tombstones and an older edit can't bring a row back", async () => {
    await server.userMedia.delete({ where: { id: ids.arrival } });
    await syncClient(cUser.id);
    expect(await client.userMedia.count({ where: { id: ids.arrival } })).toBe(0);
    expect(await client.mediaSource.count({ where: { id: ids.arrivalLink } })).toBe(0);

    const token = await pairedToken();
    const zombie = await sendPush(token, [
      { entity: "UserMedia", entityId: ids.arrival, op: "upsert", changedAt: "2026-03-01T00:00:00.000Z", data: { ...(await wireOf(ids.sDune)), externalId: null, title: "Arrival", updatedAt: "2026-03-01T00:00:00.000Z" } },
    ]);
    expect(zombie.results[0]).toMatchObject({ status: "ignored", reason: "Deleted" });
    expect(await server.userMedia.count({ where: { id: ids.arrival } })).toBe(0);

    // A delete from the client reaches the server.
    await client.collectionItem.deleteMany({ where: { collectionId: ids.list } });
    await syncClient(cUser.id);
    expect(await server.collectionItem.count({ where: { collectionId: ids.list } })).toBe(0);
  });

  it("keeps accounts apart", async () => {
    const token = await pairedToken();
    const res = await sendPush(token, [
      // Someone else's title, by id.
      { entity: "UserMedia", entityId: ids.otherMedia, op: "upsert", changedAt: "2027-01-01T00:00:00.000Z", data: { ...(await wireOf(ids.sDune)), externalId: null, title: "Mine now", updatedAt: "2027-01-01T00:00:00.000Z" } },
      { entity: "UserMedia", entityId: ids.otherMedia, op: "delete", changedAt: "2027-01-02T00:00:00.000Z" },
      // A link hung on someone else's title.
      { entity: "MediaSource", entityId: "clsyncforeignlink0000001", op: "upsert", changedAt: "2027-01-01T00:00:00.000Z", data: { userMediaId: ids.otherMedia, name: "X", url: "https://x.example/", normalizedDomain: "x.example", sourceType: "web", createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z" } },
    ]);
    const statuses = res.results.map((r: { status: string }) => r.status);
    expect(statuses).toContain("rejected");
    expect(statuses).toContain("missing_parent");
    expect(await server.userMedia.findUniqueOrThrow({ where: { id: ids.otherMedia } })).toMatchObject({ userId: sOther.id, title: "Not yours" });
    expect(await server.mediaSource.count({ where: { id: "clsyncforeignlink0000001" } })).toBe(0);

    // Pulls only ever contain this account's rows.
    const page = await as(server, null, async () => (await pull(new Request(`${SERVER}/api/sync/pull?cursor=0`, { headers: { Authorization: `Bearer ${token}` } }))).json());
    expect(page.changes.some((c: { entityId: string }) => c.entityId === ids.otherMedia)).toBe(false);
  });

  it("scopes tokens by kind and rejects bad payloads", async () => {
    const syncToken = await pairedToken();
    const extCode = await serverCode(sUser.id, "extension");
    const ext = await as(server, null, async () => (await pairDevice(new Request(`${SERVER}/api/devices/pair`, body({ code: extCode })))).json());
    const asExt = await as(server, null, () => pull(new Request(`${SERVER}/api/sync/pull`, { headers: { Authorization: `Bearer ${ext.token}` } })));
    expect(asExt.status).toBe(401);
    const asSync = await as(server, null, () => listSources(new Request(`${SERVER}/api/extension/sources`, { headers: { Authorization: `Bearer ${syncToken}` } })));
    expect(asSync.status).toBe(401);

    const bad = await as(server, null, () =>
      push(new Request(`${SERVER}/api/sync/push`, body({ changes: [{ entity: "User", entityId: "x", op: "upsert", changedAt: "now" }] }, { Authorization: `Bearer ${syncToken}` })))
    );
    expect(bad.status).toBe(400);
    const invalid = await sendPush(syncToken, [
      { entity: "UserMedia", entityId: "clsyncinvalid00000000001", op: "upsert", changedAt: "2027-01-01T00:00:00.000Z", data: { title: "" } },
    ]);
    expect(invalid.results[0]).toMatchObject({ status: "rejected", reason: "Invalid data" });

    expect(handleProxyRequest({ auth: null, nextUrl: { pathname: "/api/sync/push", origin: SERVER }, url: `${SERVER}/api/sync/push`, headers: new Headers({ Authorization: `Bearer ${syncToken}` }) }).status).toBe(200);
    expect(handleProxyRequest({ auth: null, nextUrl: { pathname: "/api/sync/config", origin: SERVER }, url: `${SERVER}/api/sync/config`, headers: new Headers({ Authorization: `Bearer ${syncToken}` }) }).status).toBe(401);
  });

  it("records an offline server as the last error and catches up later", async () => {
    await client.userMedia.update({ where: { id: ids.sDune }, data: { review: "Better the second time", updatedAt: new Date("2026-04-01T00:00:00Z") } });
    serverOnline = false;
    const offline = await syncClient(cUser.id);
    expect(offline.status).toBe(502);
    expect((await as(client, cUser.id, async () => (await getConfig()).json())).lastError).toMatch(/Can't reach/);
    serverOnline = true;
    const back = await syncClient(cUser.id);
    expect(back.status).toBe(200);
    expect((await server.userMedia.findUniqueOrThrow({ where: { id: ids.sDune } })).review).toBe("Better the second time");
  });

  it("revoking on the server stops the device; disconnecting here revokes it there", async () => {
    const conn = await client.syncConnection.findUniqueOrThrow({ where: { userId: cUser.id } });
    await as(server, sUser.id, () => revokeDevice(new Request(`${SERVER}/api/devices/${conn.deviceId}`, { method: "DELETE" }), { params: Promise.resolve({ id: conn.deviceId }) }));
    const res = await syncClient(cUser.id);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("SYNC_REVOKED");

    // Fresh connection, then disconnect from this side.
    await as(client, cUser.id, () => disconnect());
    const code = await serverCode(sUser.id);
    await as(client, cUser.id, () => connect(new Request("http://localhost/api/sync/config", body({ serverUrl: SERVER, code }))));
    const again = await client.syncConnection.findUniqueOrThrow({ where: { userId: cUser.id } });
    const after = await as(client, cUser.id, async () => (await disconnect()).json());
    expect(after.connected).toBe(false);
    expect((await server.device.findUniqueOrThrow({ where: { id: again.deviceId } })).revokedAt).not.toBeNull();
    // Nothing in the library here was removed.
    expect(await client.userMedia.count({ where: { id: ids.sDune } })).toBe(1);
  });

  // Helpers that talk to the server directly, as a second synced device would.
  let extraToken: string | null = null;
  async function pairedToken(): Promise<string> {
    if (extraToken) return extraToken;
    const code = await serverCode(sUser.id);
    const res = await as(server, null, async () => (await pairDevice(new Request(`${SERVER}/api/devices/pair`, body({ code, name: "Phone" })))).json());
    extraToken = res.token as string;
    return extraToken;
  }
  async function sendPush(token: string, changes: unknown[]) {
    const res = await as(server, null, () => push(new Request(`${SERVER}/api/sync/push`, body({ changes }, { Authorization: `Bearer ${token}` }))));
    expect(res.status).toBe(200);
    return res.json();
  }
  async function wireOf(id: string): Promise<Record<string, unknown>> {
    const { serializeRow } = await import("@/lib/db/sync");
    const row = (await server.userMedia.findUniqueOrThrow({ where: { id } })) as unknown as Record<string, unknown> & { id: string };
    return serializeRow("UserMedia", row);
  }
});
