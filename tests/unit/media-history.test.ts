import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import {
  MediaEventSchema,
  MediaProviderRefSchema,
  MediaUnitSchema,
  deriveProgressCounters,
  deriveTitleHistorySummary,
  makeDefaultUnitKey,
  mergeProviderRefs,
  normalizeProviderKey,
  type MediaEventSpec,
  type MediaProviderRef,
  type MediaUnitSpec,
} from "@/lib/domain/media-history";

interface Fixture {
  fixtureVersion: number;
  providerRefCases: {
    name: string;
    existing: MediaProviderRef[];
    incoming: MediaProviderRef[];
    expectedCount: number;
    expectedPrimaryKey: string;
  }[];
  unitKeyCases: {
    mediaType: string;
    unitKind: "season" | "episode" | "volume" | "chapter" | "part" | "milestone" | "movie";
    number: number;
    parentNumber: number | null;
    expected: string;
  }[];
  historyCases: {
    name: string;
    mediaType: string;
    units: MediaUnitSpec[];
    events: MediaEventSpec[];
    expected: {
      trackableUnitCount: number;
      completedUniqueCount: number;
      totalCompletionEvents: number;
      repeatCount: number;
      latestCycle: number;
      lastActivityAtMs: number | null;
      completionPercent: number;
      averageUnitRating: number | null;
      unitRatings: Record<string, number>;
      cachedWatchedEpisodes: number | null;
      cachedTotalEpisodes: number | null;
      cachedReadChapters: number | null;
      cachedTotalChapters: number | null;
    };
  }[];
}

const fixturePath = path.resolve(process.cwd(), "shared/fixtures/media-history-v4.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as Fixture;

describe("v4.0 Title-Unit-Event shared contract (TS)", () => {
  it("merges and deduplicates multi-provider references deterministically", () => {
    for (const tc of fixture.providerRefCases) {
      const existing = tc.existing.map((r) => MediaProviderRefSchema.parse(r));
      const incoming = tc.incoming.map((r) => MediaProviderRefSchema.parse(r));
      const merged = mergeProviderRefs(existing, incoming);
      expect(merged, tc.name).toHaveLength(tc.expectedCount);
      const primary = merged.find((r) => r.isPrimary);
      expect(primary).toBeDefined();
      expect(normalizeProviderKey(primary!.provider, primary!.externalId)).toBe(
        tc.expectedPrimaryKey
      );
    }
  });

  it("generates canonical cross-device unit natural keys", () => {
    for (const tc of fixture.unitKeyCases) {
      expect(makeDefaultUnitKey(tc.mediaType, tc.unitKind, tc.number, tc.parentNumber)).toBe(
        tc.expected
      );
    }
  });

  it("replays shared history cases and projects cached counters identically", () => {
    for (const tc of fixture.historyCases) {
      const units = tc.units.map((u) => MediaUnitSchema.parse(u));
      const events = tc.events.map((e) => MediaEventSchema.parse(e));

      const summary = deriveTitleHistorySummary(units, events);
      expect(summary.trackableUnitCount, tc.name).toBe(tc.expected.trackableUnitCount);
      expect(summary.completedUniqueCount, tc.name).toBe(tc.expected.completedUniqueCount);
      expect(summary.totalCompletionEvents, tc.name).toBe(tc.expected.totalCompletionEvents);
      expect(summary.repeatCount, tc.name).toBe(tc.expected.repeatCount);
      expect(summary.latestCycle, tc.name).toBe(tc.expected.latestCycle);
      expect(summary.lastActivityAtMs, tc.name).toBe(tc.expected.lastActivityAtMs);
      expect(summary.completionPercent, tc.name).toBe(tc.expected.completionPercent);
      expect(summary.averageUnitRating, tc.name).toBe(tc.expected.averageUnitRating);
      expect(summary.unitRatings, tc.name).toEqual(tc.expected.unitRatings);

      const counters = deriveProgressCounters(tc.mediaType, units, events);
      expect(counters.watchedEpisodes, tc.name).toBe(tc.expected.cachedWatchedEpisodes);
      expect(counters.totalEpisodes, tc.name).toBe(tc.expected.cachedTotalEpisodes);
      expect(counters.readChapters, tc.name).toBe(tc.expected.cachedReadChapters);
      expect(counters.totalChapters, tc.name).toBe(tc.expected.cachedTotalChapters);
      expect(counters.repeatCount, tc.name).toBe(tc.expected.repeatCount);
      expect(counters.lastActivityAtMs, tc.name).toBe(tc.expected.lastActivityAtMs);
    }
  });

  it("rejects out-of-range ratings and non-positive cycles in schemas", () => {
    expect(
      MediaEventSchema.safeParse({
        id: "bad-1",
        titleId: "t1",
        type: "rated",
        cycle: 1,
        rating: 11,
        occurredAtMs: 1000,
        originDeviceId: "dev",
      }).success
    ).toBe(false);

    expect(
      MediaEventSchema.safeParse({
        id: "bad-2",
        titleId: "t1",
        type: "completed",
        cycle: 0,
        occurredAtMs: 1000,
        originDeviceId: "dev",
      }).success
    ).toBe(false);
  });
});
