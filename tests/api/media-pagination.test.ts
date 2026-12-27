import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
}));

import { GET as listMedia } from "@/app/api/media/route";

describe("GET /api/media pagination and tenant isolation", () => {
  const stamp = Date.now();
  let userA: { id: string };
  let userB: { id: string };

  beforeAll(async () => {
    userA = await prisma.user.create({ data: { email: `page_a_${stamp}@test.local` } });
    userB = await prisma.user.create({ data: { email: `page_b_${stamp}@test.local` } });

    await prisma.userMedia.createMany({
      data: [
        { userId: userA.id, mediaType: "movie", title: "Alpha" },
        { userId: userA.id, mediaType: "movie", title: "Beta" },
        { userId: userA.id, mediaType: "movie", title: "Gamma" },
        { userId: userA.id, mediaType: "movie", title: "Delta" },
        { userId: userA.id, mediaType: "movie", title: "Epsilon" },
        { userId: userB.id, mediaType: "movie", title: "Other User Title" },
      ],
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
  });

  it("paginates deterministically with limit, offset, total, hasMore, and nextOffset", async () => {
    currentMockUserId = userA.id;

    const p1Res = await listMedia(
      new Request("http://localhost/api/media?sortBy=title&sortOrder=asc&limit=2&offset=0")
    );
    expect(p1Res.status).toBe(200);
    const p1 = (await p1Res.json()) as {
      items: { title: string }[];
      total: number;
      hasMore: boolean;
      nextOffset: number | null;
    };
    expect(p1.total).toBe(5);
    expect(p1.hasMore).toBe(true);
    expect(p1.nextOffset).toBe(2);
    expect(p1.items.map((i) => i.title)).toEqual(["Alpha", "Beta"]);

    const p2Res = await listMedia(
      new Request("http://localhost/api/media?sortBy=title&sortOrder=asc&limit=2&offset=2")
    );
    const p2 = (await p2Res.json()) as typeof p1;
    expect(p2.total).toBe(5);
    expect(p2.hasMore).toBe(true);
    expect(p2.nextOffset).toBe(4);
    expect(p2.items.map((i) => i.title)).toEqual(["Delta", "Epsilon"]);

    const p3Res = await listMedia(
      new Request("http://localhost/api/media?sortBy=title&sortOrder=asc&limit=2&offset=4")
    );
    const p3 = (await p3Res.json()) as typeof p1;
    expect(p3.total).toBe(5);
    expect(p3.hasMore).toBe(false);
    expect(p3.nextOffset).toBeNull();
    expect(p3.items.map((i) => i.title)).toEqual(["Gamma"]);
  });

  it("supports includeTotal without offset and rejects unauthenticated requests", async () => {
    currentMockUserId = userA.id;
    const res = await listMedia(new Request("http://localhost/api/media?includeTotal=true&limit=2"));
    const body = (await res.json()) as { items: unknown[]; total: number; hasMore: boolean; nextOffset: number | null };
    expect(body.items).toHaveLength(2);
    expect(body.total).toBe(5);
    expect(body.hasMore).toBe(true);
    expect(body.nextOffset).toBe(2);

    currentMockUserId = null;
    const unauth = await listMedia(new Request("http://localhost/api/media?limit=2&offset=0"));
    expect(unauth.status).toBe(401);
  });

  it("rejects negative offsets and preserves backwards compatibility when omitted", async () => {
    currentMockUserId = userA.id;
    const bad = await listMedia(new Request("http://localhost/api/media?offset=-5"));
    expect(bad.status).toBe(400);

    const legacy = await listMedia(new Request("http://localhost/api/media"));
    const legacyBody = (await legacy.json()) as Record<string, unknown>;
    expect(Array.isArray(legacyBody.items)).toBe(true);
    expect((legacyBody.items as unknown[]).length).toBe(5);
    expect(legacyBody.total).toBeUndefined();
  });
});
