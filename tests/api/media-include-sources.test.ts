import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { GET } from "@/app/api/media/route";

describe("GET /api/media?includeSources=true", () => {
  let me: { id: string };
  let other: { id: string };

  beforeAll(async () => {
    const ts = Date.now();
    me = await prisma.user.create({ data: { email: `mediasrc_${ts}@test.local` } });
    other = await prisma.user.create({ data: { email: `mediasrc_other_${ts}@test.local` } });

    const myMovie = await prisma.userMedia.create({
      data: {
        userId: me.id,
        mediaType: "movie",
        title: "My Resume Movie",
        status: "in_progress",
      },
    });
    await prisma.mediaSource.create({
      data: {
        userMediaId: myMovie.id,
        name: "IMDb",
        url: "https://www.imdb.com/title/tt0000001/",
        normalizedDomain: "imdb.com",
        sourceType: "web",
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    });
    await prisma.mediaSource.create({
      data: {
        userMediaId: myMovie.id,
        name: "Netflix",
        url: "https://www.netflix.com/watch/12345",
        normalizedDomain: "netflix.com",
        sourceType: "stream",
        createdAt: new Date("2026-01-02T00:00:00Z"),
      },
    });

    const otherMovie = await prisma.userMedia.create({
      data: {
        userId: other.id,
        mediaType: "movie",
        title: "Other User Movie",
        status: "in_progress",
      },
    });
    await prisma.mediaSource.create({
      data: {
        userMediaId: otherMovie.id,
        name: "Private Link",
        url: "https://private.example/watch/secret",
        normalizedDomain: "private.example",
        sourceType: "stream",
      },
    });
  });

  afterAll(async () => {
    await prisma.userMedia.deleteMany({ where: { userId: { in: [me.id, other.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [me.id, other.id] } } });
  });

  it("returns 401 when unauthenticated", async () => {
    currentMockUserId = null;
    const res = await GET(new Request("http://localhost/api/media?status=in_progress&includeSources=true"));
    expect(res.status).toBe(401);
  });

  it("includes ordered sources strictly for the signed-in user when includeSources=true", async () => {
    currentMockUserId = me.id;
    const res = await GET(new Request("http://localhost/api/media?status=in_progress&includeSources=true"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].title).toBe("My Resume Movie");
    expect(body.items[0].sources.map((s: { name: string }) => s.name)).toEqual(["IMDb", "Netflix"]);
    expect(JSON.stringify(body)).not.toContain("private.example");
  });

  it("omits sources by default when includeSources is not set", async () => {
    currentMockUserId = me.id;
    const res = await GET(new Request("http://localhost/api/media?status=in_progress"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].sources).toBeUndefined();
  });

  it("rejects invalid includeSources values", async () => {
    currentMockUserId = me.id;
    const res = await GET(new Request("http://localhost/api/media?includeSources=maybe"));
    expect(res.status).toBe(400);
  });
});
