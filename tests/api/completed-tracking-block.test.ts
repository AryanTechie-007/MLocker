import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { GET as listSources } from "@/app/api/extension/sources/route";
import { POST as startSession } from "@/app/api/sessions/route";
import { POST as syncOffline } from "@/app/api/sessions/offline/route";
import { POST as heartbeat } from "@/app/api/sessions/heartbeat/route";
import { PATCH as patchMedia } from "@/app/api/media/[id]/route";

const jsonPost = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

describe("Completed titles must never be tracked", () => {
  const stamp = Date.now();
  let user: { id: string };
  let completedMovie: { id: string };
  let completedSource: { id: string };
  let activeMovie: { id: string };
  let activeSource: { id: string };
  let droppedMovie: { id: string };

  beforeAll(async () => {
    user = await prisma.user.create({ data: { email: `completed_block_${stamp}@test.local` } });
    currentMockUserId = user.id;

    completedMovie = await prisma.userMedia.create({
      data: {
        userId: user.id,
        title: "Venom: Let There Be Carnage",
        mediaType: "movie",
        status: "completed",
      },
    });
    completedSource = await prisma.mediaSource.create({
      data: {
        userMediaId: completedMovie.id,
        name: "Netflix",
        url: "https://www.netflix.com/watch/81259829",
        normalizedDomain: "netflix.com",
        sourceType: "stream",
      },
    });

    activeMovie = await prisma.userMedia.create({
      data: {
        userId: user.id,
        title: "The Body",
        mediaType: "movie",
        status: "in_progress",
      },
    });
    activeSource = await prisma.mediaSource.create({
      data: {
        userMediaId: activeMovie.id,
        name: "Netflix",
        url: "https://www.netflix.com/watch/111111",
        normalizedDomain: "netflix.com",
        sourceType: "stream",
      },
    });

    droppedMovie = await prisma.userMedia.create({
      data: {
        userId: user.id,
        title: "Dropped Title",
        mediaType: "tv",
        status: "dropped",
      },
    });
    await prisma.mediaSource.create({
      data: {
        userMediaId: droppedMovie.id,
        name: "Netflix",
        url: "https://www.netflix.com/watch/222222",
        normalizedDomain: "netflix.com",
        sourceType: "stream",
      },
    });
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: user.id } });
  });

  it("excludes completed and dropped titles/sources from GET /api/extension/sources", async () => {
    currentMockUserId = user.id;
    const res = await listSources(new Request("http://localhost/api/extension/sources"));
    expect(res.status).toBe(200);
    const body = await res.json();

    const sourceIds = body.sources.map((s: { sourceId: string }) => s.sourceId);
    const titleIds = body.titles.map((t: { userMediaId: string }) => t.userMediaId);

    expect(sourceIds).toEqual([activeSource.id]);
    expect(titleIds).toEqual([activeMovie.id]);
    expect(sourceIds).not.toContain(completedSource.id);
    expect(titleIds).not.toContain(completedMovie.id);
    expect(titleIds).not.toContain(droppedMovie.id);
  });

  it("blocks timed/extension and offline sessions for completed titles while keeping manual entry", async () => {
    currentMockUserId = user.id;

    const timed = await startSession(
      new Request(
        "http://localhost/api/sessions",
        jsonPost({ userMediaId: completedMovie.id, sourceId: completedSource.id, sourceType: "web" })
      )
    );
    expect(timed.status).toBe(403);
    expect(await timed.json()).toMatchObject({ code: "TITLE_COMPLETED" });

    const offline = await syncOffline(
      new Request(
        "http://localhost/api/sessions/offline",
        jsonPost({
          clientSessionId: `off-completed-${stamp}`,
          userMediaId: completedMovie.id,
          sourceId: completedSource.id,
          startedAt: new Date(Date.now() - 60_000).toISOString(),
          endedAt: new Date().toISOString(),
          activeSeconds: 60,
          status: "completed",
        })
      )
    );
    expect(offline.status).toBe(403);
    expect(await offline.json()).toMatchObject({ code: "TITLE_COMPLETED" });

    const manual = await startSession(
      new Request(
        "http://localhost/api/sessions",
        jsonPost({
          userMediaId: completedMovie.id,
          sourceType: "manual",
          startedAt: new Date(Date.now() - 3600_000).toISOString(),
          endedAt: new Date().toISOString(),
          activeSeconds: 3600,
        })
      )
    );
    expect(manual.status).toBe(201);
  });

  it("auto-seals open sessions on heartbeat when a title is marked completed mid-session", async () => {
    currentMockUserId = user.id;

    const tempMovie = await prisma.userMedia.create({
      data: { userId: user.id, title: "Mid-Session Movie", mediaType: "movie", status: "in_progress" },
    });
    const started = await startSession(
      new Request("http://localhost/api/sessions", jsonPost({ userMediaId: tempMovie.id, sourceType: "web" }))
    );
    expect(started.status).toBe(201);
    const session = (await started.json()).session;

    // Flip directly in DB to simulate completion racing against an in-flight heartbeat.
    await prisma.userMedia.update({ where: { id: tempMovie.id }, data: { status: "completed" } });

    const beat = await heartbeat(
      new Request(
        "http://localhost/api/sessions/heartbeat",
        jsonPost({
          sessionId: session.id,
          userMediaId: tempMovie.id,
          sequenceNumber: 1,
          clientNonce: `nonce-completed-${stamp}`,
          timestamp: new Date().toISOString(),
          durationSeconds: 15,
          isFocused: true,
          eventType: "HEARTBEAT",
        })
      )
    );
    expect(beat.status).toBe(200);
    expect(await beat.json()).toMatchObject({
      success: true,
      status: "completed",
      activeSeconds: 0,
    });
  });

  it("immediately closes open sessions when PATCH /api/media/[id] marks a title completed", async () => {
    currentMockUserId = user.id;

    const tempMovie = await prisma.userMedia.create({
      data: { userId: user.id, title: "Patch Complete Movie", mediaType: "movie", status: "in_progress" },
    });
    const started = await startSession(
      new Request("http://localhost/api/sessions", jsonPost({ userMediaId: tempMovie.id, sourceType: "web" }))
    );
    const session = (await started.json()).session;

    const patched = await patchMedia(
      new Request(`http://localhost/api/media/${tempMovie.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      }),
      { params: Promise.resolve({ id: tempMovie.id }) }
    );
    expect(patched.status).toBe(200);

    const after = await prisma.activitySession.findUnique({ where: { id: session.id } });
    expect(after?.status).toBe("completed");
    expect(after?.closeReason).toBe("user_stop");
    expect(after?.endedAt).not.toBeNull();
  });
});
