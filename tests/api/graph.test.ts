import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/graph/route";
import { prisma } from "@/lib/prisma";

const mockUserId = vi.fn<() => Promise<string | null>>();
vi.mock("@/lib/get-user", () => ({
  getUserId: () => mockUserId(),
}));

describe("/api/graph auth & tenant isolation", () => {
  const userA = "graph-user-a";
  const userB = "graph-user-b";

  beforeEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    await prisma.user.createMany({
      data: [
        { id: userA, email: "grapha@example.com", passwordHash: "x" },
        { id: userB, email: "graphb@example.com", passwordHash: "x" },
      ],
    });
    await prisma.userMedia.create({
      data: {
        id: "graph-media-a",
        userId: userA,
        mediaType: "anime",
        title: "User A Secret Anime",
        status: "in_progress",
        genres: JSON.stringify(["Mystery"]),
      },
    });
    await prisma.userMedia.create({
      data: {
        id: "graph-media-b",
        userId: userB,
        mediaType: "movie",
        title: "User B Private Movie",
        status: "completed",
        genres: JSON.stringify(["Horror"]),
      },
    });
    await prisma.collection.create({
      data: {
        id: "graph-col-b",
        userId: userB,
        name: "User B Vault",
        items: { create: { userMediaId: "graph-media-b" } },
      },
    });
    mockUserId.mockResolvedValue(userA);
  });

  it("rejects unauthenticated requests with 401", async () => {
    mockUserId.mockResolvedValueOnce(null);
    const res = await GET(new Request("http://localhost/api/graph"));
    expect(res.status).toBe(401);
  });

  it("returns only the requesting user's graph nodes and edges", async () => {
    const res = await GET(new Request("http://localhost/api/graph"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      graph: { nodes: { label: string }[] };
      stats: { mediaCount: number; collectionCount: number };
    };
    const labels = body.graph.nodes.map((n) => n.label);
    expect(labels).toContain("User A Secret Anime");
    expect(labels).not.toContain("User B Private Movie");
    expect(labels).not.toContain("User B Vault");
    expect(body.stats.mediaCount).toBe(1);
    expect(body.stats.collectionCount).toBe(0);
  });

  it("rejects out-of-bounds maxNodes query param via Zod with 400", async () => {
    const res = await GET(new Request("http://localhost/api/graph?maxNodes=9999"));
    expect(res.status).toBe(400);
  });
});
