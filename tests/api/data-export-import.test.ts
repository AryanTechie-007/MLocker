import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { zipSync, strToU8, unzipSync, strFromU8 } from "fflate";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { GET as exportData } from "@/app/api/data/export/route";
import { POST as importData } from "@/app/api/data/import/route";

async function exportZip(): Promise<Uint8Array> {
  const res = await exportData();
  expect(res.status).toBe(200);
  expect(res.headers.get("Content-Type")).toBe("application/zip");
  return new Uint8Array(await res.arrayBuffer());
}

function importRequest(bytes: Uint8Array, dryRun = false): Request {
  return new Request(`http://localhost/api/data/import${dryRun ? "?dryRun=1" : ""}`, {
    method: "POST",
    headers: { "Content-Type": "application/zip" },
    body: bytes as unknown as BodyInit,
  });
}

function zipOf(files: Record<string, unknown>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, value] of Object.entries(files)) {
    entries[name] = strToU8(typeof value === "string" ? value : JSON.stringify(value));
  }
  return zipSync(entries);
}

const manifest = { format: "mlocker-export", version: 1 };

async function countFor(userId: string) {
  const [media, sources, collections, items, sessions] = await Promise.all([
    prisma.userMedia.count({ where: { userId } }),
    prisma.mediaSource.count({ where: { userMedia: { userId } } }),
    prisma.collection.count({ where: { userId } }),
    prisma.collectionItem.count({ where: { collection: { userId } } }),
    prisma.activitySession.count({ where: { userId } }),
  ]);
  return { media, sources, collections, items, sessions };
}

describe("Library export / import (.zip)", () => {
  const stamp = Date.now();
  let alice: { id: string };
  let bob: { id: string };
  let carol: { id: string };

  beforeAll(async () => {
    alice = await prisma.user.create({ data: { email: `alice_export_${stamp}@test.local` } });
    bob = await prisma.user.create({ data: { email: `bob_export_${stamp}@test.local` } });
    carol = await prisma.user.create({ data: { email: `carol_export_${stamp}@test.local` } });

    const frieren = await prisma.userMedia.create({
      data: {
        userId: alice.id,
        mediaType: "anime",
        title: "Frieren",
        externalId: "46474",
        externalSource: "kitsu",
        posterUrl: "https://media.kitsu.app/poster.jpg",
        year: 2023,
        genres: JSON.stringify(["Adventure", "Fantasy"]),
        status: "in_progress",
        rating: 9.5,
        review: "=HYPERLINK(\"http://evil\") lovely",
        isFavorite: true,
        totalEpisodes: 28,
        watchedEpisodes: 12,
        tags: "cozy, elves",
      },
    });
    const manualBook = await prisma.userMedia.create({
      data: { userId: alice.id, mediaType: "novel", title: "My Notebook", status: "completed" },
    });
    const source = await prisma.mediaSource.create({
      data: {
        userMediaId: frieren.id,
        name: "Crunchyroll",
        url: "https://www.crunchyroll.com/series/frieren",
        normalizedDomain: "crunchyroll.com",
        sourceType: "stream",
      },
    });
    const col = await prisma.collection.create({ data: { userId: alice.id, name: "Comfort" } });
    await prisma.collectionItem.create({ data: { collectionId: col.id, userMediaId: frieren.id, order: 1 } });
    await prisma.collectionItem.create({ data: { collectionId: col.id, userMediaId: manualBook.id, order: 2 } });
    await prisma.activitySession.create({
      data: {
        userId: alice.id,
        userMediaId: frieren.id,
        sourceId: source.id,
        startedAt: new Date("2026-11-01T10:00:00Z"),
        endedAt: new Date("2026-11-01T10:30:00Z"),
        activeSeconds: 1500,
        status: "completed",
        closeReason: "user_stop",
      },
    });
    // A session still marked active must come back as history, not as running.
    await prisma.activitySession.create({
      data: {
        userId: alice.id,
        userMediaId: manualBook.id,
        startedAt: new Date("2026-11-02T10:00:00Z"),
        activeSeconds: 60,
        status: "active",
      },
    });

    // Bob has his own data that must never appear in Alice's export.
    await prisma.userMedia.create({
      data: { userId: bob.id, mediaType: "game", title: "Bob Secret Game", status: "in_progress" },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id, carol.id] } } });
  });

  beforeEach(() => {
    currentMockUserId = null;
  });

  it("rejects unauthenticated export and import with 401", async () => {
    expect((await exportData()).status).toBe(401);
    expect((await importData(importRequest(zipOf({ "manifest.json": manifest })))).status).toBe(401);
  });

  it("exports only the requesting user's data, with a readable CSV", async () => {
    currentMockUserId = alice.id;
    const files = unzipSync(await exportZip());
    const names = Object.keys(files).sort();
    expect(names).toEqual(
      [
        "README.txt",
        "collections.json",
        "history.json",
        "library.csv",
        "library.json",
        "manifest.json",
        "preferences.json",
        "sessions.json",
      ].sort()
    );

    const library = JSON.parse(strFromU8(files["library.json"]));
    const titles = library.items.map((i: { title: string }) => i.title);
    expect(titles).toEqual(["Frieren", "My Notebook"]);
    expect(JSON.stringify(library)).not.toContain("Bob Secret Game");

    const frieren = library.items[0];
    expect(frieren.genres).toEqual(["Adventure", "Fantasy"]);
    expect(frieren.tags).toEqual(["cozy", "elves"]); // legacy comma list normalised
    expect(frieren.sources[0].url).toBe("https://www.crunchyroll.com/series/frieren");

    const csv = strFromU8(files["library.csv"]);
    expect(csv.split("\r\n")[0]).toContain("Title,Type,Status");
    expect(csv).toContain("Frieren,anime,in_progress");
    // Formula injection neutralised for spreadsheet apps
    expect(csv).toContain("'=HYPERLINK");

    const m = JSON.parse(strFromU8(files["manifest.json"]));
    expect(m).toMatchObject({ format: "mlocker-export", version: 1, counts: { mediaItems: 2, sessions: 2 } });
  });

  it("previews (dry run) without writing, then restores everything into a fresh account", async () => {
    currentMockUserId = alice.id;
    const zip = await exportZip();

    currentMockUserId = carol.id;
    const previewRes = await importData(importRequest(zip, true));
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()).summary;
    expect(preview).toMatchObject({ dryRun: true, mediaAdded: 2, sourcesAdded: 1, collectionsAdded: 1, sessionsAdded: 2 });
    expect(await countFor(carol.id)).toEqual({ media: 0, sources: 0, collections: 0, items: 0, sessions: 0 });

    const res = await importData(importRequest(zip));
    expect(res.status).toBe(200);
    const summary = (await res.json()).summary;
    expect(summary).toMatchObject({
      dryRun: false,
      mediaAdded: 2,
      mediaAlreadyPresent: 0,
      sourcesAdded: 1,
      collectionsAdded: 1,
      collectionItemsAdded: 2,
      sessionsAdded: 2,
    });
    expect(await countFor(carol.id)).toEqual({ media: 2, sources: 1, collections: 1, items: 2, sessions: 2 });

    const restored = await prisma.userMedia.findFirst({
      where: { userId: carol.id, title: "Frieren" },
      include: { sources: true },
    });
    expect(restored).toMatchObject({
      externalId: "46474",
      watchedEpisodes: 12,
      rating: 9.5,
      isFavorite: true,
      status: "in_progress",
    });
    // Restored session links to the restored source, and no session is left running.
    const sessions = await prisma.activitySession.findMany({ where: { userId: carol.id } });
    expect(sessions.find((s) => s.activeSeconds === 1500)?.sourceId).toBe(restored!.sources[0].id);
    expect(sessions.every((s) => s.status !== "active" && s.status !== "paused")).toBe(true);

    // Alice's own data is untouched.
    expect((await countFor(alice.id)).media).toBe(2);
  });

  it("is idempotent: importing the same file twice adds nothing the second time", async () => {
    currentMockUserId = alice.id;
    const zip = await exportZip();
    currentMockUserId = carol.id;
    const before = await countFor(carol.id);

    const res = await importData(importRequest(zip));
    const summary = (await res.json()).summary;
    expect(summary).toMatchObject({
      mediaAdded: 0,
      mediaAlreadyPresent: 2,
      sourcesAdded: 0,
      collectionsAdded: 0,
      collectionItemsAdded: 0,
      sessionsAdded: 0,
      sessionsAlreadyPresent: 2,
    });
    expect(await countFor(carol.id)).toEqual(before);
  });

  it("never modifies an existing item when importing a matching one", async () => {
    currentMockUserId = bob.id;
    const own = await prisma.userMedia.create({
      data: { userId: bob.id, mediaType: "anime", title: "frieren!", year: 2023, status: "dropped", rating: 2 },
    });
    const zip = zipOf({
      "manifest.json": manifest,
      "library.json": {
        items: [{ ref: "x1", mediaType: "anime", title: "Frieren", year: 2023, status: "completed", rating: 10 }],
      },
    });
    const summary = (await (await importData(importRequest(zip))).json()).summary;
    expect(summary).toMatchObject({ mediaAdded: 0, mediaAlreadyPresent: 1 });
    expect(await prisma.userMedia.findUnique({ where: { id: own.id } })).toMatchObject({
      status: "dropped",
      rating: 2,
    });
  });

  it("ignores IDs in the file: a collection entry can never point at another user's item", async () => {
    const bobItem = await prisma.userMedia.findFirstOrThrow({ where: { userId: bob.id, title: "Bob Secret Game" } });
    currentMockUserId = carol.id;
    const zip = zipOf({
      "manifest.json": manifest,
      "library.json": { items: [] },
      "collections.json": { collections: [{ name: "Heist", items: [{ mediaRef: bobItem.id, order: 0 }] }] },
      "sessions.json": {
        sessions: [{ mediaRef: bobItem.id, startedAt: "2026-11-01T00:00:00Z", activeSeconds: 10 }],
      },
    });
    const summary = (await (await importData(importRequest(zip))).json()).summary;
    expect(summary).toMatchObject({ collectionItemsAdded: 0, sessionsAdded: 0 });
    expect(await prisma.collectionItem.count({ where: { userMediaId: bobItem.id } })).toBe(0);
    expect(await prisma.activitySession.count({ where: { userMediaId: bobItem.id } })).toBe(0);
  });

  it("skips invalid records and unsafe links but imports the rest", async () => {
    currentMockUserId = bob.id;
    const zip = zipOf({
      "manifest.json": manifest,
      "library.json": {
        items: [
          {
            ref: "good",
            mediaType: "book",
            title: "Valid Book",
            posterUrl: "javascript:alert(1)",
            rating: 7,
            sources: [
              { name: "Good", url: "https://example.com/read" },
              { name: "Bad", url: "file:///C:/Windows/system32" },
            ],
          },
          { ref: "bad-type", mediaType: "podcast", title: "Nope" },
          { ref: "bad-rating", mediaType: "movie", title: "Too Good", rating: 99 },
          { ref: "good", mediaType: "movie", title: "Duplicate ref" },
        ],
      },
    });
    const summary = (await (await importData(importRequest(zip))).json()).summary;
    expect(summary.mediaAdded).toBe(1);
    expect(summary.sourcesAdded).toBe(1);
    expect(summary.skippedRecords).toBe(4);
    const book = await prisma.userMedia.findFirstOrThrow({
      where: { userId: bob.id, title: "Valid Book" },
      include: { sources: true },
    });
    expect(book.mediaType).toBe("novel"); // "book" alias normalised
    expect(book.posterUrl).toBeNull(); // unsafe URL dropped
    expect(book.sources.map((s) => s.url)).toEqual(["https://example.com/read"]);
  });

  it("accepts a backup that was unzipped and re-zipped inside a folder", async () => {
    currentMockUserId = bob.id;
    const zip = zipOf({
      "my-backup/manifest.json": manifest,
      "my-backup/library.json": { items: [{ ref: "r", mediaType: "tv", title: "Rezipped Show" }] },
      "__MACOSX/my-backup/._library.json": "junk",
    });
    const summary = (await (await importData(importRequest(zip))).json()).summary;
    expect(summary.mediaAdded).toBe(1);
  });

  it("reads archives whose entries are stored uncompressed", async () => {
    currentMockUserId = bob.id;
    const stored = zipSync(
      {
        "manifest.json": strToU8(JSON.stringify(manifest)),
        "library.json": strToU8(JSON.stringify({ items: [{ ref: "s", mediaType: "manga", title: "Stored Manga" }] })),
      },
      { level: 0 }
    );
    const summary = (await (await importData(importRequest(stored))).json()).summary;
    expect(summary.mediaAdded).toBe(1);
  });

  it.each([
    ["an unrecognised file", strToU8("hello world"), "doesn't recognise this file"],
    ["an empty body", new Uint8Array(), "empty"],
    ["a zip without a manifest", zipOf({ "library.json": { items: [] } }), "doesn't recognise this file"],
    ["a manifest from the future", zipOf({ "manifest.json": { format: "mlocker-export", version: 99 } }), "newer version"],
    ["broken JSON", zipOf({ "manifest.json": manifest, "library.json": "{oops" }), "not valid JSON"],
    ["a wrongly shaped library", zipOf({ "manifest.json": manifest, "library.json": { items: "nope" } }), "malformed"],
  ])("rejects %s with a clear 400 and changes nothing", async (_label, bytes, message) => {
    currentMockUserId = bob.id;
    const before = await countFor(bob.id);
    const res = await importData(importRequest(bytes));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("INVALID_IMPORT_FILE");
    expect(body.error).toContain(message);
    expect(await countFor(bob.id)).toEqual(before);
  });

  it("refuses a zip bomb (tiny archive that expands past the limit)", async () => {
    currentMockUserId = bob.id;
    // ~70 MB of a repeated byte compresses to well under 1 MB.
    const huge = new Uint8Array(70 * 1024 * 1024).fill(0x20);
    const bomb = zipSync({ "manifest.json": strToU8(JSON.stringify(manifest)), "library.json": huge }, { level: 9 });
    expect(bomb.byteLength).toBeLessThan(1024 * 1024);
    const res = await importData(importRequest(bomb));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/too large|expands/);
  });

  it("rejects an upload over the size limit with 413", async () => {
    currentMockUserId = bob.id;
    const big = new Uint8Array(26 * 1024 * 1024);
    big.set([0x50, 0x4b, 0x03, 0x04]);
    const res = await importData(importRequest(big));
    expect(res.status).toBe(413);
  });
});
