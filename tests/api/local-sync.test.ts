import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { prisma } from "@/lib/prisma";
import { sealSyncPacket, openSyncPacket } from "@/lib/sync-packet";
import { DELTA_PACKET_FORMAT, SYNC_PROTOCOL_VERSION } from "@/lib/domain/sync";

let currentMockUserId: string | null = null;
vi.mock("@/lib/get-user", () => ({
  getUserId: vi.fn(async () => currentMockUserId),
  getOrCreateUserId: vi.fn(async () => currentMockUserId),
}));

import { POST as createMobilePair } from "@/app/api/sync/pair/route";
import { GET as getSyncStatus } from "@/app/api/sync/status/route";
import { PATCH as updateSyncConfig } from "@/app/api/sync/config/route";
import { POST as redeemPair } from "@/app/api/local-sync/pair/route";
import { POST as lanPush } from "@/app/api/local-sync/push/route";
import { GET as lanPull } from "@/app/api/local-sync/pull/route";
import { GET as extSources } from "@/app/api/extension/sources/route";
import { runFolderSync } from "@/lib/db/sync-folder";

const jsonReq = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("Local-only 1+2 mobile sync API, QR pairing, conflict rules & Syncthing folder", () => {
  const stamp = Date.now();
  let alice: { id: string; email: string };
  let bob: { id: string; email: string };
  let aliceMedia: { id: string };
  let mobileToken = "";
  let mobileDeviceId = "";
  let syncNamespaceId = "";
  let desktopDeviceId = "";
  let folderKeyBase64 = "";
  let syncFolderRoot = "";

  beforeAll(async () => {
    syncFolderRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-sync-folder-"));
    alice = await prisma.user.create({
      data: { email: `alice_sync_${stamp}@test.local`, name: "Alice" },
    });
    bob = await prisma.user.create({
      data: { email: `bob_sync_${stamp}@test.local`, name: "Bob" },
    });
    aliceMedia = await prisma.userMedia.create({
      data: {
        userId: alice.id,
        mediaType: "anime",
        externalId: `kitsu:99${stamp}`,
        externalSource: "kitsu",
        title: "Steins;Gate",
        status: "in_progress",
        watchedEpisodes: 4,
      },
    });
  });

  afterAll(async () => {
    const ids = [alice.id, bob.id];
    await prisma.syncChange.deleteMany({ where: { userId: { in: ids } } });
    await prisma.syncTombstone.deleteMany({ where: { userId: { in: ids } } });
    await prisma.syncIdAlias.deleteMany({ where: { userId: { in: ids } } });
    await prisma.activitySession.deleteMany({ where: { userId: { in: ids } } });
    await prisma.collectionItem.deleteMany({ where: { collection: { userId: { in: ids } } } });
    await prisma.collection.deleteMany({ where: { userId: { in: ids } } });
    await prisma.mediaSource.deleteMany({ where: { userMedia: { userId: { in: ids } } } });
    await prisma.userMedia.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userSyncConfig.deleteMany({ where: { userId: { in: ids } } });
    await prisma.device.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    fs.rmSync(syncFolderRoot, { recursive: true, force: true });
  });

  it("enforces auth on sync status/pairing and pairs mobile once with account-scoped folderKey", async () => {
    currentMockUserId = null;
    expect((await getSyncStatus()).status).toBe(401);
    expect((await createMobilePair()).status).toBe(401);

    currentMockUserId = alice.id;
    const pairInitRes = await createMobilePair();
    expect(pairInitRes.status).toBe(201);
    const pairInit = await pairInitRes.json();
    expect(pairInit.pairingCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Android calls /api/local-sync/pair without sign-in cookie
    currentMockUserId = null;
    const redeemedRes = await redeemPair(
      jsonReq("http://localhost/api/local-sync/pair", {
        code: pairInit.pairingCode,
        name: "Pixel 9",
        platform: "android",
      })
    );
    expect(redeemedRes.status).toBe(201);
    const redeemed = await redeemedRes.json();
    mobileToken = redeemed.token;
    mobileDeviceId = redeemed.device.id;
    syncNamespaceId = redeemed.syncNamespaceId;
    desktopDeviceId = redeemed.desktopDeviceId;
    folderKeyBase64 = redeemed.folderKeyBase64;

    expect(mobileToken).toMatch(/^mlk_/);
    expect(Buffer.from(folderKeyBase64, "base64")).toHaveLength(32);
    expect(redeemed.account.email).toBe(alice.email);

    // Code cannot be reused
    const secondTry = await redeemPair(
      jsonReq("http://localhost/api/local-sync/pair", { code: pairInit.pairingCode })
    );
    expect(secondTry.status).toBe(400);

    // Mobile sync token cannot call extension routes
    const extRes = await extSources(
      new Request("http://localhost/api/extension/sources", { headers: bearer(mobileToken) })
    );
    expect(extRes.status).toBe(401);
  });

  it("pulls seeded pre-existing items and filters out changes pushed by the same phone", async () => {
    currentMockUserId = null;
    const pull1Res = await lanPull(
      new Request("http://localhost/api/local-sync/pull?cursor=0", {
        headers: bearer(mobileToken),
      })
    );
    expect(pull1Res.status).toBe(200);
    const pull1 = await pull1Res.json();
    expect(pull1.changes.some((c: { entityId: string }) => c.entityId === aliceMedia.id)).toBe(true);

    // Phone updates watchedEpisodes via LAN push
    const futureIso = new Date(Date.now() + 5000).toISOString();
    const pushRes = await lanPush(
      jsonReq(
        "http://localhost/api/local-sync/push",
        {
          changes: [
            {
              entity: "UserMedia",
              entityId: aliceMedia.id,
              op: "upsert",
              versionTs: Date.parse(futureIso),
              originDeviceId: mobileDeviceId,
              changedAt: futureIso,
              data: {
                mediaType: "anime",
                externalId: `kitsu:99${stamp}`,
                externalSource: "kitsu",
                title: "Steins;Gate",
                posterUrl: null,
                year: 2011,
                genres: null,
                overview: null,
                status: "in_progress",
                rating: 9.5,
                review: null,
                isFavorite: true,
                totalEpisodes: 24,
                watchedEpisodes: 12,
                totalChapters: null,
                readChapters: 0,
                hoursPlayed: 0,
                startDate: null,
                endDate: null,
                tags: null,
                createdAt: aliceMedia ? new Date(Date.now() - 60000).toISOString() : futureIso,
                updatedAt: futureIso,
              },
            },
          ],
        },
        bearer(mobileToken)
      )
    );
    expect(pushRes.status).toBe(200);
    const pushBody = await pushRes.json();
    expect(pushBody.results[0].status).toBe("applied");

    const updated = await prisma.userMedia.findUniqueOrThrow({ where: { id: aliceMedia.id } });
    expect(updated.watchedEpisodes).toBe(12);
    expect(updated.rating).toBe(9.5);

    // Pulling from the same phone MUST NOT echo its own edit back
    const pull2Res = await lanPull(
      new Request(`http://localhost/api/local-sync/pull?cursor=${pull1.cursor}`, {
        headers: bearer(mobileToken),
      })
    );
    const pull2 = await pull2Res.json();
    expect(pull2.changes).toEqual([]);
  });

  it("blocks cross-tenant access and prevents older upserts from resurrecting tombstoned items", async () => {
    const bobMedia = await prisma.userMedia.create({
      data: { userId: bob.id, mediaType: "movie", title: "Bob Private Movie" },
    });

    const t = new Date(Date.now() + 10000).toISOString();
    const idorPush = await lanPush(
      jsonReq(
        "http://localhost/api/local-sync/push",
        {
          changes: [
            {
              entity: "MediaSource",
              entityId: "src_idor",
              op: "upsert",
              versionTs: Date.parse(t),
              changedAt: t,
              data: {
                userMediaId: bobMedia.id,
                name: "Hijack",
                url: "https://example.com",
                normalizedDomain: "example.com",
                sourceType: "web",
                createdAt: t,
                updatedAt: t,
              },
            },
          ],
        },
        bearer(mobileToken)
      )
    );
    expect((await idorPush.json()).results[0].status).toBe("rejected");

    // Delete item via sync, then replay an older upsert -> ignored
    const delTs = new Date(Date.now() + 20000).toISOString();
    const tempId = `m_temp_${stamp}`;
    const createTs = new Date(Date.now() + 15000).toISOString();
    await lanPush(
      jsonReq(
        "http://localhost/api/local-sync/push",
        {
          changes: [
            {
              entity: "UserMedia",
              entityId: tempId,
              op: "upsert",
              versionTs: Date.parse(createTs),
              changedAt: createTs,
              data: {
                mediaType: "movie",
                externalId: null,
                externalSource: "manual",
                title: "Ephemeral",
                posterUrl: null,
                year: null,
                genres: null,
                overview: null,
                status: "plan_to_consume",
                rating: null,
                review: null,
                isFavorite: false,
                totalEpisodes: null,
                watchedEpisodes: 0,
                totalChapters: null,
                readChapters: 0,
                hoursPlayed: 0,
                startDate: null,
                endDate: null,
                tags: null,
                createdAt: createTs,
                updatedAt: createTs,
              },
            },
          ],
        },
        bearer(mobileToken)
      )
    );
    await lanPush(
      jsonReq(
        "http://localhost/api/local-sync/push",
        {
          changes: [
            {
              entity: "UserMedia",
              entityId: tempId,
              op: "delete",
              versionTs: Date.parse(delTs),
              changedAt: delTs,
            },
          ],
        },
        bearer(mobileToken)
      )
    );

    const staleReplay = await lanPush(
      jsonReq(
        "http://localhost/api/local-sync/push",
        {
          changes: [
            {
              entity: "UserMedia",
              entityId: tempId,
              op: "upsert",
              versionTs: Date.parse(createTs),
              changedAt: createTs,
              data: {
                mediaType: "movie",
                externalId: null,
                externalSource: "manual",
                title: "Ephemeral",
                posterUrl: null,
                year: null,
                genres: null,
                overview: null,
                status: "plan_to_consume",
                rating: null,
                review: null,
                isFavorite: false,
                totalEpisodes: null,
                watchedEpisodes: 0,
                totalChapters: null,
                readChapters: 0,
                hoursPlayed: 0,
                startDate: null,
                endDate: null,
                tags: null,
                createdAt: createTs,
                updatedAt: createTs,
              },
            },
          ],
        },
        bearer(mobileToken)
      )
    );
    expect((await staleReplay.json()).results[0].status).toBe("ignored");
    expect(await prisma.userMedia.findUnique({ where: { id: tempId } })).toBeNull();
  });

  it("reconciles offline duplicate catalogue entries canonically and syncs encrypted Option 2 folder packets", async () => {
    currentMockUserId = alice.id;
    const cfgRes = await updateSyncConfig(
      new Request("http://localhost/api/sync/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ syncFolderPath: syncFolderRoot }),
      })
    );
    expect(cfgRes.status).toBe(200);

    // Simulate Android writing an encrypted .mlsync packet into its Syncthing peer directory
    const androidPeerDir = path.join(syncFolderRoot, syncNamespaceId, "peers", mobileDeviceId);
    fs.mkdirSync(androidPeerDir, { recursive: true });
    const nowIso = new Date(Date.now() + 30000).toISOString();
    const earlierIso = new Date(Date.now() - 500000).toISOString();
    const packet = sealSyncPacket(
      {
        format: DELTA_PACKET_FORMAT,
        version: SYNC_PROTOCOL_VERSION,
        syncNamespaceId,
        originDeviceId: mobileDeviceId,
        seq: 1,
        sentAt: nowIso,
        changes: [
          // Offline duplicate of Steins;Gate created EARLIER on phone -> should canonically rekey Desktop's ID
          {
            entity: "UserMedia",
            entityId: `m_phone_canon_${stamp}`,
            op: "upsert",
            versionTs: Date.parse(nowIso),
            originDeviceId: mobileDeviceId,
            changedAt: nowIso,
            data: {
              mediaType: "anime",
              externalId: `kitsu:99${stamp}`,
              externalSource: "kitsu",
              title: "Steins;Gate",
              posterUrl: null,
              year: 2011,
              genres: null,
              overview: null,
              status: "completed",
              rating: 10,
              review: null,
              isFavorite: true,
              totalEpisodes: 24,
              watchedEpisodes: 24,
              totalChapters: null,
              readChapters: 0,
              hoursPlayed: 0,
              startDate: null,
              endDate: null,
              tags: null,
              createdAt: earlierIso,
              updatedAt: nowIso,
            },
          },
          // Plus a mobile reading session referencing the canonical id
          {
            entity: "ActivitySession",
            entityId: `sess_mob_${stamp}`,
            op: "upsert",
            versionTs: Date.parse(nowIso),
            originDeviceId: mobileDeviceId,
            changedAt: nowIso,
            data: {
              userMediaId: `m_phone_canon_${stamp}`,
              sourceId: null,
              startedAt: earlierIso,
              endedAt: nowIso,
              lastHeartbeatAt: nowIso,
              activeSeconds: 1800,
              lastSequenceNumber: 1,
              lastClientNonce: null,
              sourceType: "mobile",
              isManual: false,
              status: "completed",
              closeReason: "user_stop",
              notes: "Finale on phone",
              progressStart: 23,
              progressEnd: 24,
              createdAt: earlierIso,
              updatedAt: nowIso,
            },
          },
        ],
      },
      folderKeyBase64
    );
    fs.writeFileSync(path.join(androidPeerDir, "000001.mlsync"), packet);

    // Make one local edit on Desktop so Option 2 also exports a Desktop packet
    await prisma.collection.create({
      data: { userId: alice.id, name: "Offline Sci-Fi" },
    });

    const summary = await runFolderSync(alice.id);
    expect(summary.error).toBeNull();
    expect(summary.importedPackets).toBe(1);
    expect(summary.importedChanges).toBe(2);
    expect(summary.exportedPackets).toBeGreaterThanOrEqual(1);

    // Verify canonical rekey + session attached + alias saved
    const canonicalRow = await prisma.userMedia.findUnique({
      where: { id: `m_phone_canon_${stamp}` },
    });
    expect(canonicalRow?.watchedEpisodes).toBe(24);
    expect(canonicalRow?.status).toBe("completed");
    expect(
      await prisma.syncIdAlias.findUnique({
        where: {
          userId_entity_aliasId: {
            userId: alice.id,
            entity: "UserMedia",
            aliasId: aliceMedia.id,
          },
        },
      })
    ).toMatchObject({ canonicalId: `m_phone_canon_${stamp}` });

    // Verify Desktop exported encrypted .mlsync readable with folderKeyBase64
    const desktopDir = path.join(syncFolderRoot, syncNamespaceId, "peers", desktopDeviceId);
    const desktopFile = fs.readdirSync(desktopDir).find((f) => f.endsWith(".mlsync"));
    expect(desktopFile).toBeDefined();
    const opened = openSyncPacket(
      fs.readFileSync(path.join(desktopDir, desktopFile!)),
      folderKeyBase64,
      {
        syncNamespaceId,
        originDeviceId: desktopDeviceId,
        seq: Number(desktopFile!.replace(".mlsync", "")),
      }
    );
    expect(opened.changes.some((c) => c.entity === "Collection")).toBe(true);
    // Ensure Android's own changes were NOT echoed back into Desktop's outgoing packet
    expect(opened.changes.some((c) => c.entityId === `sess_mob_${stamp}`)).toBe(false);
  });
});
