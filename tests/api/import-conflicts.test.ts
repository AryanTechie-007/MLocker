import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
}));

import { POST as importRoute } from "@/app/api/data/import/route";

function buildBackupZip(items: unknown[]) {
  const manifest = {
    format: "mlocker-export",
    version: 1,
    exportedAt: "2026-12-27T00:00:00.000Z",
    appVersion: "4.2.0",
    counts: { mediaItems: items.length, sources: 0, collections: 0, sessions: 0 },
  };
  return zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest)),
    "library.json": strToU8(JSON.stringify({ items })),
    "collections.json": strToU8(JSON.stringify({ collections: [] })),
    "sessions.json": strToU8(JSON.stringify({ sessions: [] })),
  });
}

describe("POST /api/data/import v4.2 preview & conflict resolution", () => {
  const stamp = Date.now();
  let userA: { id: string };
  let userB: { id: string };
  let existingA: { id: string };

  beforeAll(async () => {
    userA = await prisma.user.create({ data: { email: `imp_a_${stamp}@test.local` } });
    userB = await prisma.user.create({ data: { email: `imp_b_${stamp}@test.local` } });
    existingA = await prisma.userMedia.create({
      data: {
        userId: userA.id,
        mediaType: "anime",
        title: "Attack on Titan",
        year: 2013,
        status: "in_progress",
        watchedEpisodes: 10,
        genres: JSON.stringify(["Action"]),
        tags: JSON.stringify(["shonen"]),
      },
    });
    // Separate user item with same title must never be touched
    await prisma.userMedia.create({
      data: {
        userId: userB.id,
        mediaType: "anime",
        title: "Attack on Titan",
        year: 2013,
        status: "plan_to_consume",
        watchedEpisodes: 0,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
  });

  it("returns exact conflict diffs and newItems on dryRun=1 without mutating DB", async () => {
    currentMockUserId = userA.id;
    const zip = buildBackupZip([
      {
        ref: "m-conflict",
        mediaType: "anime",
        title: "Attack on Titan",
        year: 2013,
        status: "completed",
        rating: 9.5,
        watchedEpisodes: 87,
        totalEpisodes: 87,
        genres: ["Action", "Dark Fantasy"],
        tags: ["rewatch"],
      },
      {
        ref: "m-new-keep",
        mediaType: "movie",
        title: "Arrival",
        year: 2016,
        status: "completed",
        rating: 9,
      },
      {
        ref: "m-new-skip",
        mediaType: "movie",
        title: "Skip New Movie",
        year: 2020,
        status: "plan_to_consume",
      },
    ]);

    const res = await importRoute(
      new Request("http://localhost/api/data/import?dryRun=1", {
        method: "POST",
        body: zip,
        headers: { "X-Import-Filename": "backup.zip" },
      })
    );
    expect(res.status).toBe(200);
    const { summary } = (await res.json()) as {
      summary: {
        dryRun: boolean;
        mediaAdded: number;
        mediaUpdated: number;
        mediaAlreadyPresent: number;
        conflicts: Array<{ ref: string; existingId: string; diffFields: string[] }>;
        newItems: Array<{ ref: string; title: string }>;
      };
    };
    expect(summary.dryRun).toBe(true);
    expect(summary.mediaAdded).toBe(2);
    expect(summary.mediaAlreadyPresent).toBe(1);
    expect(summary.mediaUpdated).toBe(0);
    expect(summary.conflicts).toHaveLength(1);
    expect(summary.conflicts[0].existingId).toBe(existingA.id);
    expect(summary.conflicts[0].diffFields).toContain("status");
    expect(summary.conflicts[0].diffFields).toContain("progress");
    expect(summary.newItems.map((i) => i.ref)).toEqual(["m-new-keep", "m-new-skip"]);

    const unchanged = await prisma.userMedia.findUniqueOrThrow({ where: { id: existingA.id } });
    expect(unchanged.watchedEpisodes).toBe(10);
  });

  it("applies multipart merge resolution & per-item new skip with tenant isolation", async () => {
    currentMockUserId = userA.id;
    const zip = buildBackupZip([
      {
        ref: "m-conflict",
        mediaType: "anime",
        title: "Attack on Titan",
        year: 2013,
        status: "completed",
        rating: 9.5,
        watchedEpisodes: 87,
        totalEpisodes: 87,
        genres: ["Action", "Dark Fantasy"],
        tags: ["rewatch"],
      },
      {
        ref: "m-new-keep",
        mediaType: "movie",
        title: "Arrival",
        year: 2016,
        status: "completed",
        rating: 9,
      },
      {
        ref: "m-new-skip",
        mediaType: "movie",
        title: "Skip New Movie",
        year: 2020,
        status: "plan_to_consume",
      },
    ]);

    const form = new FormData();
    form.set("file", new File([zip], "backup.zip", { type: "application/zip" }));
    form.set("defaultConflict", "skip");
    form.set(
      "resolutions",
      JSON.stringify({
        "m-conflict": "merge",
        "m-new-keep": "add",
        "m-new-skip": "skip",
      })
    );

    const res = await importRoute(
      new Request("http://localhost/api/data/import", {
        method: "POST",
        body: form,
      })
    );
    expect(res.status).toBe(200);
    const { summary } = (await res.json()) as {
      summary: { mediaAdded: number; mediaUpdated: number; mediaSkippedByUser: number };
    };
    expect(summary.mediaAdded).toBe(1);
    expect(summary.mediaUpdated).toBe(1);
    expect(summary.mediaSkippedByUser).toBe(1);

    const updatedA = await prisma.userMedia.findUniqueOrThrow({ where: { id: existingA.id } });
    expect(updatedA.status).toBe("completed");
    expect(updatedA.watchedEpisodes).toBe(87);
    expect(updatedA.rating).toBe(9.5);
    expect(JSON.parse(updatedA.genres ?? "[]")).toEqual(["Action", "Dark Fantasy"]);
    expect(JSON.parse(updatedA.tags ?? "[]")).toEqual(["shonen", "rewatch"]);

    const arrival = await prisma.userMedia.findFirst({ where: { userId: userA.id, title: "Arrival" } });
    const skipped = await prisma.userMedia.findFirst({ where: { userId: userA.id, title: "Skip New Movie" } });
    expect(arrival).not.toBeNull();
    expect(skipped).toBeNull();

    // User B was untouched
    const userBItem = await prisma.userMedia.findFirstOrThrow({ where: { userId: userB.id } });
    expect(userBItem.status).toBe("plan_to_consume");
    expect(userBItem.watchedEpisodes).toBe(0);
  });

  it("rejects invalid conflict strategies cleanly with 400", async () => {
    currentMockUserId = userA.id;
    const res = await importRoute(
      new Request("http://localhost/api/data/import?defaultConflict=nuke", {
        method: "POST",
        body: buildBackupZip([]),
      })
    );
    expect(res.status).toBe(400);
  });
});
