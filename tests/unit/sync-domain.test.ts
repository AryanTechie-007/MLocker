import { describe, it, expect } from "vitest";
import {
  coalesceChanges,
  changeVersion,
  incomingWins,
  normalizeSyncServerUrl,
  parseChangeData,
  PushBodySchema,
  MAX_PUSH_CHANGES,
} from "@/lib/domain/sync";
import { openSecret, sealSecret } from "@/lib/secret-box";

const media = {
  mediaType: "movie",
  externalId: null,
  externalSource: null,
  title: "Arrival",
  posterUrl: null,
  year: 2016,
  genres: null,
  overview: null,
  status: "completed",
  rating: 9,
  review: null,
  isFavorite: false,
  totalEpisodes: null,
  watchedEpisodes: null,
  totalChapters: null,
  readChapters: null,
  hoursPlayed: null,
  startDate: null,
  endDate: null,
  tags: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
};

describe("sync rules", () => {
  it("last writer wins, and a tie keeps what's there so replays do nothing", () => {
    expect(incomingWins(null, 1)).toBe(true);
    expect(incomingWins(1, 2)).toBe(true);
    expect(incomingWins(2, 2)).toBe(false);
    expect(incomingWins(3, 2)).toBe(false);
  });

  it("versions an upsert by its row's updatedAt and a delete by when it happened", () => {
    expect(changeVersion({ op: "upsert", changedAt: "2030-01-01T00:00:00Z" }, { updatedAt: "2026-01-02T00:00:00Z" })).toBe(Date.parse("2026-01-02T00:00:00Z"));
    expect(changeVersion({ op: "upsert", changedAt: "2030-01-01T00:00:00Z" }, { createdAt: "2026-01-03T00:00:00Z" })).toBe(Date.parse("2026-01-03T00:00:00Z"));
    expect(changeVersion({ op: "delete", changedAt: "2030-01-01T00:00:00Z" }, null)).toBe(Date.parse("2030-01-01T00:00:00Z"));
  });

  it("keeps the latest change per row, parents first for upserts and children first for deletes", () => {
    const out = coalesceChanges([
      { entity: "CollectionItem", entityId: "i1", op: "upsert", seq: 1 },
      { entity: "UserMedia", entityId: "m1", op: "upsert", seq: 2 },
      { entity: "UserMedia", entityId: "m1", op: "upsert", seq: 5 },
      { entity: "Collection", entityId: "c1", op: "delete", seq: 3 },
      { entity: "MediaSource", entityId: "s1", op: "delete", seq: 4 },
      { entity: "ActivitySession", entityId: "a1", op: "upsert", seq: 6 },
      { entity: "ActivitySession", entityId: "a1", op: "delete", seq: 7 },
    ] as const satisfies readonly { entity: never | string; entityId: string; op: string; seq: number }[] as never);
    expect(out.map((c: { entity: string; seq: number }) => `${c.entity}:${c.seq}`)).toEqual([
      "UserMedia:5",
      "CollectionItem:1",
      "ActivitySession:7",
      "MediaSource:4",
      "Collection:3",
    ]);
  });

  it("validates row data per table", () => {
    expect(parseChangeData("UserMedia", media)).toMatchObject({ title: "Arrival" });
    expect(parseChangeData("UserMedia", { ...media, status: "watching" })).toBeNull();
    expect(parseChangeData("UserMedia", { ...media, rating: 11 })).toBeNull();
    expect(parseChangeData("UserMedia", { ...media, posterUrl: "javascript:alert(1)" })).toBeNull();
    expect(parseChangeData("UserMedia", { ...media, title: "" })).toBeNull();
    expect(parseChangeData("UserMedia", undefined)).toBeNull();
    // Running sessions never travel.
    const session = {
      userMediaId: "m1", sourceId: null, startedAt: media.createdAt, endedAt: media.updatedAt, lastHeartbeatAt: null,
      activeSeconds: 60, lastSequenceNumber: 2, lastClientNonce: null, sourceType: "web", isManual: false,
      closeReason: null, notes: null, progressStart: null, progressEnd: null, createdAt: media.createdAt, updatedAt: media.updatedAt,
    };
    expect(parseChangeData("ActivitySession", { ...session, status: "completed" })).not.toBeNull();
    expect(parseChangeData("ActivitySession", { ...session, status: "active" })).toBeNull();
  });

  it("caps a push at the batch size and rejects unknown tables", () => {
    const one = { entity: "UserMedia", entityId: "m1", op: "delete", changedAt: "2026-01-01T00:00:00Z" };
    expect(PushBodySchema.safeParse({ changes: [one] }).success).toBe(true);
    expect(PushBodySchema.safeParse({ changes: Array(MAX_PUSH_CHANGES + 1).fill(one) }).success).toBe(false);
    expect(PushBodySchema.safeParse({ changes: [{ ...one, entity: "User" }] }).success).toBe(false);
    expect(PushBodySchema.safeParse({ changes: [{ ...one, entity: "Device" }] }).success).toBe(false);
  });

  it("accepts https servers, or http only on this computer", () => {
    expect(normalizeSyncServerUrl("mlocker.example.com")).toBe("https://mlocker.example.com");
    expect(normalizeSyncServerUrl("https://mlocker.example.com/some/path?x=1")).toBe("https://mlocker.example.com");
    expect(normalizeSyncServerUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeSyncServerUrl("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000");
    expect(normalizeSyncServerUrl("http://mlocker.example.com")).toBeNull();
    expect(normalizeSyncServerUrl("https://user:pass@mlocker.example.com")).toBeNull();
    expect(normalizeSyncServerUrl("ftp://mlocker.example.com")).toBeNull();
    expect(normalizeSyncServerUrl("  ")).toBeNull();
  });
});

describe("secret box", () => {
  it("round-trips, never stores the plain text and detects tampering", () => {
    const sealed = sealSecret("mlk_secret-token");
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(sealed).not.toContain("mlk_secret-token");
    expect(openSecret(sealed)).toBe("mlk_secret-token");
    expect(sealSecret("mlk_secret-token")).not.toBe(sealed); // fresh IV each time
    const parts = sealed.split(".");
    parts[3] = Buffer.from("mlk_other-token!").toString("base64url");
    expect(() => openSecret(parts.join("."))).toThrow();
  });
});
