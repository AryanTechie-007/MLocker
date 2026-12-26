import { describe, it, expect, vi } from "vitest";

vi.mock("next-auth", () => ({
  default: vi.fn(() => ({ auth: vi.fn((fn: unknown) => fn) })),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn((fn: unknown) => fn) }));

import {
  hostOf,
  domainMatches,
  pickSource,
  matchTitleInList,
  originPatterns,
  normalizeServerUrl,
} from "../../extension/lib/match.js";
import {
  decide,
  afterEvent,
  fromStartedSession,
  createOfflineSession,
  offlinePulseCredit,
  expireStaleOfflineSession,
  stepOffline,
  PAUSE_STOP_SECONDS,
} from "../../extension/lib/tracker.js";
import { handleProxyRequest } from "@/proxy";
import { normalizePairingCode, newPairingCode, newDeviceToken, hashSecret } from "@/lib/device-auth";
import manifest from "../../extension/manifest.json";

const src = (over: Record<string, string>) => ({
  sourceId: "s1",
  userMediaId: "m1",
  title: "Show",
  url: "https://www.netflix.com/",
  domain: "netflix.com",
  ...over,
});

describe("extension: URL matching", () => {
  it("normalises hosts like the server does", () => {
    expect(hostOf("https://www.Netflix.com/watch/1")).toBe("netflix.com");
    expect(hostOf("https://www.com/")).toBe("www.com");
    expect(hostOf("chrome://settings")).toBeNull();
    expect(hostOf("not a url")).toBeNull();
    expect(domainMatches("tv.apple.com", "apple.com")).toBe(true);
    expect(domainMatches("notnetflix.com", "netflix.com")).toBe(false);
  });

  it("matches only registered domains", () => {
    const sources = [src({})];
    expect(pickSource("https://www.netflix.com/watch/123", sources)).toMatchObject({ kind: "match", source: { userMediaId: "m1" } });
    expect(pickSource("https://www.youtube.com/watch?v=1", sources)).toBeNull();
    expect(pickSource("https://evil-netflix.com/", sources)).toBeNull();
  });

  it("never matches or requests origins for completed or dropped titles", () => {
    const sources = [
      src({
        sourceId: "s-venom",
        userMediaId: "m-venom",
        title: "Venom: Let There Be Carnage",
        url: "https://www.netflix.com/watch/81259829",
        domain: "netflix.com",
        status: "completed",
      }),
      src({
        sourceId: "s-dropped",
        userMediaId: "m-dropped",
        title: "Dropped Show",
        url: "https://www.crunchyroll.com/watch/123",
        domain: "crunchyroll.com",
        status: "dropped",
      }),
    ];

    expect(pickSource("https://www.netflix.com/watch/999999", sources, { "netflix.com": "m-venom" }, "The Body - Netflix")).toBeNull();
    expect(pickSource("https://www.netflix.com/watch/81259829", sources)).toBeNull();
    expect(matchTitleInList("Venom: Let There Be Carnage - Netflix", sources)).toBeNull();
    expect(originPatterns(sources)).toEqual([]);

    const withActive = [
      ...sources,
      src({
        sourceId: "s-body",
        userMediaId: "m-body",
        title: "The Body",
        url: "https://www.netflix.com/watch/111111",
        domain: "netflix.com",
        status: "in_progress",
      }),
    ];
    expect(pickSource("https://www.netflix.com/watch/111111", withActive, { "netflix.com": "m-venom" })).toMatchObject({
      kind: "match",
      source: { userMediaId: "m-body" },
    });
  });

  it("resolves several titles on one site by saved path, then by the user's choice", () => {
    const sources = [
      src({ sourceId: "a", userMediaId: "m1", title: "Dark", url: "https://www.netflix.com/title/80100172" }),
      src({ sourceId: "b", userMediaId: "m2", title: "Ozark", url: "https://www.netflix.com/title/80117552" }),
    ];
    expect(pickSource("https://www.netflix.com/title/80117552", sources)).toMatchObject({ kind: "match", source: { title: "Ozark" } });
    const ambiguous = pickSource("https://www.netflix.com/watch/999", sources);
    expect(ambiguous).toMatchObject({ kind: "ambiguous", domain: "netflix.com" });
    expect(pickSource("https://www.netflix.com/watch/999", sources, { "netflix.com": "m1" })).toMatchObject({
      kind: "match",
      source: { title: "Dark" },
    });
  });

  it("keeps tracking across chapter URLs under the same series path or matching tab title", () => {
    const sources = [
      src({
        sourceId: "s1",
        userMediaId: "m1",
        title: "Sora no Otoshimono",
        url: "https://reader.example.com/manga/sora-no-otoshimono/chapter-1",
        domain: "reader.example.com",
      }),
      src({
        sourceId: "s2",
        userMediaId: "m2",
        title: "Naruto",
        url: "https://reader.example.com/manga/naruto/chapter-5",
        domain: "reader.example.com",
      }),
    ];

    // Moving from chapter-1 to chapter-2 under the same multi-segment series path matches automatically.
    expect(pickSource("https://reader.example.com/manga/sora-no-otoshimono/chapter-2", sources)).toMatchObject({
      kind: "match",
      source: { userMediaId: "m1" },
    });

    // Opaque URLs (/chapter/<uuid>) resolve via tab title even if another choice was previously saved.
    expect(
      pickSource(
        "https://reader.example.com/chapter/9b8f12c0",
        sources,
        { "reader.example.com": "m2" },
        "Chapter 14 - Sora no Otoshimono | Reader"
      )
    ).toMatchObject({
      kind: "match",
      source: { userMediaId: "m1" },
    });

    // Switching to another title updates automatically via tab title instead of sticking to the old choice.
    expect(
      pickSource(
        "https://reader.example.com/chapter/aa112233",
        sources,
        { "reader.example.com": "m1" },
        "Naruto Chapter 412 - Reader"
      )
    ).toMatchObject({
      kind: "match",
      source: { userMediaId: "m2" },
    });
  });

  it("prefers the most specific matching title when one title is a prefix of another", () => {
    const items = [
      { userMediaId: "m1", title: "Sora no Otoshimono" },
      { userMediaId: "m2", title: "Sora no Otoshimono Forte" },
    ];
    expect(matchTitleInList("Watch Sora no Otoshimono Forte Episode 1", items)).toMatchObject({ userMediaId: "m2" });
    expect(matchTitleInList("Read Sora no Otoshimono Chapter 10", items)).toMatchObject({ userMediaId: "m1" });
    // Word-boundary check prevents short title false positives inside unrelated words.
    expect(matchTitleInList("Chapter 10 Discussion", [{ userMediaId: "m3", title: "Ch" }])).toBeNull();
    expect(matchTitleInList("Something Else", [{ userMediaId: "m4", title: "It" }])).toBeNull();
  });

  it("asks for access to exactly the saved sites", () => {
    expect(originPatterns([src({}), src({ domain: "crunchyroll.com" }), src({ domain: "bad domain" })])).toEqual([
      "*://*.crunchyroll.com/*",
      "*://*.netflix.com/*",
      "*://crunchyroll.com/*",
      "*://netflix.com/*",
    ]);
  });

  it("only allows plain http for this computer", () => {
    expect(normalizeServerUrl("localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeServerUrl("https://locker.example.com/path")).toBe("https://locker.example.com");
    expect(normalizeServerUrl("http://locker.example.com")).toBeNull();
    expect(normalizeServerUrl("javascript:alert(1)")).toBeNull();
  });

  it("requests no broad permissions up front", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions.sort()).toEqual(["activeTab", "alarms", "idle", "storage"]);
    expect(manifest).not.toHaveProperty("host_permissions");
    expect(manifest).not.toHaveProperty("content_scripts");
  });
});

describe("extension: session state machine", () => {
  const match = { sourceId: "s1", userMediaId: "m1", title: "Show" };
  const base = { now: 100_000, ready: true, paused: false, trackingEnabled: true, focused: true, idleState: "active", match };
  const active = { sessionId: "x", userMediaId: "m1", sourceId: "s1", title: "Show", seq: 3, activeSeconds: 30, status: "active" as const, lastPulseAt: 85_000, pausedAt: null };

  it("starts, pulses every 15 s and waits in between", () => {
    expect(decide(null, base)).toEqual([{ type: "start", match }]);
    expect(decide(active, base)).toEqual([{ type: "event", event: "HEARTBEAT", durationSeconds: 15 }]);
    expect(decide({ ...active, lastPulseAt: 95_000 }, base)).toEqual([]);
  });

  it("keeps logging when idle (no mouse/keyboard movement while watching a movie)", () => {
    expect(decide(active, { ...base, idleState: "idle" })).toEqual([
      { type: "event", event: "HEARTBEAT", durationSeconds: 15 },
    ]);
  });

  it("pauses when the window loses focus, the screen locks, tracking is paused or the tab leaves the site", () => {
    for (const obs of [
      { ...base, focused: false },
      { ...base, idleState: "locked" },
      { ...base, paused: true },
      { ...base, trackingEnabled: false },
      { ...base, match: null },
    ]) {
      expect(decide(active, obs)).toEqual([{ type: "event", event: "PAUSE", durationSeconds: 15 }]);
    }
  });

  it("resumes within five minutes and stops after", () => {
    const paused = { ...active, status: "paused" as const, pausedAt: 90_000 };
    expect(decide(paused, base)).toEqual([{ type: "event", event: "RESUME", durationSeconds: 0 }]);
    const later = { ...base, now: 90_000 + (PAUSE_STOP_SECONDS + 1) * 1000 };
    expect(decide(paused, later)).toEqual([
      { type: "event", event: "STOP", durationSeconds: 0 },
      { type: "start", match },
    ]);
    expect(decide(paused, { ...later, focused: false })).toEqual([{ type: "event", event: "STOP", durationSeconds: 0 }]);
  });

  it("finishes the old title before starting a new one", () => {
    const other = { ...match, sourceId: "s2", userMediaId: "m2", title: "Other" };
    expect(decide(active, { ...base, match: other })).toEqual([
      { type: "event", event: "STOP", durationSeconds: 15 },
      { type: "start", match: other },
    ]);
  });

  it("follows the server's answers", () => {
    const paused = afterEvent(active, "PAUSE", { status: "paused", activeSeconds: 45 }, 200_000);
    expect(paused).toMatchObject({ seq: 4, status: "paused", pausedAt: 200_000, activeSeconds: 45 });
    expect(afterEvent(active, "HEARTBEAT", { status: "completed" }, 1)).toBeNull();
    expect(afterEvent(active, "STOP", { status: "completed" }, 1)).toBeNull();
    // A resumed session continues from the server's sequence number.
    expect(fromStartedSession({ id: "s", lastSequenceNumber: 7, status: "active", activeSeconds: 99 }, match, 5)).toMatchObject({
      sessionId: "s",
      seq: 7,
      activeSeconds: 99,
    });
  });
});

describe("device credentials", () => {
  it("makes unguessable tokens and typo-tolerant pairing codes", () => {
    const code = newPairingCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(normalizePairingCode(code.toLowerCase().replace("-", " "))).toBe(code);
    expect(normalizePairingCode("ABCD-EF0O")).toBeNull();
    expect(normalizePairingCode("short")).toBeNull();
    const t = newDeviceToken();
    expect(t).toMatch(/^mlk_[A-Za-z0-9_-]{43}$/);
    expect(newDeviceToken()).not.toBe(t);
    expect(hashSecret(t)).toHaveLength(64);
  });
});

describe("proxy: device token routes", () => {
  const req = (pathname: string, authorization?: string) => ({
    auth: null,
    nextUrl: { pathname, search: "", origin: "http://localhost:3000" },
    url: `http://localhost:3000${pathname}`,
    headers: { get: (name: string) => (name.toLowerCase() === "authorization" ? authorization ?? null : null) },
  });
  const token = `Bearer ${newDeviceToken()}`;

  it("lets a device token through to the tracking routes only", () => {
    expect(handleProxyRequest(req("/api/sessions/heartbeat", token)).status).toBe(200);
    expect(handleProxyRequest(req("/api/sessions/offline", token)).status).toBe(200);
    expect(handleProxyRequest(req("/api/extension/sources", token)).status).toBe(200);
    expect(handleProxyRequest(req("/api/media", token)).status).toBe(401);
    expect(handleProxyRequest(req("/api/data/export", token)).status).toBe(401);
    expect(handleProxyRequest(req("/api/sessions/heartbeat", "Bearer nope")).status).toBe(401);
    expect(handleProxyRequest(req("/api/sessions/heartbeat")).status).toBe(401);
  });

  it("leaves pairing reachable without sign-in", () => {
    expect(handleProxyRequest(req("/api/devices/pair")).status).toBe(200);
    expect(handleProxyRequest(req("/api/devices")).status).toBe(401);
  });
});

describe("extension: offline queue state machine", () => {
  const match = { sourceId: "s1", userMediaId: "m1", title: "Show" };
  const other = { sourceId: "s2", userMediaId: "m2", title: "Other" };
  const base = { now: 100_000, ready: true, paused: false, trackingEnabled: true, focused: true, idleState: "active", match };

  it("buffers active time offline, enforces 45s active-gap cutoff, and seals on switch", () => {
    let seq = 0;
    const makeId = () => `off-${++seq}`;
    let res = stepOffline(null, base, makeId);
    expect(res.current).toMatchObject({ offline: true, clientSessionId: "off-1", activeSeconds: 0, status: "active" });
    expect(res.finalized).toEqual([]);

    // 15s tick: +15s
    res = stepOffline(res.current, { ...base, now: 115_000 }, makeId);
    expect(res.current?.activeSeconds).toBe(15);

    // 50s gap (> 45s MAX_ACTIVE_GAP_SECONDS): credits 0s, advances lastPulseAt
    res = stepOffline(res.current, { ...base, now: 165_000 }, makeId);
    expect(res.current?.activeSeconds).toBe(15);
    expect(res.current?.lastPulseAt).toBe(165_000);

    // Switch to another title after 15s: finalizes first session (30s) and starts new one
    res = stepOffline(res.current, { ...base, now: 180_000, match: other }, makeId);
    expect(res.finalized).toHaveLength(1);
    expect(res.finalized[0]).toMatchObject({
      clientSessionId: "off-1",
      userMediaId: "m1",
      activeSeconds: 30,
      status: "completed",
      closeReason: "user_stop",
    });
    expect(res.current).toMatchObject({ clientSessionId: "off-2", userMediaId: "m2", activeSeconds: 0 });
  });

  it("closes abandoned active sessions after 300s without pausing live active sessions", () => {
    const s = createOfflineSession(match, 100_000, 30, "off-a");
    expect(offlinePulseCredit(s, 115_000)).toBe(15);
    expect(expireStaleOfflineSession(s, 115_000)).toMatchObject({ current: s, finalized: null });

    const expired = expireStaleOfflineSession(s, 100_000 + 305_000);
    expect(expired.current).toBeNull();
    expect(expired.finalized).toMatchObject({
      clientSessionId: "off-a",
      activeSeconds: 30,
      closeReason: "inactivity_timeout",
    });
  });

  it("pauses offline, resumes within 280s, and seals after 280s", () => {
    let res = stepOffline(
      createOfflineSession(match, 100_000, 45, "off-p"),
      { ...base, now: 115_000, focused: false },
      () => "x"
    );
    expect(res.current).toMatchObject({ status: "paused", activeSeconds: 60 });

    res = stepOffline(res.current, { ...base, now: 115_000 + (PAUSE_STOP_SECONDS + 1) * 1000, focused: false }, () => "x");
    expect(res.current).toBeNull();
    expect(res.finalized).toHaveLength(1);
    expect(res.finalized[0]).toMatchObject({
      clientSessionId: "off-p",
      activeSeconds: 60,
      closeReason: "inactivity_timeout",
    });
  });
});
