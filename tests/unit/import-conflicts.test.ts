import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeConflictDiffFields,
  formatProgressLabel,
  pickConflictAction,
  resolveConflictingMedia,
  type ImportComparableMedia,
  type ImportConflictStrategy,
} from "@/lib/domain/import-conflicts";

interface MergeFixture {
  name: string;
  action: ImportConflictStrategy;
  existing: ImportComparableMedia;
  incoming: ImportComparableMedia;
  expectedStatus: string;
  expectedRating: number | null;
  expectedIsFavorite: boolean;
  expectedWatchedEpisodes?: number;
  expectedTotalEpisodes?: number | null;
  expectedReadChapters?: number;
  expectedHoursPlayed?: number;
  expectedGenres: string[];
  expectedTags: string[];
  expectedDiffFields: string[];
}

const fixturePath = path.resolve(process.cwd(), "shared/fixtures/import-conflicts-v42.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8")) as { mergeCases: MergeFixture[] };

describe("Import Conflicts domain (v4.2 shared fixtures)", () => {
  it("matches every shared merge/overwrite fixture", () => {
    for (const c of fixture.mergeCases) {
      const diffs = computeConflictDiffFields(c.existing, c.incoming);
      expect(diffs, c.name).toEqual(c.expectedDiffFields);

      const resolved = resolveConflictingMedia(c.existing, c.incoming, c.action);
      expect(resolved, c.name).not.toBeNull();
      expect(resolved?.status, c.name).toBe(c.expectedStatus);
      expect(resolved?.rating, c.name).toBe(c.expectedRating);
      expect(resolved?.isFavorite, c.name).toBe(c.expectedIsFavorite);
      expect(resolved?.genres, c.name).toEqual(c.expectedGenres);
      expect(resolved?.tags, c.name).toEqual(c.expectedTags);
      if (c.expectedWatchedEpisodes !== undefined) {
        expect(resolved?.watchedEpisodes, c.name).toBe(c.expectedWatchedEpisodes);
      }
      if (c.expectedTotalEpisodes !== undefined) {
        expect(resolved?.totalEpisodes, c.name).toBe(c.expectedTotalEpisodes);
      }
      if (c.expectedReadChapters !== undefined) {
        expect(resolved?.readChapters, c.name).toBe(c.expectedReadChapters);
      }
      if (c.expectedHoursPlayed !== undefined) {
        expect(resolved?.hoursPlayed, c.name).toBe(c.expectedHoursPlayed);
      }
    }
  });

  it("handles skip action, per-ref overrides, and progress labels", () => {
    const sample = fixture.mergeCases[0];
    expect(resolveConflictingMedia(sample.existing, sample.incoming, "skip")).toBeNull();
    expect(pickConflictAction("r1", { r1: "overwrite" }, "skip")).toBe("overwrite");
    expect(pickConflictAction("r2", { r2: "add" }, "merge")).toBe("merge");
    expect(formatProgressLabel(sample.incoming)).toBe("Ep 87/87");
    expect(formatProgressLabel(fixture.mergeCases[1].existing)).toBe("120.5h");
  });
});
