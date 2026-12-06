import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { GET as getStats } from "@/app/api/stats/route";

describe("GET /api/stats (database aggregation)", () => {
  let me: { id: string };
  let other: { id: string };

  beforeAll(async () => {
    const ts = Date.now();
    me = await prisma.user.create({ data: { email: `stats_${ts}@test.local` } });
    other = await prisma.user.create({ data: { email: `stats_other_${ts}@test.local` } });
    await prisma.userMedia.createMany({
      data: [
        { userId: me.id, mediaType: "movie", title: "A", status: "completed", rating: 8.6, isFavorite: true, genres: '["Drama","Crime"]' },
        { userId: me.id, mediaType: "movie", title: "B", status: "plan_to_consume", rating: 0, genres: "Drama, Comedy" },
        { userId: me.id, mediaType: "game", title: "C", status: "in_progress", hoursPlayed: 12.34, rating: 7.4, genres: '["RPG"]' },
        { userId: me.id, mediaType: "anime", title: "D", status: "in_progress", watchedEpisodes: 5 },
        { userId: me.id, mediaType: "manga", title: "E", status: "dropped", readChapters: 30 },
        { userId: other.id, mediaType: "movie", title: "X", status: "completed", rating: 1, isFavorite: true, genres: '["Horror"]' },
      ],
    });
  });

  afterAll(async () => {
    await prisma.userMedia.deleteMany({ where: { userId: { in: [me.id, other.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [me.id, other.id] } } });
  });

  beforeEach(() => {
    currentMockUserId = me.id;
  });

  it("counts, sums and averages only the user's own titles", async () => {
    const res = await getStats();
    expect(res.status).toBe(200);
    const { stats } = await res.json();
    expect(stats.totalTracked).toBe(5);
    expect(stats.mediaTypeCounts).toEqual({ movie: 2, tv: 0, anime: 1, manga: 1, game: 1, novel: 0 });
    expect(stats.statusCounts).toEqual({ plan_to_consume: 1, in_progress: 2, completed: 1, on_hold: 0, dropped: 1 });
    expect(stats.statusByType.movie).toEqual({ plan_to_consume: 1, in_progress: 0, completed: 1, on_hold: 0, dropped: 0 });
    expect(stats.totalHoursPlayed).toBe(12.3);
    expect(stats.totalEpisodesWatched).toBe(5);
    expect(stats.totalChaptersRead).toBe(30);
    expect(stats.favoriteCount).toBe(1);
    expect(stats.ratedCount).toBe(3);
    expect(stats.averageRating).toBe(5.3); // (8.6 + 0 + 7.4) / 3
    expect(stats.ratingHistogram["9"]).toBe(1);
    expect(stats.ratingHistogram["7"]).toBe(1);
    expect(stats.ratingHistogram["1"]).toBe(0);
    expect(stats.topGenres).toEqual([
      { genre: "Drama", count: 2 },
      { genre: "Comedy", count: 1 },
      { genre: "Crime", count: 1 },
      { genre: "RPG", count: 1 },
    ]);
  });

  it("returns zeros for an empty library", async () => {
    const empty = await prisma.user.create({ data: { email: `stats_empty_${Date.now()}@test.local` } });
    try {
      currentMockUserId = empty.id;
      const { stats } = await (await getStats()).json();
      expect(stats.totalTracked).toBe(0);
      expect(stats.averageRating).toBe(0);
      expect(stats.totalHoursPlayed).toBe(0);
      expect(stats.topGenres).toEqual([]);
    } finally {
      await prisma.user.delete({ where: { id: empty.id } });
    }
  });
});
