import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { POST as createDevice } from "@/app/api/devices/route";
import { POST as pair } from "@/app/api/devices/pair/route";
import { POST as syncOffline } from "@/app/api/sessions/offline/route";
import { POST as heartbeat } from "@/app/api/sessions/heartbeat/route";

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

describe("POST /api/sessions/offline", () => {
  const stamp = Date.now();
  let alice: { id: string };
  let bob: { id: string };
  let aliceGame: { id: string };
  let aliceSource: { id: string };
  let bobShow: { id: string };
  let extToken = "";
  let mobileToken = "";

  beforeAll(async () => {
    alice = await prisma.user.create({
      data: {
        email: `alice_offline_${stamp}@test.local`,
        trackingPreferences: JSON.stringify({ enabled: true, autoAccumulateGameHours: true }),
      },
    });
    bob = await prisma.user.create({ data: { email: `bob_offline_${stamp}@test.local` } });
    aliceGame = await prisma.userMedia.create({
      data: { userId: alice.id, mediaType: "game", title: "Hades", status: "in_progress", hoursPlayed: 1 },
    });
    aliceSource = await prisma.mediaSource.create({
      data: {
        userMediaId: aliceGame.id,
        name: "Browser Play",
        url: "https://play.example.com/hades",
        normalizedDomain: "play.example.com",
        sourceType: "game",
      },
    });
    bobShow = await prisma.userMedia.create({
      data: { userId: bob.id, mediaType: "tv", title: "Bob Show", status: "in_progress" },
    });

    currentMockUserId = alice.id;
    const extRes = await createDevice(new Request("http://localhost/api/devices", json({ kind: "extension" })));
    const { pairingCode: extCode } = await extRes.json();
    const mobRes = await createDevice(new Request("http://localhost/api/devices", json({ kind: "mobile" })));
    const { pairingCode: mobCode } = await mobRes.json();
    currentMockUserId = null;

    extToken = (
      await (await pair(new Request("http://localhost/api/devices/pair", json({ code: extCode })))).json()
    ).token;
    mobileToken = (
      await (await pair(new Request("http://localhost/api/devices/pair", json({ code: mobCode })))).json()
    ).token;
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

  it("enforces authentication, token kind, and tenant isolation", async () => {
    const now = Date.now();
    const valid = {
      clientSessionId: `c1_${stamp}`,
      userMediaId: aliceGame.id,
      sourceId: aliceSource.id,
      startedAt: new Date(now - 60_000).toISOString(),
      endedAt: new Date(now).toISOString(),
      activeSeconds: 60,
      status: "completed",
    };

    expect((await syncOffline(new Request("http://localhost/api/sessions/offline", json(valid)))).status).toBe(401);
    expect(
      (
        await syncOffline(
          new Request(
            "http://localhost/api/sessions/offline",
            json(valid, { Authorization: `Bearer ${mobileToken}` })
          )
        )
      ).status
    ).toBe(401);
    expect(
      (
        await syncOffline(
          new Request(
            "http://localhost/api/sessions/offline",
            json({ ...valid, userMediaId: bobShow.id, sourceId: null }, { Authorization: `Bearer ${extToken}` })
          )
        )
      ).status
    ).toBe(404);
  });

  it("validates bounds and prevents inflated activeSeconds", async () => {
    const now = Date.now();
    const res = await syncOffline(
      new Request(
        "http://localhost/api/sessions/offline",
        json(
          {
            clientSessionId: `bad_${stamp}`,
            userMediaId: aliceGame.id,
            startedAt: new Date(now - 30_000).toISOString(),
            endedAt: new Date(now).toISOString(),
            activeSeconds: 600,
            status: "completed",
          },
          { Authorization: `Bearer ${extToken}` }
        )
      )
    );
    expect(res.status).toBe(400);
  });

  it("creates completed offline sessions idempotently and accumulates game hours once", async () => {
    const now = Date.now();
    const payload = {
      clientSessionId: `idem_${stamp}`,
      userMediaId: aliceGame.id,
      sourceId: aliceSource.id,
      startedAt: new Date(now - 1800_000).toISOString(),
      endedAt: new Date(now).toISOString(),
      activeSeconds: 1800,
      status: "completed",
      closeReason: "user_stop",
    };

    const first = await syncOffline(
      new Request(
        "http://localhost/api/sessions/offline",
        json(payload, { Authorization: `Bearer ${extToken}` })
      )
    );
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    expect(firstBody.deduplicated).toBe(false);
    expect(firstBody.hoursAdded).toBe(0.5);
    expect(firstBody.hoursPlayed).toBe(1.5);

    const retry = await syncOffline(
      new Request(
        "http://localhost/api/sessions/offline",
        json(payload, { Authorization: `Bearer ${extToken}` })
      )
    );
    expect(retry.status).toBe(200);
    const retryBody = await retry.json();
    expect(retryBody.deduplicated).toBe(true);
    expect(retryBody.session.id).toBe(firstBody.session.id);

    const game = await prisma.userMedia.findUniqueOrThrow({ where: { id: aliceGame.id } });
    expect(game.hoursPlayed).toBe(1.5);
  });

  it("promotes an ongoing offline session into a live session accepting heartbeats", async () => {
    const now = Date.now();
    const res = await syncOffline(
      new Request(
        "http://localhost/api/sessions/offline",
        json(
          {
            clientSessionId: `handoff_${stamp}`,
            userMediaId: aliceGame.id,
            sourceId: aliceSource.id,
            startedAt: new Date(now - 30_000).toISOString(),
            endedAt: new Date(now).toISOString(),
            activeSeconds: 30,
            status: "active",
          },
          { Authorization: `Bearer ${extToken}` }
        )
      )
    );
    expect(res.status).toBe(201);
    const { session } = await res.json();
    expect(session.status).toBe("active");
    expect(session.activeSeconds).toBe(30);

    const hb = await heartbeat(
      new Request(
        "http://localhost/api/sessions/heartbeat",
        json(
          {
            sessionId: session.id,
            userMediaId: aliceGame.id,
            sequenceNumber: 1,
            clientNonce: `hb_${stamp}`,
            timestamp: new Date(now + 15_000).toISOString(),
            durationSeconds: 15,
            isFocused: true,
            eventType: "HEARTBEAT",
          },
          { Authorization: `Bearer ${extToken}` }
        )
      )
    );
    expect(hb.status).toBe(200);
    const hbBody = await hb.json();
    expect(hbBody.activeSeconds).toBeGreaterThanOrEqual(30);
  });
});
