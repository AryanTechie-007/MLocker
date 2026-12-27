import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findDuplicateGroups, type DuplicateCandidateItem } from "@/lib/domain/duplicates";

const fixturePath = path.resolve(process.cwd(), "shared/fixtures/duplicates-v46.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8"));

function toCandidate(raw: Record<string, unknown>): DuplicateCandidateItem {
  return {
    id: String(raw.id),
    mediaType: String(raw.mediaType),
    title: String(raw.title),
    year: typeof raw.year === "number" ? raw.year : null,
    posterUrl: null,
    overview: null,
    genres: null,
    tags: null,
    status: String(raw.status),
    rating: typeof raw.rating === "number" ? raw.rating : null,
    review: null,
    structuredRatings: null,
    formatTag: null,
    isFavorite: false,
    externalId: typeof raw.externalId === "string" ? raw.externalId : null,
    externalSource: typeof raw.externalSource === "string" ? raw.externalSource : null,
    providerRefs: Array.isArray(raw.providerRefs) ? raw.providerRefs : [],
    totalEpisodes: null,
    watchedEpisodes: null,
    totalChapters: null,
    readChapters: null,
    hoursPlayed: null,
    startDate: null,
    endDate: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("Duplicate detection cross-provider matching (v4.6 shared fixtures)", () => {
  it("groups items by shared provider ID and normalized title without crossing media categories", () => {
    const groups = findDuplicateGroups(fixture.items.map(toCandidate));
    expect(groups).toHaveLength(fixture.expectedGroupCount);

    const refGroup = groups.find((g) => g.matchReason === fixture.expectedProviderReason);
    expect(refGroup).toBeDefined();
    expect(refGroup?.items.map((i) => i.id).sort()).toEqual([...fixture.expectedProviderGroupIds].sort());
    expect(refGroup?.sharedProviderKeys).toContain("anilist:16498");

    const titleGroup = groups.find((g) => g.matchReason === fixture.expectedTitleReason);
    expect(titleGroup).toBeDefined();
    expect(titleGroup?.items.map((i) => i.id).sort()).toEqual([...fixture.expectedTitleGroupIds].sort());
  });
});
