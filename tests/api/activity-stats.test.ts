import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { GET } from "@/app/api/stats/activity/route";

describe("GET /api/stats/activity", () => {
  let me: { id: string };
  let other: { id: string };

  beforeAll(async () => {
    const ts = Date.now();
    me = await prisma.user.create({ data: { email: `act_${ts}@test.local` } });
    other = await prisma.user.create({ data: { email: `act_other_${ts}@test.local` } });
    const mine = await prisma.userMedia.create({ data: { userId: me.id, mediaType: "game", title: "Hades", status: "in_progress" } });
    const theirs = await prisma.userMedia.create({ data: { userId: other.id, mediaType: "game", title: "Theirs", status: "in_progress" } });
    const now = Date.now();
    await prisma.activitySession.createMany({
      data: [
        { userId: me.id, userMediaId: mine.id, startedAt: new Date(now - 60_000), activeSeconds: 1800, status: "completed" },
        { userId: me.id, userMediaId: mine.id, startedAt: new Date(now - 3 * 86400000), activeSeconds: 600, status: "completed", isManual: true, sourceType: "manual" },
        { userId: me.id, userMediaId: mine.id, startedAt: new Date(now - 120_000), activeSeconds: 999, status: "abandoned" },
        { userId: other.id, userMediaId: theirs.id, startedAt: new Date(now - 60_000), activeSeconds: 7200, status: "completed" },
      ],
    });
  });

  afterAll(async () => {
    await prisma.activitySession.deleteMany({ where: { userId: { in: [me.id, other.id] } } });
    await prisma.userMedia.deleteMany({ where: { userId: { in: [me.id, other.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [me.id, other.id] } } });
  });

  beforeEach(() => {
    currentMockUserId = me.id;
  });

  it("returns 401 when signed out", async () => {
    currentMockUserId = null;
    expect((await GET(new Request("http://localhost/api/stats/activity"))).status).toBe(401);
  });

  it("totals the user's own completed and manual time, excluding discarded sessions", async () => {
    const res = await GET(new Request("http://localhost/api/stats/activity?tz=UTC"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.totals.allTime).toBe(2400);
    expect(body.totals.sessions).toBe(2);
    expect(body.totals.today).toBe(1800);
    expect(body.topTitles).toEqual([expect.objectContaining({ title: "Hades", seconds: 2400, sessions: 2 })]);
    expect(JSON.stringify(body)).not.toContain("Theirs");
    expect(body.heatmap).toHaveLength(53);
    expect(body.weekly).toHaveLength(12);
  });

  it("falls back to UTC for an unknown time zone", async () => {
    const body = await (await GET(new Request("http://localhost/api/stats/activity?tz=Mars/Base"))).json();
    expect(body.timeZone).toBe("UTC");
  });
});
