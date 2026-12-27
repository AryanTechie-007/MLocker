import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { GET as pullGET } from "@/app/api/local-sync/pull/route";
import { POST as pushPOST } from "@/app/api/local-sync/push/route";

const mockAuth = vi.fn();
vi.mock("@/lib/device-auth", () => ({
  getMobileSyncAuth: (...args: unknown[]) => mockAuth(...args),
}));

describe("SyncProtocol v2 local-sync endpoints", () => {
  const userA = "sync-v2-user-a";
  const userB = "sync-v2-user-b";
  const deviceA = "sync-v2-dev-a";
  const mediaA = "sync-v2-media-a";
  const mediaB = "sync-v2-media-b";

  beforeEach(async () => {
    await prisma.mediaEvent.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.mediaUnit.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.mediaProviderRef.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.syncPeerCursor.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.device.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.userMedia.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.userSyncConfig.deleteMany({ where: { userId: { in: [userA, userB] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });

    await prisma.user.createMany({
      data: [
        { id: userA, email: "syncv2a@example.com", passwordHash: "x" },
        { id: userB, email: "syncv2b@example.com", passwordHash: "x" },
      ],
    });
    await prisma.device.create({
      data: {
        id: deviceA,
        userId: userA,
        name: "Phone A",
        kind: "mobile",
        tokenHash: "hash-syncv2-a",
      },
    });
    await prisma.userMedia.createMany({
      data: [
        { id: mediaA, userId: userA, mediaType: "anime", title: "Frieren", status: "in_progress" },
        { id: mediaB, userId: userB, mediaType: "anime", title: "Other User Title", status: "plan_to_consume" },
      ],
    });
    mockAuth.mockResolvedValue({ userId: userA, deviceId: deviceA });
  });

  it("rejects unauthenticated requests with 401", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await pullGET(new Request("http://localhost/api/local-sync/pull?protocol=2"));
    expect(res.status).toBe(401);
  });

  it("omits historyBundle for v1 callers and returns it for protocol=2 callers", async () => {
    const pushRes = await pushPOST(
      new Request("http://localhost/api/local-sync/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          changes: [],
          historyBundle: {
            version: 2,
            providerRefs: [
              {
                id: "ref-v2-1",
                userMediaId: mediaA,
                provider: "anilist",
                externalId: "154587",
                url: "https://anilist.co/anime/154587",
                isPrimary: true,
                createdAtMs: 1000,
                updatedAtMs: 2000,
              },
              {
                // IDOR attempt targeting userB's media must be skipped cleanly
                id: "ref-v2-idor",
                userMediaId: mediaB,
                provider: "anilist",
                externalId: "999999",
                isPrimary: false,
                createdAtMs: 1000,
                updatedAtMs: 2000,
              },
            ],
            units: [
              // Deliberately ordered child-before-parent to verify 2-pass parent resolution
              {
                id: "u-ep1",
                userMediaId: mediaA,
                unitKey: "anime:s1:episode:1",
                kind: "episode",
                number: 1,
                parentUnitId: "u-s1",
                name: "The Journey's End",
                createdAtMs: 1000,
                updatedAtMs: 2000,
              },
              {
                id: "u-s1",
                userMediaId: mediaA,
                unitKey: "anime:season:1",
                kind: "season",
                number: 1,
                name: "Season 1",
                createdAtMs: 1000,
                updatedAtMs: 2000,
              },
            ],
            events: [
              {
                id: "ev-1",
                userMediaId: mediaA,
                unitId: "u-ep1",
                type: "completed",
                cycle: 1,
                occurredAtMs: 3000,
                originDeviceId: deviceA,
                createdAtMs: 3000,
              },
              {
                id: "ev-2",
                userMediaId: mediaA,
                unitId: "u-ep1",
                type: "completed",
                cycle: 2,
                occurredAtMs: 5000,
                originDeviceId: deviceA,
                createdAtMs: 5000,
              },
            ],
          },
        }),
      })
    );
    expect(pushRes.status).toBe(200);
    const pushed = await pushRes.json();
    expect(pushed.historyResults).toEqual({
      refsApplied: 1,
      unitsApplied: 2,
      eventsApplied: 2,
      skipped: 1,
    });

    const ep1 = await prisma.mediaUnit.findUnique({ where: { id: "u-ep1" } });
    expect(ep1?.parentUnitId).toBe("u-s1");

    const updatedMedia = await prisma.userMedia.findUnique({ where: { id: mediaA } });
    expect(updatedMedia?.watchedEpisodes).toBe(1);
    expect(updatedMedia?.repeatCount).toBeGreaterThanOrEqual(1);

    const foreignRef = await prisma.mediaProviderRef.findUnique({ where: { id: "ref-v2-idor" } });
    expect(foreignRef).toBeNull();

    // v1 caller omits historyBundle
    const pullV1 = await pullGET(new Request("http://localhost/api/local-sync/pull?cursor=0"));
    const bodyV1 = await pullV1.json();
    expect(bodyV1.historyBundle).toBeUndefined();

    // v2 caller receives full historyBundle
    const pullV2 = await pullGET(new Request("http://localhost/api/local-sync/pull?cursor=0&protocol=2"));
    const bodyV2 = await pullV2.json();
    expect(bodyV2.historyBundle.providerRefs).toHaveLength(1);
    expect(bodyV2.historyBundle.units).toHaveLength(2);
    expect(bodyV2.historyBundle.events).toHaveLength(2);

    // Tombstone wins on event replay and never resurrects
    await pushPOST(
      new Request("http://localhost/api/local-sync/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          changes: [],
          historyBundle: {
            version: 2,
            providerRefs: [],
            units: [],
            events: [
              {
                id: "ev-2",
                userMediaId: mediaA,
                unitId: "u-ep1",
                type: "completed",
                cycle: 2,
                occurredAtMs: 5000,
                originDeviceId: deviceA,
                createdAtMs: 5000,
                deletedAtMs: 7000,
              },
            ],
          },
        }),
      })
    );
    const ev2AfterDelete = await prisma.mediaEvent.findUnique({ where: { id: "ev-2" } });
    expect(ev2AfterDelete?.deletedAt).not.toBeNull();
  });
});
