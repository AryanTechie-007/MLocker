import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeSnoozeUntil,
  daysUntilRelease,
  findDueReleases,
  isWithinQuietHours,
  urgencyBucket,
  type QuietHoursConfig,
  type SnoozePreset,
} from "@/lib/domain/release-alerts";

interface Fixture {
  nowMs: number;
  quietHoursCases: { name: string; config: QuietHoursConfig; hour: number; expected: boolean }[];
  urgencyCases: { scheduledAtMs: number; expectedBucket: string; expectedDaysAway: number }[];
  snoozePresets: { preset: SnoozePreset; expectedMs: number }[];
  sampleItems: { id: string; title: string; scheduledAtMs: number }[];
  dismissedIds: string[];
  snoozeMap: Record<string, number>;
  expectedActiveIds: string[];
  expectedDueIdsNoQuiet: string[];
  expectedDueIdsInQuiet: string[];
}

const fixture: Fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/release-alerts-v48.json"), "utf-8")
);

describe("release-alerts v4.8.0 (shared fixture parity)", () => {
  it("evaluates quiet hours identically for overnight, same-day, disabled, and equal spans", () => {
    for (const c of fixture.quietHoursCases) {
      expect(isWithinQuietHours(c.hour, c.config), c.name).toBe(c.expected);
    }
  });

  it("buckets release urgencies and day offsets accurately", () => {
    for (const c of fixture.urgencyCases) {
      expect(daysUntilRelease(c.scheduledAtMs, fixture.nowMs)).toBe(c.expectedDaysAway);
      expect(urgencyBucket(c.scheduledAtMs, fixture.nowMs)).toBe(c.expectedBucket);
    }
  });

  it("computes snooze expiration timestamps for presets", () => {
    for (const s of fixture.snoozePresets) {
      expect(computeSnoozeUntil(fixture.nowMs, s.preset)).toBe(s.expectedMs);
    }
  });

  it("filters dismissed & active snoozes and suppresses due alerts during quiet hours", () => {
    const qh: QuietHoursConfig = { enabled: true, startHour: 22, endHour: 7 };

    const daytime = findDueReleases(fixture.sampleItems, fixture.nowMs, fixture.dismissedIds, fixture.snoozeMap, qh, 12);
    expect(daytime.suppressedByQuietHours).toBe(false);
    expect(daytime.upcomingSorted.map((i) => i.id)).toEqual(fixture.expectedActiveIds);
    expect(daytime.due.map((i) => i.id)).toEqual(fixture.expectedDueIdsNoQuiet);

    const night = findDueReleases(fixture.sampleItems, fixture.nowMs, fixture.dismissedIds, fixture.snoozeMap, qh, 23);
    expect(night.suppressedByQuietHours).toBe(true);
    expect(night.upcomingSorted.map((i) => i.id)).toEqual(fixture.expectedActiveIds);
    expect(night.due.map((i) => i.id)).toEqual(fixture.expectedDueIdsInQuiet);
  });
});
