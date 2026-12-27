import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let mockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => mockUserId),
}));

vi.mock("@/lib/api/unified-search", () => ({
  searchCandidatesByType: vi.fn(async () => [
    {
      title: "Dune",
      mediaType: "novel",
      externalSource: "openlibrary",
      externalId: "OL123",
      posterUrl: "https://new.example/dune.jpg",
      year: 1965,
      genres: ["Science Fiction"],
      overview: "Arrakis saga.",
    },
  ]),
}));

import { POST as enrichRoute } from "@/app/api/media/enrich/route";

describe("POST /api/media/enrich v4.7 selective refresh", () => {
  const stamp = Date.now();
  let userA: { id: string };
  let userB: { id: string };
  let mediaA: { id: string };
  let mediaB: { id: string };

  beforeAll(async () => {
    userA = await prisma.user.create({ data: { email: `enr_a_${stamp}@test.local` } });
    userB = await prisma.user.create({ data: { email: `enr_b_${stamp}@test.local` } });
    mediaA = await prisma.userMedia.create({
      data: {
        userId: userA.id,
        mediaType: "novel",
        title: "Dune",
        posterUrl: "https://old.example/dune.jpg",
        rating: 9.5,
        review: "Personal review stays intact",
        status: "completed",
      },
    });
    mediaB = await prisma.userMedia.create({
      data: { userId: userB.id, mediaType: "novel", title: "Dune" },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
  });

  it("enforces auth and tenant isolation on single-title refresh", async () => {
    mockUserId = null;
    expect((await enrichRoute(new Request("http://localhost/api/media/enrich", { method: "POST", body: "{}" }))).status).toBe(401);

    mockUserId = userA.id;
    const cross = await enrichRoute(
      new Request("http://localhost/api/media/enrich", {
        method: "POST",
        body: JSON.stringify({ mediaId: mediaB.id, mode: "overwrite_selected", fields: ["posterUrl"] }),
      })
    );
    expect(cross.status).toBe(404);
  });

  it("refreshes selected fields without ever overwriting rating, review, or status", async () => {
    mockUserId = userA.id;
    const res = await enrichRoute(
      new Request("http://localhost/api/media/enrich", {
        method: "POST",
        body: JSON.stringify({
          mediaId: mediaA.id,
          mode: "overwrite_selected",
          fields: ["posterUrl", "overview"],
        }),
      })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { updated: number; updatedFields: string[] };
    expect(body.updated).toBe(1);
    expect(body.updatedFields).toEqual(["posterUrl", "overview"]);

    const fresh = await prisma.userMedia.findUniqueOrThrow({ where: { id: mediaA.id } });
    expect(fresh.posterUrl).toBe("https://new.example/dune.jpg");
    expect(fresh.overview).toBe("Arrakis saga.");
    expect(fresh.rating).toBe(9.5);
    expect(fresh.review).toBe("Personal review stays intact");
    expect(fresh.status).toBe("completed");
  });
});
