import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { GET as listDevices, POST as createDevice } from "@/app/api/extension/devices/route";
import { DELETE as revokeDevice } from "@/app/api/extension/devices/[id]/route";
import { POST as pair } from "@/app/api/extension/pair/route";
import { GET as listSources } from "@/app/api/extension/sources/route";
import { POST as startSession } from "@/app/api/sessions/route";
import { POST as heartbeat } from "@/app/api/sessions/heartbeat/route";

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function newCode(): Promise<string> {
  const res = await createDevice(new Request("http://localhost/api/extension/devices", json({ name: "Laptop Chrome" })));
  expect(res.status).toBe(201);
  return (await res.json()).pairingCode;
}

async function pairWith(code: string, name = "Chrome") {
  return pair(new Request("http://localhost/api/extension/pair", json({ code, name })));
}

describe("Browser extension pairing and scoped tokens", () => {
  const stamp = Date.now();
  let alice: { id: string };
  let bob: { id: string };
  let aliceMedia: { id: string };
  let aliceSource: { id: string };
  let bobMedia: { id: string };
  let token = "";
  let deviceId = "";

  beforeAll(async () => {
    alice = await prisma.user.create({ data: { email: `alice_ext_dev_${stamp}@test.local` } });
    bob = await prisma.user.create({ data: { email: `bob_ext_dev_${stamp}@test.local` } });
    aliceMedia = await prisma.userMedia.create({ data: { userId: alice.id, mediaType: "tv", title: "Dark", status: "in_progress" } });
    aliceSource = await prisma.mediaSource.create({
      data: { userMediaId: aliceMedia.id, name: "Netflix", url: "https://www.netflix.com/title/80100172", normalizedDomain: "netflix.com", sourceType: "stream" },
    });
    // Catalogue links and shops are not tracked; neither are dropped titles.
    await prisma.mediaSource.create({
      data: { userMediaId: aliceMedia.id, name: "Letterboxd", url: "https://letterboxd.com/film/x/", normalizedDomain: "letterboxd.com", sourceType: "web" },
    });
    const dropped = await prisma.userMedia.create({ data: { userId: alice.id, mediaType: "tv", title: "Dropped", status: "dropped" } });
    await prisma.mediaSource.create({
      data: { userMediaId: dropped.id, name: "Hulu", url: "https://www.hulu.com/x", normalizedDomain: "hulu.com", sourceType: "stream" },
    });
    bobMedia = await prisma.userMedia.create({ data: { userId: bob.id, mediaType: "tv", title: "Bob's Show" } });
    await prisma.mediaSource.create({
      data: { userMediaId: bobMedia.id, name: "Max", url: "https://play.max.com/x", normalizedDomain: "play.max.com", sourceType: "stream" },
    });
  });

  afterAll(async () => {
    const ids = [alice.id, bob.id];
    await prisma.activityEvent.deleteMany({ where: { userId: { in: ids } } });
    await prisma.activitySession.deleteMany({ where: { userId: { in: ids } } });
    await prisma.mediaSource.deleteMany({ where: { userMedia: { userId: { in: ids } } } });
    await prisma.userMedia.deleteMany({ where: { userId: { in: ids } } });
    await prisma.device.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  });

  it("needs a signed-in user to create a pairing code", async () => {
    currentMockUserId = null;
    const res = await createDevice(new Request("http://localhost/api/extension/devices", json({})));
    expect(res.status).toBe(401);
  });

  it("rejects wrong codes and stores only hashes", async () => {
    currentMockUserId = alice.id;
    const code = await newCode();
    expect((await pairWith("ZZZZ-ZZZZ")).status).toBe(400);
    expect((await pairWith("not a code")).status).toBe(400);
    const row = await prisma.device.findFirstOrThrow({ where: { userId: alice.id, pairedAt: null } });
    expect(JSON.stringify(row)).not.toContain(code);
    expect(row.pairingCodeHash).toHaveLength(64);
  });

  it("exchanges a code for a token once", async () => {
    currentMockUserId = alice.id;
    const code = await newCode();
    currentMockUserId = null; // the extension has no cookie
    const res = await pairWith(code.toLowerCase(), "Work laptop");
    expect(res.status).toBe(201);
    const body = await res.json();
    token = body.token;
    deviceId = body.device.id;
    expect(token).toMatch(/^mlk_/);
    expect((await pairWith(code)).status).toBe(400);
    const row = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    expect(row).toMatchObject({ name: "Work laptop", pairingCodeHash: null });
    expect(row.tokenHash).not.toBe(token);
  });

  it("refuses expired codes", async () => {
    currentMockUserId = alice.id;
    const code = await newCode();
    await prisma.device.updateMany({ where: { userId: alice.id, pairedAt: null }, data: { pairingExpiresAt: new Date(Date.now() - 1000) } });
    expect((await pairWith(code)).status).toBe(400);
  });

  it("lists only the user's own devices", async () => {
    currentMockUserId = bob.id;
    expect((await (await listDevices()).json()).devices).toEqual([]);
    currentMockUserId = alice.id;
    const devices = (await (await listDevices()).json()).devices;
    expect(devices.filter((d: { pending: boolean }) => !d.pending).map((d: { name: string }) => d.name)).toEqual(["Work laptop"]);
    expect(JSON.stringify(devices)).not.toMatch(/tokenHash|pairingCodeHash/);
  });

  it("gives the token the user's trackable sites and nothing else", async () => {
    currentMockUserId = null;
    const res = await listSources(new Request("http://localhost/api/extension/sources", { headers: bearer(token) }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tracking).toEqual({ enabled: true });
    expect(body.sources).toEqual([
      expect.objectContaining({ sourceId: aliceSource.id, userMediaId: aliceMedia.id, domain: "netflix.com", title: "Dark" }),
    ]);
  });

  it("starts extension sessions and resumes instead of duplicating", async () => {
    currentMockUserId = null;
    const start = () =>
      startSession(new Request("http://localhost/api/sessions", json({ userMediaId: aliceMedia.id, sourceId: aliceSource.id, sourceType: "web" }, bearer(token))));
    const first = await start();
    expect(first.status).toBe(201);
    const session = (await first.json()).session;
    expect(session.sourceType).toBe("extension");

    const beat = await heartbeat(
      new Request(
        "http://localhost/api/sessions/heartbeat",
        json(
          { sessionId: session.id, userMediaId: aliceMedia.id, sequenceNumber: 1, clientNonce: "n1", timestamp: new Date().toISOString(), durationSeconds: 15, eventType: "HEARTBEAT" },
          bearer(token)
        )
      )
    );
    expect(beat.status).toBe(200);

    // The extension restarted and lost its state: it gets the same session back.
    const again = await start();
    expect(again.status).toBe(200);
    const resumed = await again.json();
    expect(resumed).toMatchObject({ resumed: true, session: { id: session.id, lastSequenceNumber: 1 } });
    expect(await prisma.activitySession.count({ where: { userId: alice.id } })).toBe(1);
  });

  it("can't touch another user's titles or log manual sessions", async () => {
    currentMockUserId = null;
    const other = await startSession(new Request("http://localhost/api/sessions", json({ userMediaId: bobMedia.id }, bearer(token))));
    expect(other.status).toBe(404);
    const manual = await startSession(
      new Request(
        "http://localhost/api/sessions",
        json({ userMediaId: aliceMedia.id, sourceType: "manual", startedAt: "2026-01-01T10:00:00Z", endedAt: "2026-01-01T11:00:00Z", activeSeconds: 600 }, bearer(token))
      )
    );
    expect(manual.status).toBe(403);
  });

  it("never falls back to the browser's sign-in when a token is bad", async () => {
    currentMockUserId = alice.id; // signed in, but the request carries a bogus token
    const res = await listSources(new Request("http://localhost/api/extension/sources", { headers: bearer("mlk_" + "x".repeat(43)) }));
    expect(res.status).toBe(401);
  });

  it("stops working as soon as it is revoked, and only its owner can revoke it", async () => {
    currentMockUserId = bob.id;
    const params = { params: Promise.resolve({ id: deviceId }) };
    expect((await revokeDevice(new Request("http://localhost", { method: "DELETE" }), params)).status).toBe(404);
    currentMockUserId = alice.id;
    expect((await revokeDevice(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve({ id: deviceId }) })).status).toBe(200);

    currentMockUserId = null;
    const res = await listSources(new Request("http://localhost/api/extension/sources", { headers: bearer(token) }));
    expect(res.status).toBe(401);
    const start = await startSession(new Request("http://localhost/api/sessions", json({ userMediaId: aliceMedia.id }, bearer(token))));
    expect(start.status).toBe(401);
  });
});
