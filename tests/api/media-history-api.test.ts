import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
}));

import { GET as getHistory } from "@/app/api/media/[id]/history/route";
import { POST as postUnits } from "@/app/api/media/[id]/units/route";
import { POST as postEvent } from "@/app/api/media/[id]/events/route";
import { DELETE as deleteEvent } from "@/app/api/media/[id]/events/[eventId]/route";
import { POST as postRewatch } from "@/app/api/media/[id]/rewatch/route";
import { POST as postProvider } from "@/app/api/media/[id]/providers/route";
import { migrateLegacyHistoryForTitle } from "@/lib/db/media-history";

const jsonReq = (body: unknown, method = "POST") =>
  new Request("http://localhost/test", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("v4.0 Media History API (units, events, rewatches, providers, migration)", () => {
  const stamp = Date.now();
  let userA: { id: string };
  let userB: { id: string };
  let anime: { id: string };

  beforeAll(async () => {
    userA = await prisma.user.create({ data: { email: `hist_a_${stamp}@test.local` } });
    userB = await prisma.user.create({ data: { email: `hist_b_${stamp}@test.local` } });
    anime = await prisma.userMedia.create({
      data: {
        userId: userA.id,
        mediaType: "anime",
        externalSource: "anilist",
        externalId: `al-${stamp}`,
        title: "Steins;Gate",
        status: "in_progress",
      },
    });
    await prisma.progressLog.create({
      data: {
        userId: userA.id,
        userMediaId: anime.id,
        field: "watchedEpisodes",
        previousValue: "0",
        newValue: "1",
        note: "Pilot episode",
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
  });

  it("enforces auth (401) and tenant isolation (404)", async () => {
    currentMockUserId = null;
    const unauth = await getHistory(new Request("http://localhost"), {
      params: Promise.resolve({ id: anime.id }),
    });
    expect(unauth.status).toBe(401);

    currentMockUserId = userB.id;
    const cross = await getHistory(new Request("http://localhost"), {
      params: Promise.resolve({ id: anime.id }),
    });
    expect(cross.status).toBe(404);

    const crossUnits = await postUnits(
      jsonReq({ kind: "episode", count: 3 }),
      { params: Promise.resolve({ id: anime.id }) }
    );
    expect(crossUnits.status).toBe(404);
  });

  it("idempotently migrates legacy provider ref & ProgressLog into v4.0 history", async () => {
    currentMockUserId = userA.id;
    const first = await migrateLegacyHistoryForTitle(userA.id, anime.id);
    expect(first.providersCreated).toBe(1);
    expect(first.eventsCreated).toBe(1);

    const second = await migrateLegacyHistoryForTitle(userA.id, anime.id);
    expect(second.providersCreated).toBe(0);
    expect(second.eventsCreated).toBe(0);
  });

  it("creates season/episodes, tracks completion + rewatch + per-unit rating + tombstone undo", async () => {
    currentMockUserId = userA.id;

    // 1. Add Season 1 with 3 episodes
    const unitsRes = await postUnits(
      jsonReq({ kind: "episode", count: 3, parentSeasonNumber: 1 }),
      { params: Promise.resolve({ id: anime.id }) }
    );
    expect(unitsRes.status).toBe(201);
    const afterUnits = (await unitsRes.json()) as {
      units: { id: string; kind: string; number: number }[];
    };
    const ep1 = afterUnits.units.find((u) => u.kind === "episode" && u.number === 1)!;
    const ep2 = afterUnits.units.find((u) => u.kind === "episode" && u.number === 2)!;
    expect(ep1).toBeDefined();
    expect(ep2).toBeDefined();

    // 2. Complete ep1 & ep2 (cycle 1) and rate ep1 = 9.5
    await postEvent(jsonReq({ unitId: ep1.id, type: "completed", cycle: 1 }), {
      params: Promise.resolve({ id: anime.id }),
    });
    const ev2Res = await postEvent(jsonReq({ unitId: ep2.id, type: "completed", cycle: 1 }), {
      params: Promise.resolve({ id: anime.id }),
    });
    const ev2Body = (await ev2Res.json()) as { event: { id: string } };
    await postEvent(jsonReq({ unitId: ep1.id, type: "rated", rating: 9.5, cycle: 1 }), {
      params: Promise.resolve({ id: anime.id }),
    });

    // Cached UserMedia counters should reflect 2/3 episodes
    let media = await prisma.userMedia.findUnique({ where: { id: anime.id } });
    expect(media?.watchedEpisodes).toBe(2);
    expect(media?.totalEpisodes).toBe(3);

    // 3. Start rewatch cycle 2 and rewatch ep1
    const rwRes = await postRewatch(jsonReq({ note: "Second watch" }), {
      params: Promise.resolve({ id: anime.id }),
    });
    expect(rwRes.status).toBe(201);
    const rwBody = (await rwRes.json()) as { cycle: number };
    expect(rwBody.cycle).toBe(2);

    await postEvent(jsonReq({ unitId: ep1.id, type: "completed", cycle: 2 }), {
      params: Promise.resolve({ id: anime.id }),
    });

    media = await prisma.userMedia.findUnique({ where: { id: anime.id } });
    expect(media?.watchedEpisodes).toBe(2);
    expect(media?.repeatCount).toBe(1);

    // 4. Tombstone ep2 completion -> cached counter drops to 1 cleanly
    const delRes = await deleteEvent(new Request("http://localhost", { method: "DELETE" }), {
      params: Promise.resolve({ id: anime.id, eventId: ev2Body.event.id }),
    });
    expect(delRes.status).toBe(200);

    media = await prisma.userMedia.findUnique({ where: { id: anime.id } });
    expect(media?.watchedEpisodes).toBe(1);

    // 5. Add secondary provider reference
    const pRes = await postProvider(
      jsonReq({ provider: "kitsu", externalId: `kt-${stamp}`, url: "https://kitsu.app/anime/steins-gate" }),
      { params: Promise.resolve({ id: anime.id }) }
    );
    expect(pRes.status).toBe(201);
    const pBody = (await pRes.json()) as { providerRefs: { provider: string }[] };
    expect(pBody.providerRefs.map((r) => r.provider)).toContain("kitsu");
  });
});
