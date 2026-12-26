import { describe, it, expect, vi, beforeEach } from "vitest";

const { getUserIdMock, findManyMock, fetchTrendingMock, warmPosterUrlsMock, clearPosterCacheMock } = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  findManyMock: vi.fn(),
  fetchTrendingMock: vi.fn(),
  warmPosterUrlsMock: vi.fn(),
  clearPosterCacheMock: vi.fn(),
}));

vi.mock("@/lib/get-user", () => ({
  getUserId: getUserIdMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    userMedia: {
      findMany: findManyMock,
    },
  },
}));

vi.mock("@/lib/api/discover", () => ({
  fetchTrendingMovies: fetchTrendingMock,
}));

vi.mock("@/lib/poster-cache", () => ({
  getOrFetchCachedPoster: vi.fn(),
  warmPosterUrls: warmPosterUrlsMock,
  clearPosterCache: clearPosterCacheMock,
}));

import { POST, DELETE } from "@/app/api/posters/route";

describe("/api/posters route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated POST and DELETE with 401", async () => {
    getUserIdMock.mockResolvedValue(null);
    expect((await POST()).status).toBe(401);
    expect((await DELETE(new Request("http://localhost/api/posters?scope=all", { method: "DELETE" }))).status).toBe(401);
  });

  it("warms both library and trending poster URLs on POST", async () => {
    getUserIdMock.mockResolvedValue("user-a");
    findManyMock.mockResolvedValue([{ posterUrl: "https://media.kitsu.app/lib1.jpg" }]);
    fetchTrendingMock.mockResolvedValue([{ posterUrl: "https://is1-ssl.mzstatic.com/trend1.jpg" }]);
    warmPosterUrlsMock.mockResolvedValue({ checked: 2, cachedNow: 2, alreadyCached: 0, failed: 0 });

    const res = await POST();
    expect(res.status).toBe(200);
    expect(findManyMock).toHaveBeenCalledWith({
      where: { userId: "user-a", posterUrl: { not: null } },
      select: { posterUrl: true },
    });
    expect(warmPosterUrlsMock).toHaveBeenCalledWith(
      ["https://media.kitsu.app/lib1.jpg", "https://is1-ssl.mzstatic.com/trend1.jpg"],
      8
    );
    expect(await res.json()).toMatchObject({ checked: 2, libraryCount: 1, trendingCount: 1 });
  });

  it("validates scope query param on DELETE", async () => {
    getUserIdMock.mockResolvedValue("user-a");
    const res = await DELETE(new Request("http://localhost/api/posters?scope=bogus", { method: "DELETE" }));
    expect(res.status).toBe(400);
    expect(clearPosterCacheMock).not.toHaveBeenCalled();
  });

  it("preserves requesting user's library posters for scope=non-library", async () => {
    getUserIdMock.mockResolvedValue("user-a");
    findManyMock.mockResolvedValue([{ posterUrl: "https://media.kitsu.app/lib1.jpg" }]);
    clearPosterCacheMock.mockReturnValue({ removed: 3, freedBytes: 1048576, preserved: 1 });

    const res = await DELETE(new Request("http://localhost/api/posters?scope=non-library", { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect(findManyMock).toHaveBeenCalledWith({
      where: { userId: "user-a", posterUrl: { not: null } },
      select: { posterUrl: true },
    });
    expect(clearPosterCacheMock).toHaveBeenCalledWith({
      preserveUrls: ["https://media.kitsu.app/lib1.jpg"],
    });
    expect(await res.json()).toEqual({ scope: "non-library", removed: 3, preserved: 1, freedMb: 1 });
  });

  it("clears all cached posters for scope=all", async () => {
    getUserIdMock.mockResolvedValue("user-a");
    clearPosterCacheMock.mockReturnValue({ removed: 4, freedBytes: 2097152, preserved: 0 });

    const res = await DELETE(new Request("http://localhost/api/posters?scope=all", { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect(findManyMock).not.toHaveBeenCalled();
    expect(clearPosterCacheMock).toHaveBeenCalledWith(undefined);
    expect(await res.json()).toEqual({ scope: "all", removed: 4, preserved: 0, freedMb: 2 });
  });
});
