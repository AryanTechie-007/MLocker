import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/api/unified-search", () => ({
  searchCandidatesByType: vi.fn(async () => []),
}));

let mockAuthUserId: string | null = null;
vi.mock("@/lib/device-auth", () => ({
  getTrackingAuth: vi.fn(async () => (mockAuthUserId ? { userId: mockAuthUserId, deviceId: "dev-test" } : null)),
}));

import { POST as quickAdd } from "@/app/api/extension/quick-add/route";

describe("POST /api/extension/quick-add", () => {
  const stamp = Date.now();
  let userA: { id: string };
  let userB: { id: string };

  beforeAll(async () => {
    userA = await prisma.user.create({ data: { email: `qa_a_${stamp}@test.local` } });
    userB = await prisma.user.create({ data: { email: `qa_b_${stamp}@test.local` } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
  });

  it("rejects unauthenticated requests with 401 and invalid payloads with 400", async () => {
    mockAuthUserId = null;
    const unauth = await quickAdd(
      new Request("http://localhost/api/extension/quick-add", {
        method: "POST",
        body: JSON.stringify({ title: "Arrival", mediaType: "movie" }),
      })
    );
    expect(unauth.status).toBe(401);

    mockAuthUserId = userA.id;
    const bad = await quickAdd(
      new Request("http://localhost/api/extension/quick-add", {
        method: "POST",
        body: JSON.stringify({ title: "", mediaType: "podcast" }),
      })
    );
    expect(bad.status).toBe(400);
  });

  it("creates title, attaches trackable source, deduplicates repeats, and skips catalogue domains", async () => {
    mockAuthUserId = userA.id;
    const firstRes = await quickAdd(
      new Request("http://localhost/api/extension/quick-add", {
        method: "POST",
        body: JSON.stringify({
          title: "Frieren",
          mediaType: "anime",
          status: "in_progress",
          url: "https://example-stream.test/watch/frieren/1",
          name: "example-stream.test",
        }),
      })
    );
    expect(firstRes.status).toBe(201);
    const first = (await firstRes.json()) as {
      media: { id: string; title: string };
      created: boolean;
      sourceAttached: boolean;
    };
    expect(first.created).toBe(true);
    expect(first.sourceAttached).toBe(true);

    // Repeat click reuses existing item rather than creating a duplicate
    const dupRes = await quickAdd(
      new Request("http://localhost/api/extension/quick-add", {
        method: "POST",
        body: JSON.stringify({
          title: "frieren!",
          mediaType: "anime",
          url: "https://example-stream.test/watch/frieren/2",
        }),
      })
    );
    expect(dupRes.status).toBe(200);
    const dup = (await dupRes.json()) as { media: { id: string }; created: boolean; sourceAttached: boolean };
    expect(dup.created).toBe(false);
    expect(dup.media.id).toBe(first.media.id);
    expect(dup.sourceAttached).toBe(true);

    // Catalogue site creates the title without adding a tracking link
    const imdbRes = await quickAdd(
      new Request("http://localhost/api/extension/quick-add", {
        method: "POST",
        body: JSON.stringify({
          title: "Arrival",
          mediaType: "movie",
          url: "https://www.imdb.com/title/tt2543164/",
        }),
      })
    );
    expect(imdbRes.status).toBe(201);
    const imdb = (await imdbRes.json()) as { created: boolean; sourceAttached: boolean; sourceReason: string | null };
    expect(imdb.created).toBe(true);
    expect(imdb.sourceAttached).toBe(false);
    expect(imdb.sourceReason).toContain("Catalogue");

    // User B gets their own isolated record
    mockAuthUserId = userB.id;
    const bRes = await quickAdd(
      new Request("http://localhost/api/extension/quick-add", {
        method: "POST",
        body: JSON.stringify({ title: "Frieren", mediaType: "anime" }),
      })
    );
    const bBody = (await bRes.json()) as { media: { id: string }; created: boolean };
    expect(bBody.created).toBe(true);
    expect(bBody.media.id).not.toBe(first.media.id);
  });
});
