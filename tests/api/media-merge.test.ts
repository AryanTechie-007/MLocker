import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextResponse } from "next/server";
import { findDuplicateGroups, computeMergedFields } from "@/lib/domain/duplicates";
import { prisma } from "@/lib/prisma";
import { GET as getDuplicates } from "@/app/api/media/duplicates/route";
import { POST as mergeMedia } from "@/app/api/media/merge/route";

let mockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => mockUserId),
}));

vi.mock("@/lib/sync-events", () => ({
  emitSyncChanged: vi.fn(),
}));

describe("Duplicate detection & merge API", () => {
  const userA = `dup-a-${Date.now()}`;
  const userB = `dup-b-${Date.now()}`;

  beforeEach(async () => {
    mockUserId = userA;
    await prisma.user.upsert({
      where: { id: userA },
      update: {},
      create: { id: userA, email: `${userA}@local.mlocker` },
    });
    await prisma.user.upsert({
      where: { id: userB },
      update: {},
      create: { id: userB, email: `${userB}@local.mlocker` },
    });
  });

  it("rejects unauthenticated requests with 401", async () => {
    mockUserId = null;
    const g = await getDuplicates();
    expect(g.status).toBe(401);

    const m = await mergeMedia(
      new Request("http://localhost/api/media/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ primaryId: "abc12345", duplicateId: "def67890" }),
      })
    );
    expect(m.status).toBe(401);
  });

  it("detects duplicate groups and computes max progress + combined fields", () => {
    const base = {
      year: 2022,
      posterUrl: null,
      overview: null,
      genres: '["Sci-Fi"]',
      tags: '["fav"]',
      status: "in_progress",
      rating: null,
      review: "Good start",
      structuredRatings: null,
      formatTag: null,
      isFavorite: false,
      externalId: null,
      externalSource: "manual",
      totalEpisodes: 10,
      watchedEpisodes: 4,
      totalChapters: null,
      readChapters: null,
      hoursPlayed: null,
      startDate: new Date("2025-01-01"),
      endDate: null,
      createdAt: new Date("2025-01-01"),
      updatedAt: new Date("2025-01-01"),
    };
    const groups = findDuplicateGroups([
      { ...base, id: "id1", mediaType: "anime", title: "The Edgerunners" },
      { ...base, id: "id2", mediaType: "anime", title: "Edgerunners!", watchedEpisodes: 10, status: "completed", rating: 9, isFavorite: true, genres: '["Cyberpunk"]', review: "Masterpiece" },
    ]);
    expect(groups).toHaveLength(1);
    const merged = computeMergedFields(groups[0].items[0], groups[0].items[1]);
    expect(merged.watchedEpisodes).toBe(10);
    expect(merged.status).toBe("completed");
    expect(merged.rating).toBe(9);
    expect(merged.isFavorite).toBe(true);
    expect(merged.review).toContain("Good start");
    expect(merged.review).toContain("Masterpiece");
    expect(JSON.parse(merged.genres!)).toEqual(expect.arrayContaining(["Sci-Fi", "Cyberpunk"]));
  });

  it("blocks cross-tenant merges (IDOR) and merges same-user relations atomically", async () => {
    const p = await prisma.userMedia.create({
      data: { userId: userA, mediaType: "anime", title: "Monster", status: "in_progress", watchedEpisodes: 12, totalEpisodes: 74, rating: 9 },
    });
    const d = await prisma.userMedia.create({
      data: { userId: userA, mediaType: "anime", title: "The Monster", status: "completed", watchedEpisodes: 74, totalEpisodes: 74, isFavorite: true },
    });
    const foreign = await prisma.userMedia.create({
      data: { userId: userB, mediaType: "anime", title: "Monster", status: "plan_to_consume" },
    });

    // Cross-tenant attempt must fail with 404
    const badRes = await mergeMedia(
      new Request("http://localhost/api/media/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ primaryId: p.id, duplicateId: foreign.id }),
      })
    );
    expect(badRes.status).toBe(404);

    // Attach source, collection item, session + event to duplicate
    const col = await prisma.collection.create({ data: { userId: userA, name: "Thrillers" } });
    await prisma.collectionItem.create({ data: { collectionId: col.id, userMediaId: d.id } });
    const src = await prisma.mediaSource.create({
      data: { userMediaId: d.id, name: "Example", url: "https://example.com/monster", normalizedDomain: "example.com", sourceType: "stream" },
    });
    const sess = await prisma.activitySession.create({
      data: { userId: userA, userMediaId: d.id, sourceId: src.id, startedAt: new Date("2025-02-01"), activeSeconds: 600, status: "completed" },
    });
    await prisma.activityEvent.create({
      data: { userId: userA, userMediaId: d.id, sessionId: sess.id, clientNonce: `nonce-${Date.now()}`, durationSeconds: 600, timestamp: new Date("2025-02-01") },
    });

    const okRes: NextResponse = await mergeMedia(
      new Request("http://localhost/api/media/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ primaryId: p.id, duplicateId: d.id }),
      })
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.item.watchedEpisodes).toBe(74);
    expect(body.item.status).toBe("completed");
    expect(body.item.isFavorite).toBe(true);
    expect(body.item.rating).toBe(9);

    expect(await prisma.userMedia.findUnique({ where: { id: d.id } })).toBeNull();
    expect(await prisma.userMedia.findUnique({ where: { id: foreign.id } })).not.toBeNull();
    expect(await prisma.mediaSource.count({ where: { userMediaId: p.id } })).toBe(1);
    expect(await prisma.collectionItem.count({ where: { userMediaId: p.id } })).toBe(1);
    expect(await prisma.activitySession.count({ where: { userMediaId: p.id } })).toBe(1);
    expect(await prisma.activityEvent.count({ where: { userMediaId: p.id, sessionId: sess.id } })).toBe(1);
  });

  it("preserves v4.0 MediaProviderRef, MediaUnit, and MediaEvent across merges", async () => {
    const p = await prisma.userMedia.create({
      data: { userId: userA, mediaType: "anime", title: "Attack on Titan", status: "in_progress", repeatCount: 1 },
    });
    const d = await prisma.userMedia.create({
      data: { userId: userA, mediaType: "anime", title: "Shingeki no Kyojin", status: "completed", repeatCount: 2 },
    });

    await prisma.mediaProviderRef.create({
      data: { userId: userA, userMediaId: p.id, provider: "anilist", externalId: "16498", isPrimary: true },
    });
    await prisma.mediaProviderRef.create({
      data: { userId: userA, userMediaId: d.id, provider: "mal", externalId: "16498" },
    });

    const pUnit = await prisma.mediaUnit.create({
      data: { userId: userA, userMediaId: p.id, unitKey: "anime:s1:episode:1", kind: "episode", number: 1 },
    });
    const dSharedUnit = await prisma.mediaUnit.create({
      data: { userId: userA, userMediaId: d.id, unitKey: "anime:s1:episode:1", kind: "episode", number: 1 },
    });
    const dUniqueUnit = await prisma.mediaUnit.create({
      data: { userId: userA, userMediaId: d.id, unitKey: "anime:s1:episode:2", kind: "episode", number: 2 },
    });
    await prisma.mediaEvent.create({
      data: { userId: userA, userMediaId: d.id, unitId: dSharedUnit.id, type: "completed", cycle: 2 },
    });
    await prisma.mediaEvent.create({
      data: { userId: userA, userMediaId: d.id, unitId: dUniqueUnit.id, type: "rated", cycle: 1, rating: 9.5 },
    });

    const previewRes = await mergeMedia(
      new Request("http://localhost/api/media/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ primaryId: p.id, duplicateId: d.id, dryRun: true }),
      })
    );
    const preview = (await previewRes.json()) as {
      reassignedCounts: { providerRefs: number; units: number; mediaEvents: number };
    };
    expect(preview.reassignedCounts.providerRefs).toBe(1);
    expect(preview.reassignedCounts.units).toBe(2);
    expect(preview.reassignedCounts.mediaEvents).toBe(2);

    const okRes = await mergeMedia(
      new Request("http://localhost/api/media/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ primaryId: p.id, duplicateId: d.id }),
      })
    );
    expect(okRes.status).toBe(200);
    const merged = (await okRes.json()) as { item: { repeatCount: number } };
    expect(merged.item.repeatCount).toBe(2);
    expect(await prisma.mediaProviderRef.count({ where: { userId: userA, userMediaId: p.id } })).toBe(2);
    expect(await prisma.mediaUnit.count({ where: { userId: userA, userMediaId: p.id } })).toBe(2);
    const events = await prisma.mediaEvent.findMany({ where: { userId: userA, userMediaId: p.id } });
    expect(events).toHaveLength(2);
    expect(events.some((e) => e.unitId === pUnit.id && e.type === "completed")).toBe(true);
    expect(events.some((e) => e.unitId === dUniqueUnit.id && e.rating === 9.5)).toBe(true);
  });
});
