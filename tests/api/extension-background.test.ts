/**
 * Runs the extension's real service worker (extension/background.js) against
 * a fake `chrome` and the real API route handlers, to check the whole loop:
 * pair -> load sites -> start -> heartbeat -> pause -> revoke.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { POST as createDevice } from "@/app/api/devices/route";
import { DELETE as revokeDevice } from "@/app/api/devices/[id]/route";
import { POST as pair } from "@/app/api/devices/pair/route";
import { GET as listSources, POST as linkSource } from "@/app/api/extension/sources/route";
import { POST as startSession } from "@/app/api/sessions/route";
import { POST as heartbeat } from "@/app/api/sessions/heartbeat/route";
import { POST as syncOffline } from "@/app/api/sessions/offline/route";

type Listener = (...args: unknown[]) => unknown;
const SERVER = "http://localhost:3000";

function fakeChrome() {
  const local: Record<string, unknown> = {};
  const session: Record<string, unknown> = {};
  const listeners: Record<string, Listener[]> = {};
  const on = (name: string) => ({ addListener: (fn: Listener) => (listeners[name] ??= []).push(fn) });
  const area = (store: Record<string, unknown>) => ({
    get: async (defaults: Record<string, unknown>) => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(defaults)) out[k] = k in store ? structuredClone(store[k]) : v;
      return out;
    },
    set: async (patch: Record<string, unknown>) => Object.assign(store, structuredClone(patch)),
  });
  const env = {
    focused: true,
    url: "https://www.netflix.com/watch/1" as string | null,
    title: "" as string | undefined,
    idle: "active",
  };
  const badge = { text: "" };
  const chrome = {
    storage: { local: area(local), session: area(session), onChanged: on("storage") },
    windows: { getLastFocused: async () => ({ id: 1, focused: env.focused }), onFocusChanged: on("focus") },
    tabs: {
      query: async () => [{ id: 7, url: env.url ?? undefined, title: env.title }],
      onActivated: on("tabActivated"),
      onUpdated: on("tabUpdated"),
      onRemoved: on("tabRemoved"),
    },
    idle: { queryState: async () => env.idle, setDetectionInterval: () => {}, onStateChanged: on("idle") },
    action: {
      setBadgeText: async ({ text }: { text: string }) => void (badge.text = text),
      setBadgeBackgroundColor: async () => {},
      setTitle: async () => {},
    },
    alarms: { create: () => {}, onAlarm: on("alarm") },
    permissions: { contains: async () => true, onAdded: on("permAdded") },
    runtime: { onMessage: on("message"), onStartup: on("startup"), onInstalled: on("installed"), openOptionsPage: () => {} },
  };
  const message = (msg: unknown) =>
    new Promise<Record<string, unknown>>((resolve) => listeners.message[0](msg, {}, resolve));
  return { chrome, local, env, badge, message };
}

/** Routes the extension's fetch calls to the API handlers. */
async function routeFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input));
  const req = new Request(url, { method: init?.method ?? "GET", headers: init?.headers, body: init?.body });
  switch (url.pathname) {
    case "/api/extension/sources":
      return req.method === "POST" ? linkSource(req) : listSources(req);
    case "/api/sessions":
      return startSession(req);
    case "/api/sessions/heartbeat":
      return heartbeat(req);
    case "/api/sessions/offline":
      return syncOffline(req);
    default:
      return new Response("{}", { status: 404 });
  }
}

describe("extension service worker against the API", () => {
  const stamp = Date.now();
  let user: { id: string };
  let media: { id: string };
  const realFetch = global.fetch;
  const intervalSpy = vi.spyOn(globalThis, "setInterval").mockImplementation((() => 0) as never);

  beforeAll(async () => {
    user = await prisma.user.create({ data: { email: `ext_bg_${stamp}@test.local` } });
    media = await prisma.userMedia.create({ data: { userId: user.id, mediaType: "tv", title: "Dark", status: "in_progress" } });
    await prisma.mediaSource.create({
      data: { userMediaId: media.id, name: "Netflix", url: "https://www.netflix.com/title/1", normalizedDomain: "netflix.com", sourceType: "stream" },
    });
  });

  afterAll(async () => {
    global.fetch = realFetch;
    intervalSpy.mockRestore();
    vi.useRealTimers();
    await prisma.activityEvent.deleteMany({ where: { userId: user.id } });
    await prisma.activitySession.deleteMany({ where: { userId: user.id } });
    await prisma.mediaSource.deleteMany({ where: { userMedia: { userId: user.id } } });
    await prisma.userMedia.deleteMany({ where: { userId: user.id } });
    await prisma.device.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  });

  it("tracks a saved site, pauses when the window loses focus and stops when revoked", async () => {
    // Pair as the app + extension would.
    currentMockUserId = user.id;
    const codeRes = await createDevice(new Request("http://x/api/devices", { method: "POST", body: "{}" }));
    const { pairingCode } = await codeRes.json();
    currentMockUserId = null;
    const paired = await (await pair(new Request("http://x/api/devices/pair", { method: "POST", body: JSON.stringify({ code: pairingCode }) }))).json();

    const fake = fakeChrome();
    (globalThis as unknown as { chrome: unknown }).chrome = fake.chrome;
    global.fetch = vi.fn(routeFetch) as typeof fetch;
    Object.assign(fake.local, { serverUrl: SERVER, token: paired.token, deviceName: "Test" });

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
    await import("../../extension/background.js");

    let status = await fake.message({ type: "status" });
    expect(status).toMatchObject({ connected: true, sourceCount: 1, current: { title: "Dark", status: "active", seq: 0 } });
    expect(fake.badge.text).toBe("ON");

    vi.setSystemTime(new Date("2026-12-06T12:00:15Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ seq: 1, activeSeconds: 15 });

    // Window loses focus: one PAUSE, and nothing more while away.
    fake.env.focused = false;
    vi.setSystemTime(new Date("2026-12-06T12:00:30Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ seq: 2, status: "paused", activeSeconds: 30 });
    vi.setSystemTime(new Date("2026-12-06T12:00:45Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ seq: 2, status: "paused" });

    // Back: resumes the same session.
    fake.env.focused = true;
    vi.setSystemTime(new Date("2026-12-06T12:01:00Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ seq: 3, status: "active" });
    expect(await prisma.activitySession.count({ where: { userId: user.id } })).toBe(1);

    // Another site: nothing is sent about it.
    const calls = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.length;
    fake.env.url = "https://www.youtube.com/watch?v=abc";
    vi.setSystemTime(new Date("2026-12-06T12:01:10Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ status: "paused" });
    const sent = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.slice(calls).map((c) => String(c[1]?.body ?? ""));
    expect(sent.join(" ")).not.toContain("youtube");

    // Revoked in the app: the extension disconnects itself.
    currentMockUserId = user.id;
    await revokeDevice(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: paired.device.id }) });
    fake.env.url = "https://www.netflix.com/watch/1";
    vi.setSystemTime(new Date("2026-12-06T12:01:30Z"));
    status = await fake.message({ type: "status" });
    expect(status).toMatchObject({ connected: false, revoked: true, current: null });
    expect(fake.local.token).toBeNull();

    const session = await prisma.activitySession.findFirstOrThrow({ where: { userId: user.id } });
    expect(session).toMatchObject({ sourceType: "extension", activeSeconds: 40 });
  });

  it("links the active tab from the popup and tracks across chapters and titles", async () => {
    const otherUser = await prisma.user.create({ data: { email: `ext_other_${stamp}@test.local` } });
    const otherMedia = await prisma.userMedia.create({
      data: { userId: otherUser.id, mediaType: "manga", title: "Secret Manga", status: "in_progress" },
    });
    const manga1 = await prisma.userMedia.create({
      data: { userId: user.id, mediaType: "manga", title: "Sora no Otoshimono", status: "in_progress" },
    });
    const manga2 = await prisma.userMedia.create({
      data: { userId: user.id, mediaType: "manga", title: "Naruto", status: "in_progress" },
    });

    try {
      currentMockUserId = user.id;
      const extCodeRes = await createDevice(new Request("http://x/api/devices", { method: "POST", body: "{}" }));
      const { pairingCode: extCode } = await extCodeRes.json();
      const rejectedSyncRes = await createDevice(
        new Request("http://x/api/devices", { method: "POST", body: JSON.stringify({ kind: "sync" }) })
      );
      expect(rejectedSyncRes.status).toBe(400);
      currentMockUserId = null;

      const extPaired = await (
        await pair(new Request("http://x/api/devices/pair", { method: "POST", body: JSON.stringify({ code: extCode }) }))
      ).json();

      // Security & validation checks on POST /api/extension/sources
      expect(
        (
          await linkSource(
            new Request("http://x/api/extension/sources", {
              method: "POST",
              body: JSON.stringify({ userMediaId: manga1.id, url: "https://mangadex.org/chapter/ch-1" }),
            })
          )
        ).status
      ).toBe(401);
      expect(
        (
          await linkSource(
            new Request("http://x/api/extension/sources", {
              method: "POST",
              headers: { Authorization: "Bearer mlk_invalid_device_token_1234567890" },
              body: JSON.stringify({ userMediaId: manga1.id, url: "https://mangadex.org/chapter/ch-1" }),
            })
          )
        ).status
      ).toBe(401);
      expect(
        (
          await linkSource(
            new Request("http://x/api/extension/sources", {
              method: "POST",
              headers: { Authorization: `Bearer ${extPaired.token}` },
              body: JSON.stringify({ userMediaId: otherMedia.id, url: "https://mangadex.org/chapter/ch-1" }),
            })
          )
        ).status
      ).toBe(404);
      expect(
        (
          await linkSource(
            new Request("http://x/api/extension/sources", {
              method: "POST",
              headers: { Authorization: `Bearer ${extPaired.token}` },
              body: JSON.stringify({ userMediaId: manga1.id, url: "https://www.imdb.com/title/tt0123456" }),
            })
          )
        ).status
      ).toBe(400);

      const fake = fakeChrome();
      (globalThis as unknown as { chrome: unknown }).chrome = fake.chrome;
      global.fetch = vi.fn(routeFetch) as typeof fetch;
      Object.assign(fake.local, { serverUrl: SERVER, token: extPaired.token, deviceName: "Test" });

      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-06T13:00:00Z"));
      vi.resetModules();
      await import("../../extension/background.js");

      // Unlinked reader tab: status suggests Sora no Otoshimono from tab title.
      fake.env.url = "https://mangadex.org/chapter/1111";
      fake.env.title = "Chapter 1 - Sora no Otoshimono - MangaDex";
      let status = await fake.message({ type: "paired" });
      expect(status.activeTab).toMatchObject({ domain: "mangadex.org", suggestedUserMediaId: manga1.id });

      // 1-click link starts tracking immediately.
      status = await fake.message({ type: "linkSource", userMediaId: manga1.id, url: fake.env.url, name: "mangadex.org" });
      expect(status.current).toMatchObject({ userMediaId: manga1.id, title: "Sora no Otoshimono", status: "active" });

      // Link a second manga on the same site, then move to Sora chapter 2 (different UUID URL).
      await linkSource(
        new Request("http://x/api/extension/sources", {
          method: "POST",
          headers: { Authorization: `Bearer ${extPaired.token}` },
          body: JSON.stringify({ userMediaId: manga2.id, url: "https://mangadex.org/chapter/9999" }),
        })
      );
      await fake.message({ type: "refresh" });

      vi.setSystemTime(new Date("2026-12-06T13:00:15Z"));
      fake.env.url = "https://mangadex.org/chapter/2222";
      fake.env.title = "Chapter 2 - Sora no Otoshimono - MangaDex";
      status = await fake.message({ type: "status" });
      expect(status.current).toMatchObject({ userMediaId: manga1.id, title: "Sora no Otoshimono", activeSeconds: 15 });

      // Switch to Naruto on the same domain: tab title automatically switches sessions.
      vi.setSystemTime(new Date("2026-12-06T13:00:30Z"));
      fake.env.url = "https://mangadex.org/chapter/9999";
      fake.env.title = "Chapter 50 - Naruto - MangaDex";
      status = await fake.message({ type: "status" });
      expect(status.current).toMatchObject({ userMediaId: manga2.id, title: "Naruto", status: "active" });
    } finally {
      await prisma.activityEvent.deleteMany({ where: { userId: otherUser.id } });
      await prisma.activitySession.deleteMany({ where: { userId: otherUser.id } });
      await prisma.mediaSource.deleteMany({ where: { userMedia: { userId: otherUser.id } } });
      await prisma.userMedia.deleteMany({ where: { userId: otherUser.id } });
      await prisma.user.delete({ where: { id: otherUser.id } });
    }
  });

  it("buffers sessions offline when Media Locker is closed, exposes matched state, and syncs on reopen", async () => {
    currentMockUserId = user.id;
    const codeRes = await createDevice(new Request("http://x/api/devices", { method: "POST", body: "{}" }));
    const { pairingCode } = await codeRes.json();
    currentMockUserId = null;
    const paired = await (await pair(new Request("http://x/api/devices/pair", { method: "POST", body: JSON.stringify({ code: pairingCode }) }))).json();

    const fake = fakeChrome();
    (globalThis as unknown as { chrome: unknown }).chrome = fake.chrome;
    let serverReachable = true;
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!serverReachable) {
        throw new TypeError("Failed to fetch");
      }
      return routeFetch(input, init);
    }) as typeof fetch;
    Object.assign(fake.local, { serverUrl: SERVER, token: paired.token, deviceName: "OfflineTest" });

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T14:00:00Z"));
    vi.resetModules();
    await import("../../extension/background.js");

    // Load cached sources while app is open, on an untracked tab first.
    fake.env.url = "https://www.google.com";
    let status = await fake.message({ type: "paired" });
    expect(status).toMatchObject({ connected: true, matched: null, current: null });
    expect(status.sourceCount).toBeGreaterThanOrEqual(1);

    // User closes Media Locker, then visits the tracked Netflix site.
    serverReachable = false;
    fake.env.url = "https://www.netflix.com/watch/42";
    vi.setSystemTime(new Date("2026-12-06T14:00:10Z"));
    status = await fake.message({ type: "status" });
    expect(status).toMatchObject({
      connected: true,
      appOffline: true,
      lastError: null,
      matched: { userMediaId: media.id, title: "Dark", domain: "netflix.com" },
      current: { offline: true, userMediaId: media.id, title: "Dark", status: "active", activeSeconds: 0 },
    });
    expect(fake.badge.text).toBe("ON");

    // Accumulate 30s offline across two ticks.
    vi.setSystemTime(new Date("2026-12-06T14:00:25Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ offline: true, activeSeconds: 15 });

    vi.setSystemTime(new Date("2026-12-06T14:00:40Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ offline: true, activeSeconds: 30 });

    // User leaves the site and finishes session while app is still closed -> queued in pendingSessions.
    fake.env.url = "https://www.google.com";
    status = await fake.message({ type: "stop" });
    expect(status).toMatchObject({ current: null, pendingCount: 1, appOffline: true });

    // Start another offline session, then reopen Media Locker while actively watching!
    fake.env.url = "https://www.netflix.com/watch/42";
    vi.setSystemTime(new Date("2026-12-06T14:01:00Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ offline: true, activeSeconds: 0 });
    vi.setSystemTime(new Date("2026-12-06T14:01:15Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ offline: true, activeSeconds: 15 });

    serverReachable = true;
    vi.setSystemTime(new Date("2026-12-06T14:01:20Z"));
    status = await fake.message({ type: "status", forceSync: true });
    expect(status).toMatchObject({
      appOffline: false,
      pendingCount: 0,
      lastError: null,
      current: { offline: false, status: "active", activeSeconds: 15 },
    });

    // Next live heartbeat advances the promoted session seamlessly.
    vi.setSystemTime(new Date("2026-12-06T14:01:35Z"));
    status = await fake.message({ type: "status" });
    expect(status.current).toMatchObject({ offline: false, seq: 1, activeSeconds: 30 });
    await fake.message({ type: "stop" });

    const completedSessions = await prisma.activitySession.findMany({
      where: { userId: user.id, userMediaId: media.id, status: "completed" },
      orderBy: { startedAt: "asc" },
    });
    expect(completedSessions.some((s) => s.activeSeconds === 30)).toBe(true);
  });
});
