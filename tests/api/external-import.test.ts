import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import type { MediaSearchResult } from "@/lib/api/types";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const search = vi.fn(async (_query: string, _type: string): Promise<MediaSearchResult[]> => []);
vi.mock("@/lib/api/unified-search", () => ({
  searchCandidatesByType: (q: string, t: string) => search(q, t),
}));

import { POST as importData } from "@/app/api/data/import/route";
import { POST as enrich } from "@/app/api/media/enrich/route";

const GOODREADS =
  "Book Id,Title,Author,My Rating,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Exclusive Shelf,My Review\n" +
  "10,Dune,Frank Herbert,5,2005,1965,2021/01/01,2020/01/01,,read,\n" +
  "11,Brand New Book,A Writer,0,,,,2020/01/01,,to-read,\n";
const LETTERBOXD = "Date,Name,Year,Letterboxd URI\n2024-01-02,Past Lives,2023,https://boxd.it/ccc\n";
const MAL = `<?xml version="1.0"?><myanimelist><anime><series_animedb_id>52991</series_animedb_id><series_title>Frieren</series_title><series_episodes>28</series_episodes><my_watched_episodes>3</my_watched_episodes><my_score>9</my_score><my_status>Watching</my_status></anime></myanimelist>`;

function upload(text: string, fileName: string, dryRun = false) {
  return importData(
    new Request(`http://localhost/api/data/import${dryRun ? "?dryRun=1" : ""}`, {
      method: "POST",
      headers: { "Content-Type": "text/csv", "X-Import-Filename": encodeURIComponent(fileName) },
      body: text,
    })
  );
}

const enrichCall = (cursor?: string | null) =>
  enrich(
    new Request("http://localhost/api/media/enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cursor === undefined ? {} : { cursor }),
    })
  );

function candidate(over: Partial<MediaSearchResult>): MediaSearchResult {
  return {
    externalId: "x",
    externalSource: "openlibrary",
    mediaType: "novel",
    title: "",
    posterUrl: null,
    year: null,
    genres: [],
    overview: "",
    externalRating: null,
    ...over,
  };
}

describe("Importing Letterboxd, Goodreads and MyAnimeList files", () => {
  const stamp = Date.now();
  let alice: { id: string };
  let bob: { id: string };

  beforeAll(async () => {
    alice = await prisma.user.create({ data: { email: `alice_ext_${stamp}@test.local` } });
    bob = await prisma.user.create({ data: { email: `bob_ext_${stamp}@test.local` } });
    // Alice already has Dune, saved without a year.
    await prisma.userMedia.create({
      data: { userId: alice.id, mediaType: "novel", title: "Dune", status: "in_progress" },
    });
  });

  afterAll(async () => {
    const ids = [alice.id, bob.id];
    await prisma.mediaSource.deleteMany({ where: { userMedia: { userId: { in: ids } } } });
    await prisma.userMedia.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  });

  beforeEach(() => {
    search.mockReset();
    search.mockImplementation(async () => []);
  });

  it("rejects signed-out uploads", async () => {
    currentMockUserId = null;
    expect((await upload(GOODREADS, "goodreads_library_export.csv")).status).toBe(401);
  });

  it("previews without writing, then imports a Goodreads CSV", async () => {
    currentMockUserId = alice.id;
    const preview = await upload(GOODREADS, "goodreads_library_export.csv", true);
    expect(preview.status).toBe(200);
    const pBody = await preview.json();
    expect(pBody.format).toBe("goodreads");
    expect(pBody.summary).toMatchObject({ dryRun: true, mediaAdded: 1, mediaAlreadyPresent: 1 });
    expect(await prisma.userMedia.count({ where: { userId: alice.id } })).toBe(1);

    const res = await upload(GOODREADS, "goodreads_library_export.csv");
    const body = await res.json();
    expect(body.summary).toMatchObject({ dryRun: false, mediaAdded: 1, mediaAlreadyPresent: 1 });

    // The existing year-less Dune was matched, not duplicated or changed.
    const dunes = await prisma.userMedia.findMany({ where: { userId: alice.id, title: "Dune" } });
    expect(dunes).toHaveLength(1);
    expect(dunes[0].status).toBe("in_progress");

    const added = await prisma.userMedia.findFirstOrThrow({
      where: { userId: alice.id, title: "Brand New Book" },
      include: { sources: true },
    });
    expect(added).toMatchObject({ externalSource: "goodreads", externalId: null, status: "plan_to_consume" });
    expect(added.sources[0].url).toBe("https://www.goodreads.com/book/show/11");
  });

  it("imports Letterboxd and MyAnimeList files", async () => {
    currentMockUserId = bob.id;
    const lb = await (await upload(LETTERBOXD, "watched.csv")).json();
    expect(lb).toMatchObject({ format: "letterboxd", summary: { mediaAdded: 1 } });
    const mal = await (await upload(MAL, "animelist.xml")).json();
    expect(mal).toMatchObject({ format: "myanimelist", summary: { mediaAdded: 1 } });
    const frieren = await prisma.userMedia.findFirstOrThrow({ where: { userId: bob.id, title: "Frieren" } });
    expect(frieren).toMatchObject({ mediaType: "anime", watchedEpisodes: 3, totalEpisodes: 28, rating: 9 });
  });

  it("explains unrecognised files with a 400", async () => {
    currentMockUserId = bob.id;
    const res = await upload("just,some\nrandom,data\n", "notes.csv");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/recognise|Letterboxd|Goodreads/);
  });

  describe("POST /api/media/enrich", () => {
    it("rejects signed-out calls", async () => {
      currentMockUserId = null;
      expect((await enrichCall()).status).toBe(401);
      expect(search).not.toHaveBeenCalled();
    });

    it("adds covers and details to the user's own imported titles only", async () => {
      // Bob has an imported title with the same name: it must not be touched by Alice's pass.
      await prisma.userMedia.create({
        data: { userId: bob.id, mediaType: "novel", title: "Brand New Book", externalSource: "goodreads" },
      });
      search.mockImplementation(async (q: string) =>
        q === "Brand New Book"
          ? [
              candidate({ title: "Brand New Bookshop Stories", posterUrl: "https://covers.openlibrary.org/b/id/9-L.jpg", externalId: "OL9W" }),
              candidate({
                title: "Brand New Book",
                year: 2019,
                posterUrl: "https://covers.openlibrary.org/b/id/1-L.jpg",
                externalId: "OL1W",
                genres: ["Fiction"],
                overview: "A story.",
              }),
            ]
          : []
      );

      currentMockUserId = alice.id;
      const before = await prisma.userMedia.findFirstOrThrow({ where: { userId: alice.id, title: "Brand New Book" } });
      let cursor: string | null | undefined = undefined;
      let rounds = 0;
      let done = false;
      while (!done && rounds++ < 10) {
        const res = await enrichCall(cursor);
        expect(res.status).toBe(200);
        const body = await res.json();
        cursor = body.nextCursor;
        done = body.done;
      }
      expect(done).toBe(true);

      const after = await prisma.userMedia.findUniqueOrThrow({ where: { id: before.id } });
      expect(after).toMatchObject({
        posterUrl: "https://covers.openlibrary.org/b/id/1-L.jpg",
        year: 2019,
        genres: JSON.stringify(["Fiction"]),
        overview: "A story.",
        externalId: "OL1W",
        externalSource: "openlibrary",
        status: "plan_to_consume",
      });
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());

      // v1.8.0: any poster-less title owned by the caller (including manual) can be enriched,
      // while other users' libraries remain strictly untouched.
      expect(search).toHaveBeenCalledWith("Brand New Book", "novel");
      const bobs = await prisma.userMedia.findFirstOrThrow({ where: { userId: bob.id, title: "Brand New Book" } });
      expect(bobs.posterUrl).toBeNull();
    });

    it("does not adopt a catalogue id the user already has on another title", async () => {
      currentMockUserId = bob.id;
      await prisma.userMedia.create({
        data: { userId: bob.id, mediaType: "anime", title: "Frieren (TV)", externalId: "46474", externalSource: "kitsu" },
      });
      search.mockImplementation(async () => [
        candidate({ mediaType: "anime", title: "Frieren", externalSource: "kitsu", externalId: "46474", posterUrl: "https://media.kitsu.app/p.jpg" }),
      ]);
      const body = await (await enrichCall()).json();
      expect(body.updated).toBeGreaterThanOrEqual(1);
      const frieren = await prisma.userMedia.findFirstOrThrow({ where: { userId: bob.id, title: "Frieren" } });
      expect(frieren.posterUrl).toBe("https://media.kitsu.app/p.jpg");
      expect(frieren.externalId).toBeNull();
      expect(frieren.externalSource).toBe("myanimelist");
    });

    it("rejects an oversized cursor", async () => {
      currentMockUserId = bob.id;
      expect((await enrichCall("x".repeat(200))).status).toBe(400);
    });
  });
});
