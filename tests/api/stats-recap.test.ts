import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/stats/recap/route";
import { prisma } from "@/lib/prisma";

const mockUserId = vi.fn<() => Promise<string | null>>();
vi.mock("@/lib/get-user", () => ({
  getUserId: () => mockUserId(),
}));

describe("GET /api/stats/recap auth & tenant isolation", () => {
  const userA = "recap-v52-user-a";
  const userB = "recap-v52-user-b";

  beforeEach(async () => {
    await prisma.ratingHistory.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.mediaEvent.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.activitySession.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.userMedia.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    await prisma.user.createMany({
      data: [
        { id: userA, email: "recapa@example.com", passwordHash: "x" },
        { id: userB, email: "recapb@example.com", passwordHash: "x" },
      ],
    });
    await prisma.userMedia.createMany({
      data: [
        {
          id: "recap-m-a",
          userId: userA,
          mediaType: "movie",
          title: "My Completed Movie",
          status: "completed",
          rating: 9,
          genres: JSON.stringify(["Sci-Fi"]),
          endDate: new Date("2026-06-15T12:00:00Z"),
        },
        {
          id: "recap-m-b",
          userId: userB,
          mediaType: "movie",
          title: "Secret Other User Movie",
          status: "completed",
          rating: 10,
          genres: JSON.stringify(["Horror"]),
          endDate: new Date("2026-06-15T12:00:00Z"),
        },
      ],
    });
    mockUserId.mockResolvedValue(userA);
  });

  it("rejects unauthenticated requests with 401 and invalid years with 400", async () => {
    mockUserId.mockResolvedValueOnce(null);
    const unauth = await GET(new Request("http://localhost/api/stats/recap?year=2026"));
    expect(unauth.status).toBe(401);

    const badYear = await GET(new Request("http://localhost/api/stats/recap?year=1800"));
    expect(badYear.status).toBe(400);
  });

  it("aggregates strictly the authenticated user's year recap", async () => {
    const res = await GET(new Request("http://localhost/api/stats/recap?year=2026"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.recap.totalCompleted).toBe(1);
    expect(body.recap.highlights[0].title).toBe("My Completed Movie");
    expect(body.markdown).toContain("My Completed Movie");
    expect(body.markdown).not.toContain("Secret Other User Movie");
  });
});
