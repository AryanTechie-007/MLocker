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

import { POST as createDevice } from "@/app/api/extension/devices/route";
import { DELETE as revokeDevice } from "@/app/api/extension/devices/[id]/route";
import { POST as pair } from "@/app/api/extension/pair/route";
import { GET as listSources } from "@/app/api/extension/sources/route";
import { POST as startSession } from "@/app/api/sessions/route";
import { POST as heartbeat } from "@/app/api/sessions/heartbeat/route";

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
  const env = { focused: true, url: "https://www.netflix.com/watch/1" as string | null, idle: "active" };
  const badge = { text: "" };
  const chrome = {
    storage: { local: area(local), session: area(session), onChanged: on("storage") },
    windows: { getLastFocused: async () => ({ id: 1, focused: env.focused }), onFocusChanged: on("focus") },
    tabs: {
      query: async () => [{ id: 7, url: env.url ?? undefined }],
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
      return listSources(req);
    case "/api/sessions":
      return startSession(req);
    case "/api/sessions/heartbeat":
      return heartbeat(req);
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
    const codeRes = await createDevice(new Request("http://x/api/extension/devices", { method: "POST", body: "{}" }));
    const { pairingCode } = await codeRes.json();
    currentMockUserId = null;
    const paired = await (await pair(new Request("http://x/api/extension/pair", { method: "POST", body: JSON.stringify({ code: pairingCode }) }))).json();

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
});
