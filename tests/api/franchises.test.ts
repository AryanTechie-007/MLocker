import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/franchises/route";
import { DELETE, PATCH } from "@/app/api/franchises/[id]/route";
import { prisma } from "@/lib/prisma";

const mockUserId = vi.fn<() => Promise<string | null>>();
vi.mock("@/lib/get-user", () => ({
  getUserId: () => mockUserId(),
}));

describe("/api/franchises auth & IDOR isolation", () => {
  const userA = "fr-v53-user-a";
  const userB = "fr-v53-user-b";

  beforeEach(async () => {
    await prisma.franchise.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.userMedia.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    await prisma.user.createMany({
      data: [
        { id: userA, email: "fra@example.com", passwordHash: "x" },
        { id: userB, email: "frb@example.com", passwordHash: "x" },
      ],
    });
    await prisma.userMedia.createMany({
      data: [
        { id: "fr-media-a", userId: userA, mediaType: "movie", title: "Dune Part One", status: "completed" },
        { id: "fr-media-b", userId: userB, mediaType: "movie", title: "Foreign Title", status: "completed" },
      ],
    });
    mockUserId.mockResolvedValue(userA);
  });

  it("rejects unauthenticated requests with 401 and foreign userMediaId with 404", async () => {
    mockUserId.mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);

    const idor = await POST(
      new Request("http://localhost/api/franchises", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Sneaky Franchise",
          entries: [{ title: "Foreign", mediaType: "movie", userMediaId: "fr-media-b" }],
        }),
      })
    );
    expect(idor.status).toBe(404);
  });

  it("supports create, entry add, progress calc, cross-user delete block, and delete", async () => {
    const createdRes = await POST(
      new Request("http://localhost/api/franchises", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Dune Saga",
          entries: [
            { title: "Dune: Part One", mediaType: "movie", relationType: "main", isCanon: true, userMediaId: "fr-media-a", recommendedOrder: 1 },
          ],
        }),
      })
    );
    expect(createdRes.status).toBe(201);
    const { franchise } = await createdRes.json();

    const patchRes = await PATCH(
      new Request(`http://localhost/api/franchises/${franchise.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          addEntry: { title: "Dune: Part Two", mediaType: "movie", relationType: "sequel", isCanon: true, recommendedOrder: 2 },
        }),
      }),
      { params: Promise.resolve({ id: franchise.id }) }
    );
    expect(patchRes.status).toBe(200);

    const listRes = await GET();
    const listBody = await listRes.json();
    expect(listBody.franchises[0].progress.completionPercent).toBe(50);
    expect(listBody.franchises[0].progress.nextUnfinishedTitle).toBe("Dune: Part Two");

    // Cross-user delete must 404
    mockUserId.mockResolvedValueOnce(userB);
    const wrongDel = await DELETE(new Request("http://localhost"), { params: Promise.resolve({ id: franchise.id }) });
    expect(wrongDel.status).toBe(404);

    // Owner delete succeeds
    const ownerDel = await DELETE(new Request("http://localhost"), { params: Promise.resolve({ id: franchise.id }) });
    expect(ownerDel.status).toBe(200);
  });
});
