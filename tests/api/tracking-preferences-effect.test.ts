import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { parseTrackingPreferences, sessionHours } from "@/lib/db/tracking-preferences";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { POST as createSession } from "@/app/api/sessions/route";
import { POST as sendHeartbeat } from "@/app/api/sessions/heartbeat/route";

function json(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function setPrefs(userId: string, prefs: { enabled: boolean; autoAccumulateGameHours: boolean }) {
  await prisma.user.update({
    where: { id: userId },
    data: { trackingPreferences: JSON.stringify(prefs) },
  });
}

/** Starts a session, gives it `seconds` of tracked time, then ends it with `eventType`. */
async function runSession(userMediaId: string, seconds: number, eventType: "STOP" | "DISCARD") {
  const startRes = await createSession(
    json("http://localhost/api/sessions", { userMediaId, sourceType: "web" })
  );
  expect(startRes.status).toBe(201);
  const { session } = await startRes.json();
  await prisma.activitySession.update({
    where: { id: session.id },
    data: { activeSeconds: seconds },
  });
  const res = await sendHeartbeat(
    json("http://localhost/api/sessions/heartbeat", {
      sessionId: session.id,
      userMediaId,
      sequenceNumber: 1,
      clientNonce: `nonce-${session.id}`,
      timestamp: new Date().toISOString(),
      durationSeconds: 0,
      eventType,
    })
  );
  expect(res.status).toBe(200);
  return res.json();
}

describe("Tracking preferences take effect", () => {
  let user: { id: string };
  let game: { id: string };
  let anime: { id: string };

  beforeAll(async () => {
    const ts = Date.now();
    user = await prisma.user.create({ data: { email: `prefs_${ts}@test.local` } });
    game = await prisma.userMedia.create({
      data: { userId: user.id, mediaType: "game", title: "Hades", status: "in_progress", hoursPlayed: 2 },
    });
    anime = await prisma.userMedia.create({
      data: { userId: user.id, mediaType: "anime", title: "Frieren", status: "in_progress" },
    });
  });

  afterAll(async () => {
    await prisma.activityEvent.deleteMany({ where: { userId: user.id } });
    await prisma.activitySession.deleteMany({ where: { userId: user.id } });
    await prisma.userMedia.deleteMany({ where: { userId: user.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  });

  beforeEach(async () => {
    currentMockUserId = user.id;
    await prisma.userMedia.update({ where: { id: game.id }, data: { hoursPlayed: 2 } });
  });

  describe("Session Tracking Enabled", () => {
    it("refuses to start a timed session when tracking is off", async () => {
      await setPrefs(user.id, { enabled: false, autoAccumulateGameHours: false });
      const res = await createSession(
        json("http://localhost/api/sessions", { userMediaId: anime.id, sourceType: "web" })
      );
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe("TRACKING_DISABLED");
      expect(await prisma.activitySession.count({ where: { userId: user.id, status: "active" } })).toBe(0);
    });

    it("still allows manual sessions when tracking is off", async () => {
      await setPrefs(user.id, { enabled: false, autoAccumulateGameHours: false });
      const end = new Date();
      const start = new Date(end.getTime() - 30 * 60 * 1000);
      const res = await createSession(
        json("http://localhost/api/sessions", {
          userMediaId: anime.id,
          sourceType: "manual",
          startedAt: start.toISOString(),
          endedAt: end.toISOString(),
          activeSeconds: 1800,
        })
      );
      expect(res.status).toBe(201);
    });

    it("still returns 404 for another user's media before checking the switch", async () => {
      await setPrefs(user.id, { enabled: false, autoAccumulateGameHours: false });
      const other = await prisma.user.create({ data: { email: `prefs_other_${Date.now()}@test.local` } });
      const theirs = await prisma.userMedia.create({
        data: { userId: other.id, mediaType: "game", title: "Theirs", status: "in_progress" },
      });
      try {
        const res = await createSession(
          json("http://localhost/api/sessions", { userMediaId: theirs.id, sourceType: "web" })
        );
        expect(res.status).toBe(404);
      } finally {
        await prisma.userMedia.delete({ where: { id: theirs.id } });
        await prisma.user.delete({ where: { id: other.id } });
      }
    });
  });

  describe("Auto-accumulate Game Hours", () => {
    it("adds a stopped game session's time to hoursPlayed when on", async () => {
      await setPrefs(user.id, { enabled: true, autoAccumulateGameHours: true });
      const data = await runSession(game.id, 5400, "STOP");
      expect(data.status).toBe("completed");
      expect(data.hoursAdded).toBe(1.5);
      expect(data.hoursPlayed).toBe(3.5);
      const row = await prisma.userMedia.findUnique({ where: { id: game.id } });
      expect(row?.hoursPlayed).toBe(3.5);
    });

    it("leaves hoursPlayed alone when off", async () => {
      await setPrefs(user.id, { enabled: true, autoAccumulateGameHours: false });
      const data = await runSession(game.id, 5400, "STOP");
      expect(data.hoursAdded).toBeUndefined();
      const row = await prisma.userMedia.findUnique({ where: { id: game.id } });
      expect(row?.hoursPlayed).toBe(2);
    });

    it("does not add hours for a discarded session", async () => {
      await setPrefs(user.id, { enabled: true, autoAccumulateGameHours: true });
      const data = await runSession(game.id, 5400, "DISCARD");
      expect(data.hoursAdded).toBeUndefined();
      const row = await prisma.userMedia.findUnique({ where: { id: game.id } });
      expect(row?.hoursPlayed).toBe(2);
    });

    it("only applies to games", async () => {
      await setPrefs(user.id, { enabled: true, autoAccumulateGameHours: true });
      const data = await runSession(anime.id, 5400, "STOP");
      expect(data.hoursAdded).toBeUndefined();
      const row = await prisma.userMedia.findUnique({ where: { id: anime.id } });
      expect(row?.hoursPlayed ?? null).toBeNull();
    });
  });

  describe("helpers", () => {
    it("falls back to defaults for missing or corrupt preferences", () => {
      expect(parseTrackingPreferences(null)).toEqual({ enabled: true, autoAccumulateGameHours: false });
      expect(parseTrackingPreferences("{not json")).toEqual({ enabled: true, autoAccumulateGameHours: false });
      expect(parseTrackingPreferences('{"enabled":"yes"}')).toEqual({ enabled: true, autoAccumulateGameHours: false });
      expect(parseTrackingPreferences('{"autoAccumulateGameHours":true}')).toEqual({
        enabled: true,
        autoAccumulateGameHours: true,
      });
    });

    it("rounds session hours to hundredths", () => {
      expect(sessionHours(5400)).toBe(1.5);
      expect(sessionHours(60)).toBe(0.02);
      expect(sessionHours(0)).toBe(0);
      expect(sessionHours(-5)).toBe(0);
    });
  });
});
