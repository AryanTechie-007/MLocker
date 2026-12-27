import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
}));

import {
  GET as getFeedback,
  POST as postFeedback,
  DELETE as deleteFeedback,
} from "@/app/api/recommendations/feedback/route";
import {
  GET as getReleases,
  POST as postRelease,
  DELETE as deleteRelease,
} from "@/app/api/releases/route";
import { GET as getDiscover } from "@/app/api/discover/route";

describe("v4.1 Decision Engine APIs (feedback, releases, discover)", () => {
  const stamp = Date.now();
  let userA: { id: string };
  let userB: { id: string };
  let mediaA1: { id: string };
  let mediaA2: { id: string };
  let mediaB1: { id: string };

  beforeAll(async () => {
    userA = await prisma.user.create({ data: { email: `dec_a_${stamp}@test.local` } });
    userB = await prisma.user.create({ data: { email: `dec_b_${stamp}@test.local` } });

    mediaA1 = await prisma.userMedia.create({
      data: {
        userId: userA.id,
        mediaType: "movie",
        title: "Skip Candidate",
        genres: JSON.stringify(["Action"]),
        status: "plan_to_consume",
        rating: 9,
      },
    });
    mediaA2 = await prisma.userMedia.create({
      data: {
        userId: userA.id,
        mediaType: "anime",
        title: "Atmospheric Pick",
        genres: JSON.stringify(["Cyberpunk", "Sci-Fi", "Mystery"]),
        status: "plan_to_consume",
        totalEpisodes: 4,
        watchedEpisodes: 0,
        rating: 8.5,
      },
    });
    mediaB1 = await prisma.userMedia.create({
      data: {
        userId: userB.id,
        mediaType: "movie",
        title: "Other User Movie",
        status: "plan_to_consume",
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
  });

  it("enforces 401 on unauthenticated feedback and release requests", async () => {
    currentMockUserId = null;
    expect((await getFeedback()).status).toBe(401);
    expect(
      (
        await postFeedback(
          new Request("http://localhost/api/recommendations/feedback", {
            method: "POST",
            body: JSON.stringify({ id: mediaA1.id, kind: "not_interested" }),
          })
        )
      ).status
    ).toBe(401);
    expect((await deleteFeedback(new Request("http://localhost/api/recommendations/feedback?all=1"))).status).toBe(401);
    expect((await getReleases()).status).toBe(401);
    expect(
      (
        await postRelease(
          new Request("http://localhost/api/releases", {
            method: "POST",
            body: JSON.stringify({ title: "Test", scheduledAt: "2027-01-15T00:00:00.000Z" }),
          })
        )
      ).status
    ).toBe(401);
  });

  it("validates feedback payloads, applies snooze and filtering in /api/discover, and resets", async () => {
    currentMockUserId = userA.id;

    const bad = await postFeedback(
      new Request("http://localhost/api/recommendations/feedback", {
        method: "POST",
        body: JSON.stringify({ kind: "bogus_kind" }),
      })
    );
    expect(bad.status).toBe(400);

    // Hide mediaA1
    const hideRes = await postFeedback(
      new Request("http://localhost/api/recommendations/feedback", {
        method: "POST",
        body: JSON.stringify({
          id: mediaA1.id,
          title: "Skip Candidate",
          mediaType: "movie",
          kind: "not_interested",
          genres: ["Action"],
        }),
      })
    );
    expect(hideRes.status).toBe(200);

    // Boost mediaA2 & verify snooze fields
    const snoozeRes = await postFeedback(
      new Request("http://localhost/api/recommendations/feedback", {
        method: "POST",
        body: JSON.stringify({
          id: "temp-snooze",
          title: "Later Movie",
          mediaType: "movie",
          kind: "not_in_mood",
          snoozeDays: 7,
        }),
      })
    );
    const snoozeBody = (await snoozeRes.json()) as {
      feedback: Array<{ key: string; snoozeUntilMs: number | null }>;
      summary: { hiddenCount: number; snoozedCount: number };
    };
    expect(snoozeBody.summary.hiddenCount).toBe(1);
    expect(snoozeBody.summary.snoozedCount).toBe(1);
    expect(snoozeBody.feedback.find((f) => f.key === "id:temp-snooze")?.snoozeUntilMs).toBeGreaterThan(Date.now());

    // Prefer shorter global flag
    const shortRes = await postFeedback(
      new Request("http://localhost/api/recommendations/feedback", {
        method: "POST",
        body: JSON.stringify({ kind: "want_shorter" }),
      })
    );
    const shortBody = (await shortRes.json()) as { summary: { preferShorter: boolean } };
    expect(shortBody.summary.preferShorter).toBe(true);

    // Discover respects hidden item, mood boost, and time filter
    const discRes = await getDiscover(
      new Request("http://localhost/api/discover?mode=finish_backlog&mood=atmospheric&maxMinutes=180")
    );
    expect(discRes.status).toBe(200);
    const discBody = (await discRes.json()) as {
      mood: string | null;
      feedbackSummary: { hiddenCount: number; snoozedCount: number; preferShorter: boolean };
      results: Array<{ id: string; reasons: string[] }>;
    };
    expect(discBody.mood).toBe("atmospheric");
    expect(discBody.feedbackSummary.hiddenCount).toBe(1);
    expect(discBody.results.some((r) => r.id === mediaA1.id)).toBe(false);
    const match = discBody.results.find((r) => r.id === mediaA2.id);
    expect(match).toBeDefined();
    expect(match?.reasons).toContain("Matches Atmospheric mood");
    expect(match?.reasons).toContain("Short commitment");

    // Reset all feedback
    const delRes = await deleteFeedback(
      new Request("http://localhost/api/recommendations/feedback?all=1", { method: "DELETE" })
    );
    expect(delRes.status).toBe(200);
    const getBody = (await (await getFeedback()).json()) as { feedback: unknown[] };
    expect(getBody.feedback).toHaveLength(0);
  });

  it("enforces tenant isolation for release reminders", async () => {
    currentMockUserId = userA.id;

    // Cannot link another user's media item
    const crossLink = await postRelease(
      new Request("http://localhost/api/releases", {
        method: "POST",
        body: JSON.stringify({
          title: "Stolen Release",
          scheduledAt: "2027-02-01T12:00:00.000Z",
          userMediaId: mediaB1.id,
        }),
      })
    );
    expect(crossLink.status).toBe(404);

    // Valid release reminder for userA
    const createdRes = await postRelease(
      new Request("http://localhost/api/releases", {
        method: "POST",
        body: JSON.stringify({
          title: "Season 2 Premiere",
          scheduledAt: "2027-02-01T12:00:00.000Z",
          userMediaId: mediaA2.id,
          notes: "Episode 1 airs",
        }),
      })
    );
    expect(createdRes.status).toBe(201);
    const { release } = (await createdRes.json()) as { release: { id: string; title: string } };
    expect(release.title).toBe("Season 2 Premiere");

    // userB cannot see or delete userA's release reminder
    currentMockUserId = userB.id;
    const bList = (await (await getReleases()).json()) as { releases: unknown[] };
    expect(bList.releases).toHaveLength(0);
    const crossDel = await deleteRelease(
      new Request(`http://localhost/api/releases?id=${release.id}`, { method: "DELETE" })
    );
    expect(crossDel.status).toBe(404);

    // userA deletes cleanly
    currentMockUserId = userA.id;
    const okDel = await deleteRelease(
      new Request(`http://localhost/api/releases?id=${release.id}`, { method: "DELETE" })
    );
    expect(okDel.status).toBe(200);
  });
});
