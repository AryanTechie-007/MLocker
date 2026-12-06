import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

const tv = vi.fn(async (_id: string) => ({
  status: "Running",
  episodes: [
    { season: 1, number: 1, name: "Pilot", airstamp: "2025-01-01T00:00:00Z", type: "regular" },
    { season: 1, number: 2, name: "Two", airstamp: "2025-01-08T00:00:00Z", type: "regular" },
  ],
  nextAiring: null,
}));
vi.mock("@/lib/api/schedule", () => ({
  fetchTvSchedule: (id: string) => tv(id),
  fetchAnimeSchedule: vi.fn(async () => null),
  fetchGameRelease: vi.fn(async () => null),
}));

import { GET } from "@/app/api/up-next/route";

describe("GET /api/up-next", () => {
  let me: { id: string };
  let other: { id: string };

  beforeAll(async () => {
    const ts = Date.now();
    me = await prisma.user.create({ data: { email: `upnext_${ts}@test.local` } });
    other = await prisma.user.create({ data: { email: `upnext_other_${ts}@test.local` } });
    await prisma.userMedia.create({
      data: { userId: me.id, mediaType: "tv", title: "Mine", externalSource: "tvmaze", externalId: "1", status: "in_progress", watchedEpisodes: 1 },
    });
    await prisma.userMedia.create({
      data: { userId: other.id, mediaType: "tv", title: "Theirs", externalSource: "tvmaze", externalId: "2", status: "in_progress", watchedEpisodes: 0 },
    });
  });

  afterAll(async () => {
    await prisma.userMedia.deleteMany({ where: { userId: { in: [me.id, other.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [me.id, other.id] } } });
  });

  beforeEach(() => {
    tv.mockClear();
  });

  it("returns 401 when signed out", async () => {
    currentMockUserId = null;
    const res = await GET();
    expect(res.status).toBe(401);
    expect(tv).not.toHaveBeenCalled();
  });

  it("only looks up the signed-in user's titles", async () => {
    currentMockUserId = me.id;
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(tv).toHaveBeenCalledTimes(1);
    expect(tv).toHaveBeenCalledWith("1");
    expect(body.upNext).toEqual([
      expect.objectContaining({ title: "Mine", label: "S01E02 · Two", episodeIndex: 2, aired: true }),
    ]);
    expect(JSON.stringify(body)).not.toContain("Theirs");
  });
});
