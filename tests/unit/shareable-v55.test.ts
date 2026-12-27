import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareStatsSnapshots,
  exportCollectionJson,
  parsePortableCollection,
  parsePortableStats,
  type PortableStatsFile,
} from "@/lib/domain/collection-export";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/shareable-v55.json"), "utf-8")
) as {
  mine: PortableStatsFile;
  friend: PortableStatsFile;
  expected: {
    overlapPercent: number;
    sharedCount: number;
    sharedBacklogPicks: string[];
    topSplitTitle: string;
    topSplitDiff: number;
  };
};

describe("shareable collections, stats snapshots & friend comparisons v5.5", () => {
  it("round-trips portable .mlcollection.json archives cleanly", () => {
    const raw = exportCollectionJson({
      name: "Sci-Fi Essentials",
      description: "Top picks",
      items: [{ order: 0, title: "Dune", mediaType: "movie", year: 2021, rating: 9.5, status: "completed" }],
    });
    const parsed = parsePortableCollection(raw);
    expect(parsed?.format).toBe("mlocker-collection");
    expect(parsed?.items).toHaveLength(1);
    expect(parsePortableCollection("{bad json")).toBeNull();
  });

  it("compares two .mlstats.json snapshots identically to shared fixture", () => {
    expect(parsePortableStats(JSON.stringify(fixture.mine))?.displayName).toBe("Aryan");
    const cmp = compareStatsSnapshots(fixture.mine, fixture.friend);
    expect(cmp.overlapPercent).toBe(fixture.expected.overlapPercent);
    expect(cmp.sharedCount).toBe(fixture.expected.sharedCount);
    expect(cmp.sharedBacklogPicks).toEqual(fixture.expected.sharedBacklogPicks);
    expect(cmp.ratingSplits[0]?.title).toBe(fixture.expected.topSplitTitle);
    expect(cmp.ratingSplits[0]?.diff).toBe(fixture.expected.topSplitDiff);
  });
});
