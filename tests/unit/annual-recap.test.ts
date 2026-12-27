import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeAnnualRecap,
  formatRecapMarkdown,
  type RatingDriftPair,
  type RecapMediaItem,
  type RecapSessionItem,
} from "@/lib/domain/annual-recap";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/annual-recap-v52.json"), "utf-8")
) as {
  year: number;
  media: RecapMediaItem[];
  sessions: RecapSessionItem[];
  unitEventCounts: { completedUnits: number; rewatchEvents: number };
  ratingDrifts: RatingDriftPair[];
  expected: {
    totalCompleted: number;
    totalActiveHours: number;
    completionVelocityPerMonth: number;
    peakMonth: number;
    rewatchCount: number;
    unitCompletions: number;
    ratingDriftAvg: number;
    topGenre: string;
  };
};

describe("annual recap analytics v5.2 (shared fixture parity)", () => {
  it("computes velocity, active hours, peak month, rewatches, and rating drift", () => {
    const recap = computeAnnualRecap(
      fixture.year,
      fixture.media,
      fixture.sessions,
      fixture.unitEventCounts.completedUnits,
      fixture.unitEventCounts.rewatchEvents,
      fixture.ratingDrifts
    );
    expect(recap.totalCompleted).toBe(fixture.expected.totalCompleted);
    expect(recap.totalActiveHours).toBe(fixture.expected.totalActiveHours);
    expect(recap.completionVelocityPerMonth).toBe(fixture.expected.completionVelocityPerMonth);
    expect(recap.peakMonth).toBe(fixture.expected.peakMonth);
    expect(recap.rewatchCount).toBe(fixture.expected.rewatchCount);
    expect(recap.unitCompletions).toBe(fixture.expected.unitCompletions);
    expect(recap.ratingDriftAvg).toBe(fixture.expected.ratingDriftAvg);
    expect(recap.topGenres[0]?.genre).toBe(fixture.expected.topGenre);

    const md = formatRecapMarkdown(recap);
    expect(md).toContain("MLocker 2026 Annual Recap");
    expect(md).toContain("Frieren");
  });
});
