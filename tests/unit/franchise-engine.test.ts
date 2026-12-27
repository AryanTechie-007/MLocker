import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeFranchiseProgress,
  sortFranchiseEntries,
  type FranchiseEntryLike,
  type FranchiseOrderMode,
} from "@/lib/domain/franchise-engine";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/franchise-v53.json"), "utf-8")
) as {
  entries: FranchiseEntryLike[];
  statuses: Record<string, string>;
  expectedOrders: Record<FranchiseOrderMode, string[]>;
  expectedProgress: {
    totalEntries: number;
    canonEntries: number;
    linkedEntries: number;
    completedEntries: number;
    completionPercent: number;
    nextUnfinishedTitle: string | null;
  };
};

describe("franchise intelligence v5.3 (shared fixture parity)", () => {
  it("sorts entries identically across chronological, release, and recommended modes", () => {
    for (const mode of ["chronological", "release", "recommended"] as const) {
      expect(sortFranchiseEntries(fixture.entries, mode).map((e) => e.id), mode).toEqual(
        fixture.expectedOrders[mode]
      );
    }
  });

  it("computes canon-aware completion progress and next unfinished entry", () => {
    expect(computeFranchiseProgress(fixture.entries, fixture.statuses)).toEqual(fixture.expectedProgress);
  });
});
