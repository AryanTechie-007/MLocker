import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applySmartFilter,
  type FilterableMediaItem,
  type SmartFilter,
} from "@/lib/domain/smart-collections";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/smart-collections-v54.json"), "utf-8")
) as {
  nowMs: number;
  items: {
    id: string;
    title: string;
    mediaType: string;
    status: string;
    year: number | null;
    rating: number | null;
    isFavorite: boolean;
    genres: string[];
    tags: string[];
    repeatCount: number;
    hasProviderRef: boolean;
    lastActivityAtMs: number;
  }[];
  cases: { name: string; filter: SmartFilter; expectedIds: string[] }[];
};

describe("advanced smart collections v5.4 (shared fixture parity)", () => {
  const domainItems: FilterableMediaItem[] = fixture.items.map((i) => ({
    ...i,
    posterUrl: null,
    overview: null,
    totalEpisodes: null,
    watchedEpisodes: 0,
    totalChapters: null,
    readChapters: 0,
    hoursPlayed: 0,
    createdAt: new Date(i.lastActivityAtMs),
    updatedAt: new Date(i.lastActivityAtMs),
  }));

  it("evaluates AND/OR rule groups including repeatCount, hasProviderRef, and inactiveDaysMin", () => {
    for (const c of fixture.cases) {
      const matchedIds = applySmartFilter(domainItems, c.filter, fixture.nowMs).map((i) => i.id);
      expect(matchedIds, c.name).toEqual(c.expectedIds);
    }
  });
});
