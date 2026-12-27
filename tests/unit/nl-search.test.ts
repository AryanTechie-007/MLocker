import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { matchesNlSearch, parseNlQuery, type NlSearchableItem } from "@/lib/domain/nl-search";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/nl-search-v51.json"), "utf-8")
) as {
  parseCases: {
    name: string;
    query: string;
    expectedMediaType: string | null;
    expectedStatus: string | null;
    expectedGenres: string[];
    expectedMinRating: number | null;
    expectedMaxHours: number | null;
    expectedMinHours: number | null;
    expectedFavoriteOnly: boolean;
    expectedRewatchedOnly: boolean;
  }[];
  items: NlSearchableItem[];
  matchCases: { query: string; expectedIds: string[] }[];
};

describe("natural-language library search v5.1 (shared fixture parity)", () => {
  it("parses structured filters and generates toggleable chips", () => {
    for (const c of fixture.parseCases) {
      const parsed = parseNlQuery(c.query);
      expect(parsed.mediaType, c.name).toBe(c.expectedMediaType);
      expect(parsed.status, c.name).toBe(c.expectedStatus);
      expect(parsed.genres, c.name).toEqual(c.expectedGenres);
      expect(parsed.minRating, c.name).toBe(c.expectedMinRating);
      expect(parsed.maxHours, c.name).toBe(c.expectedMaxHours);
      expect(parsed.minHours, c.name).toBe(c.expectedMinHours);
      expect(parsed.favoriteOnly, c.name).toBe(c.expectedFavoriteOnly);
      expect(parsed.rewatchedOnly, c.name).toBe(c.expectedRewatchedOnly);
      expect(parsed.chips.length, c.name).toBeGreaterThan(0);
    }
  });

  it("filters matching items accurately and respects disabled chip IDs", () => {
    for (const mc of fixture.matchCases) {
      const parsed = parseNlQuery(mc.query);
      const ids = fixture.items.filter((i) => matchesNlSearch(i, parsed)).map((i) => i.id);
      expect(ids, mc.query).toEqual(mc.expectedIds);
    }

    const parsed = parseNlQuery("completed anime I rewatched");
    const withoutRewatch = fixture.items.filter((i) =>
      matchesNlSearch(i, parsed, new Set(["flag:rewatched", "type:anime"]))
    );
    expect(withoutRewatch.length).toBe(2);
  });
});
