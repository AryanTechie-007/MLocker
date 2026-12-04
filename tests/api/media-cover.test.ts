import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { POST as findCover } from "@/app/api/media/[id]/cover/route";
import { searchMedia } from "@/lib/api/unified-search";

const OL_POSTER = "https://covers.openlibrary.org/b/id/471501-L.jpg";
const APPLE_2002 =
  "https://is1-ssl.mzstatic.com/image/thumb/Publication211/v4/91/94/f2/9780743206327.jpg/100x100bb.jpg";

const appleBooksResponse = {
  results: [
    {
      trackId: 111,
      trackName: "Daddy's Little Girl",
      artistName: "Someone Else",
      releaseDate: "2023-03-01T08:00:00Z",
      artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/other/100x100bb.jpg",
    },
    {
      trackId: 222,
      trackName: "Daddy's Little Girl",
      artistName: "Mary Higgins Clark",
      releaseDate: "2002-04-01T08:00:00Z",
      artworkUrl100: APPLE_2002,
      description: "<p>A <b>thriller</b> &amp; more</p>",
      genres: ["Mysteries & Thrillers", "Books"],
      averageUserRating: 4.5,
    },
  ],
};

/** Open Library unreachable; Apple Books answers. */
function mockProviders() {
  global.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("openlibrary.org")) throw new TypeError("fetch failed: ECONNREFUSED");
    if (url.includes("itunes.apple.com") && url.includes("media=ebook")) {
      return new Response(JSON.stringify(appleBooksResponse), { status: 200 });
    }
    return new Response(JSON.stringify({ results: [] }), { status: 200 });
  }) as typeof fetch;
}

const call = (id: string) =>
  findCover(new Request(`http://localhost/api/media/${id}/cover`, { method: "POST" }), {
    params: Promise.resolve({ id }),
  });

describe("POST /api/media/[id]/cover and book search fallback", () => {
  const originalFetch = global.fetch;
  const stamp = Date.now();
  let alice: { id: string };
  let bob: { id: string };
  let book: { id: string; updatedAt: Date };
  let custom: { id: string };

  beforeAll(async () => {
    alice = await prisma.user.create({ data: { email: `alice_cover_${stamp}@test.local` } });
    bob = await prisma.user.create({ data: { email: `bob_cover_${stamp}@test.local` } });
    book = await prisma.userMedia.create({
      data: {
        userId: alice.id,
        mediaType: "novel",
        title: "Daddy’s little girl",
        year: 2002,
        posterUrl: OL_POSTER,
        externalId: "OL13060W",
        externalSource: "openlibrary",
        status: "completed",
        updatedAt: new Date("2026-01-01T00:00:00Z"),
      },
    });
    custom = await prisma.userMedia.create({
      data: { userId: alice.id, mediaType: "novel", title: "My Private Notebook", year: 2020, posterUrl: OL_POSTER },
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    currentMockUserId = null;
  });

  afterAll(async () => {
    await prisma.userMedia.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  });

  it("rejects unauthenticated requests with 401", async () => {
    mockProviders();
    const res = await call(book.id);
    expect(res.status).toBe(401);
  });

  it("returns 404 for another user's item and leaves it untouched", async () => {
    mockProviders();
    currentMockUserId = bob.id;
    const res = await call(book.id);
    expect(res.status).toBe(404);
    const row = await prisma.userMedia.findUnique({ where: { id: book.id } });
    expect(row?.posterUrl).toBe(OL_POSTER);
  });

  it("leaves the poster alone when no source has the same title", async () => {
    mockProviders();
    currentMockUserId = alice.id;
    const res = await call(custom.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ posterUrl: OL_POSTER, replaced: false });
  });

  it("replaces an unreachable Open Library cover with the matching Apple Books edition", async () => {
    mockProviders();
    currentMockUserId = alice.id;
    const res = await call(book.id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.replaced).toBe(true);
    expect(body.posterUrl).toBe(APPLE_2002.replace("100x100bb", "600x900bb"));

    const row = await prisma.userMedia.findUnique({ where: { id: book.id } });
    expect(row?.posterUrl).toBe(body.posterUrl);
    // A cover swap must not reorder "Recently Updated".
    expect(row?.updatedAt.toISOString()).toBe(book.updatedAt.toISOString());
  });

  it("book search still returns results with covers when Open Library is down", async () => {
    mockProviders();
    const results = await searchMedia("daddy's little girl", "novel");
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.mediaType === "novel")).toBe(true);
    const apple = results.find((r) => r.externalSource === "itunes");
    expect(apple?.posterUrl).toContain("600x900bb");
    expect(apple?.overview).toContain("By ");
    expect(apple?.overview).not.toContain("<");
  });
});
