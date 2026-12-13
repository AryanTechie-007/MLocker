import crypto from "node:crypto";
import { describe, it, expect } from "vitest";
import {
  buildPairingQrUri,
  coalesceChanges,
  DELTA_PACKET_FORMAT,
  incomingWins,
  parseChangeData,
  parsePairingQrUri,
  shouldCanonicalBeatLocal,
  SYNC_PROTOCOL_VERSION,
} from "@/lib/domain/sync";
import { openSyncPacket, sealSyncPacket, SyncPacketError } from "@/lib/sync-packet";

describe("Pure sync domain & encrypted .mlsync packet codec", () => {
  it("resolves LWW deterministically including equal-timestamp origin tie-breaking", () => {
    expect(incomingWins(null, { versionMs: 1000, originDeviceId: "a" })).toBe(true);
    expect(
      incomingWins(
        { versionMs: 2000, originDeviceId: "a" },
        { versionMs: 2001, originDeviceId: "a" }
      )
    ).toBe(true);
    expect(
      incomingWins(
        { versionMs: 2000, originDeviceId: "a" },
        { versionMs: 1999, originDeviceId: "z" }
      )
    ).toBe(false);
    // Identical replay is a strict no-op
    expect(
      incomingWins(
        { versionMs: 2000, originDeviceId: "dev_b" },
        { versionMs: 2000, originDeviceId: "dev_b" }
      )
    ).toBe(false);
    // Tie break chooses lexicographically larger originDeviceId deterministically
    expect(
      incomingWins(
        { versionMs: 2000, originDeviceId: "dev_a" },
        { versionMs: 2000, originDeviceId: "dev_b" }
      )
    ).toBe(true);
    expect(
      incomingWins(
        { versionMs: 2000, originDeviceId: "dev_b" },
        { versionMs: 2000, originDeviceId: "dev_a" }
      )
    ).toBe(false);
  });

  it("picks a deterministic canonical ID when two offline peers add the same title", () => {
    expect(
      shouldCanonicalBeatLocal(
        { createdAtMs: 2000, id: "m_desk" },
        { createdAtMs: 1000, id: "m_phone" }
      )
    ).toBe(true);
    expect(
      shouldCanonicalBeatLocal(
        { createdAtMs: 1000, id: "m_a" },
        { createdAtMs: 1000, id: "m_b" }
      )
    ).toBe(false);
    expect(
      shouldCanonicalBeatLocal(
        { createdAtMs: 1000, id: "m_b" },
        { createdAtMs: 1000, id: "m_a" }
      )
    ).toBe(true);
  });

  it("orders upserts parent-first and deletes child-first while coalescing duplicates", () => {
    const ordered = coalesceChanges([
      { entity: "MediaSource", entityId: "s1", op: "upsert", versionTs: 10, seq: 1 },
      { entity: "UserMedia", entityId: "m1", op: "upsert", versionTs: 10, seq: 2 },
      { entity: "UserMedia", entityId: "m1", op: "upsert", versionTs: 20, seq: 3 },
      { entity: "UserMedia", entityId: "m2", op: "delete", versionTs: 30, seq: 4 },
      { entity: "ActivitySession", entityId: "a1", op: "delete", versionTs: 30, seq: 5 },
    ]);
    expect(ordered.map((c) => `${c.entity}:${c.entityId}:${c.op}:${c.versionTs}`)).toEqual([
      "UserMedia:m1:upsert:20",
      "MediaSource:s1:upsert:10",
      "ActivitySession:a1:delete:30",
      "UserMedia:m2:delete:30",
    ]);
  });

  it("rejects unsafe protocols in MediaSource and UserMedia sync payloads", () => {
    expect(
      parseChangeData("MediaSource", {
        userMediaId: "cm1",
        name: "Bad",
        url: "javascript:alert(1)",
        normalizedDomain: "x",
        sourceType: "web",
        createdAt: "2026-12-13T10:00:00.000Z",
        updatedAt: "2026-12-13T10:00:00.000Z",
      })
    ).toBeNull();

    const validSession = parseChangeData("ActivitySession", {
      userMediaId: "cm1",
      sourceId: null,
      startedAt: "2026-12-13T10:00:00.000Z",
      endedAt: "2026-12-13T10:15:00.000Z",
      lastHeartbeatAt: "2026-12-13T10:15:00.000Z",
      activeSeconds: 900,
      lastSequenceNumber: 5,
      lastClientNonce: "nonce-1",
      sourceType: "mobile",
      isManual: false,
      status: "completed",
      closeReason: "user_stop",
      notes: "Watched on Android",
      progressStart: 1,
      progressEnd: 2,
      createdAt: "2026-12-13T10:00:00.000Z",
      updatedAt: "2026-12-13T10:15:00.000Z",
    });
    expect(validSession?.sourceType).toBe("mobile");
  });

  it("builds and parses QR pairing URIs and rejects malformed pins/schemes", () => {
    const uri = buildPairingQrUri({
      addrs: ["192.168.1.42:47832", "100.64.0.9:47832"],
      code: "ABCD-EF23",
      pin: "sha256/47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=",
      account: "aryan@local",
      desktopName: "Desk-PC",
    });
    const parsed = parsePairingQrUri(uri);
    expect(parsed).toEqual({
      addrs: ["192.168.1.42:47832", "100.64.0.9:47832"],
      code: "ABCD-EF23",
      pin: "sha256/47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=",
      account: "aryan@local",
      desktopName: "Desk-PC",
    });
    expect(parsePairingQrUri("https://evil.example/pair")).toBeNull();
    expect(parsePairingQrUri("mlocker://pair/v1?addrs=1.2.3.4:12&code=X&pin=bad&acct=a")).toBeNull();
  });

  it("seals and opens AES-256-GCM .mlsync packets and blocks tampering or AAD mismatches", () => {
    const key = crypto.randomBytes(32).toString("base64");
    const otherKey = crypto.randomBytes(32).toString("base64");
    const envelope = {
      format: DELTA_PACKET_FORMAT,
      version: SYNC_PROTOCOL_VERSION,
      syncNamespaceId: "ns_test_1",
      originDeviceId: "dev_android_1",
      seq: 7,
      sentAt: "2026-12-13T10:00:00.000Z",
      changes: [
        {
          entity: "Collection" as const,
          entityId: "col_1",
          op: "upsert" as const,
          versionTs: 1797156000000,
          originDeviceId: "dev_android_1",
          changedAt: "2026-12-13T10:00:00.000Z",
          data: {
            name: "Favorites",
            description: null,
            coverUrl: null,
            createdAt: "2026-12-13T10:00:00.000Z",
            updatedAt: "2026-12-13T10:00:00.000Z",
          },
        },
      ],
    };

    const packet = sealSyncPacket(envelope, key);
    expect(packet.subarray(0, 4).toString("ascii")).toBe("MLKS");

    const opened = openSyncPacket(packet, key, {
      syncNamespaceId: "ns_test_1",
      originDeviceId: "dev_android_1",
      seq: 7,
    });
    expect(opened.changes).toHaveLength(1);
    expect(opened.seq).toBe(7);

    // Wrong key
    expect(() =>
      openSyncPacket(packet, otherKey, {
        syncNamespaceId: "ns_test_1",
        originDeviceId: "dev_android_1",
        seq: 7,
      })
    ).toThrow(SyncPacketError);

    // Wrong sequence number (file swap / replay)
    expect(() =>
      openSyncPacket(packet, key, {
        syncNamespaceId: "ns_test_1",
        originDeviceId: "dev_android_1",
        seq: 8,
      })
    ).toThrow(SyncPacketError);

    // Tampered ciphertext byte
    const tampered = Buffer.from(packet);
    tampered[tampered.length - 1] ^= 0xff;
    expect(() =>
      openSyncPacket(tampered, key, {
        syncNamespaceId: "ns_test_1",
        originDeviceId: "dev_android_1",
        seq: 7,
      })
    ).toThrow(SyncPacketError);
  });
});
