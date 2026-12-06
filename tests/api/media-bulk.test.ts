import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { POST } from "@/app/api/media/bulk/route";

const call = (body: unknown) =>
  POST(
    new Request("http://localhost/api/media/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );

describe("POST /api/media/bulk", () => {
  let me: { id: string };
  let other: { id: string };
  let mine: string[] = [];
  let theirs: string;
  let myList: string;
  let theirList: string;

  beforeAll(async () => {
    const ts = Date.now();
    me = await prisma.user.create({ data: { email: `bulk_${ts}@test.local` } });
    other = await prisma.user.create({ data: { email: `bulk_other_${ts}@test.local` } });
    theirs = (
      await prisma.userMedia.create({
        data: { userId: other.id, mediaType: "movie", title: "Theirs", status: "plan_to_consume" },
      })
    ).id;
    myList = (await prisma.collection.create({ data: { userId: me.id, name: "Mine" } })).id;
    theirList = (await prisma.collection.create({ data: { userId: other.id, name: "Theirs" } })).id;
  });

  afterAll(async () => {
    await prisma.collection.deleteMany({ where: { userId: { in: [me.id, other.id] } } });
    await prisma.userMedia.deleteMany({ where: { userId: { in: [me.id, other.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [me.id, other.id] } } });
  });

  beforeEach(async () => {
    currentMockUserId = me.id;
    await prisma.collectionItem.deleteMany({ where: { collectionId: { in: [myList, theirList] } } });
    await prisma.userMedia.deleteMany({ where: { userId: me.id } });
    mine = [];
    for (const title of ["A", "B", "C"]) {
      mine.push(
        (
          await prisma.userMedia.create({
            data: { userId: me.id, mediaType: "movie", title, status: "plan_to_consume" },
          })
        ).id
      );
    }
  });

  it("rejects signed-out requests", async () => {
    currentMockUserId = null;
    expect((await call({ action: "delete", ids: mine })).status).toBe(401);
  });

  it("validates the payload", async () => {
    expect((await call("{not json")).status).toBe(400);
    expect((await call({ action: "setStatus", ids: mine, status: "watching" })).status).toBe(400);
    expect((await call({ action: "explode", ids: mine })).status).toBe(400);
    expect((await call({ action: "delete", ids: [] })).status).toBe(400);
    expect((await call({ action: "delete", ids: Array.from({ length: 501 }, (_, i) => `id${i}`) })).status).toBe(400);
  });

  it("sets status on the user's own titles only", async () => {
    const res = await call({ action: "setStatus", ids: [...mine.slice(0, 2), theirs], status: "completed" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ updated: 2, skipped: 1 });
    expect(await prisma.userMedia.count({ where: { userId: me.id, status: "completed" } })).toBe(2);
    expect((await prisma.userMedia.findUnique({ where: { id: theirs } }))?.status).toBe("plan_to_consume");
  });

  it("sets and clears favorites", async () => {
    await call({ action: "setFavorite", ids: mine, isFavorite: true });
    expect(await prisma.userMedia.count({ where: { userId: me.id, isFavorite: true } })).toBe(3);
    await call({ action: "setFavorite", ids: [mine[0]], isFavorite: false });
    expect(await prisma.userMedia.count({ where: { userId: me.id, isFavorite: true } })).toBe(2);
  });

  it("adds to a list once, in order, and skips titles already there", async () => {
    await prisma.collectionItem.create({ data: { collectionId: myList, userMediaId: mine[1], order: 0 } });
    const res = await call({ action: "addToCollection", ids: [...mine, theirs], collectionId: myList });
    expect(await res.json()).toMatchObject({ updated: 2, alreadyInList: 1, skipped: 1 });
    const items = await prisma.collectionItem.findMany({ where: { collectionId: myList }, orderBy: { order: "asc" } });
    expect(items.map((i) => i.userMediaId)).toEqual([mine[1], mine[0], mine[2]]);
  });

  it("refuses another user's list", async () => {
    const res = await call({ action: "addToCollection", ids: mine, collectionId: theirList });
    expect(res.status).toBe(404);
    expect(await prisma.collectionItem.count({ where: { collectionId: theirList } })).toBe(0);
  });

  it("removes only the user's own titles", async () => {
    const res = await call({ action: "delete", ids: [mine[0], mine[0], theirs] });
    expect(await res.json()).toMatchObject({ updated: 1, skipped: 1 });
    expect(await prisma.userMedia.count({ where: { userId: me.id } })).toBe(2);
    expect(await prisma.userMedia.findUnique({ where: { id: theirs } })).not.toBeNull();
  });
});
