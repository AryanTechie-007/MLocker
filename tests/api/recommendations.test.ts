import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

const movies = vi.fn(async (genreId: number) => [
  {
    externalId: "m1",
    externalSource: "itunes",
    mediaType: "movie",
    title: "Already Mine",
    posterUrl: "https://img.test/a.jpg",
    year: 2020,
    genres: [],
    overview: "",
    externalRating: null,
  },
  {
    externalId: `m-${genreId}`,
    externalSource: "itunes",
    mediaType: "movie",
    title: `Fresh ${genreId}`,
    posterUrl: "https://img.test/b.jpg",
    year: 2021,
    genres: [],
    overview: "",
    externalRating: null,
  },
]);
vi.mock("@/lib/api/discover", () => ({
  discoverMovies: (id: number) => movies(id),
  discoverBooks: vi.fn(async () => []),
  discoverKitsu: vi.fn(async () => []),
  kitsuCategories: vi.fn(async () => []),
  tvShowPool: vi.fn(async () => []),
  discoverGames: vi.fn(async () => []),
}));

import { GET } from "@/app/api/recommendations/route";

const call = (type?: string) =>
  GET(new Request(`http://localhost/api/recommendations${type ? `?type=${type}` : ""}`));

describe("GET /api/recommendations", () => {
  const stamp = Date.now();
  let me: { id: string };
  let other: { id: string };
  let empty: { id: string };

  beforeAll(async () => {
    me = await prisma.user.create({ data: { email: `recs_me_${stamp}@test.local` } });
    other = await prisma.user.create({ data: { email: `recs_other_${stamp}@test.local` } });
    empty = await prisma.user.create({ data: { email: `recs_empty_${stamp}@test.local` } });
    await prisma.userMedia.create({
      data: { userId: me.id, mediaType: "movie", title: "Already Mine", genres: JSON.stringify(["Thriller"]), rating: 9, status: "completed" },
    });
    // Another user's taste must not leak into mine.
    await prisma.userMedia.create({
      data: { userId: other.id, mediaType: "movie", title: "Theirs", genres: JSON.stringify(["Horror"]), rating: 10, isFavorite: true, status: "completed" },
    });
  });

  afterAll(async () => {
    const ids = [me.id, other.id, empty.id];
    await prisma.userMedia.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  });

  beforeEach(() => movies.mockClear());

  it("returns 401 when signed out", async () => {
    currentMockUserId = null;
    expect((await call()).status).toBe(401);
    expect(movies).not.toHaveBeenCalled();
  });

  it("recommends from the user's own taste and leaves out what they have", async () => {
    currentMockUserId = me.id;
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.types).toEqual(["movie"]);
    expect(body.mediaType).toBe("movie");
    expect(body.because).toEqual(["Thriller"]);
    expect(movies).toHaveBeenCalledTimes(1);
    expect(movies).toHaveBeenCalledWith(4416); // Thriller, not the other user's Horror (4408)
    expect(body.items.map((i: { title: string }) => i.title)).toEqual(["Fresh 4416"]);
  });

  it("returns nothing (and calls no provider) for a library without signal", async () => {
    currentMockUserId = empty.id;
    const body = await (await call()).json();
    expect(body).toEqual({ types: [], mediaType: null, because: [], items: [] });
    expect(movies).not.toHaveBeenCalled();
  });

  it("validates the type", async () => {
    currentMockUserId = me.id;
    expect((await call("music")).status).toBe(400);
  });
});
