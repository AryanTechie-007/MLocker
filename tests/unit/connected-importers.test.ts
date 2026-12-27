import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  detectExtendedFormat,
  parseAniListJson,
  parseSteamExport,
  parseStoryGraphCsv,
  parseTraktJson,
} from "@/lib/domain/extended-import";

const fixturePath = path.resolve(process.cwd(), "shared/fixtures/connected-importers-v43.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8"));

describe("Connected Importers (v4.3 shared fixtures)", () => {
  it("parses AniList JSON with covers, sanitized descriptions, dates, repeat tags, and canonical links", () => {
    const raw = JSON.stringify(fixture.anilist.payload);
    expect(detectExtendedFormat(raw, fixture.anilist.fileName)).toBe("anilist");
    const res = parseAniListJson(raw);
    const items = res.docs.library.items;
    expect(items).toHaveLength(fixture.anilist.expectedCount);

    const first = items[0];
    expect(first.mediaType).toBe(fixture.anilist.expectedFirst.mediaType);
    expect(first.title).toBe(fixture.anilist.expectedFirst.title);
    expect(first.rating).toBe(fixture.anilist.expectedFirst.rating);
    expect(first.watchedEpisodes).toBe(fixture.anilist.expectedFirst.watchedEpisodes);
    expect(first.totalEpisodes).toBe(fixture.anilist.expectedFirst.totalEpisodes);
    expect(first.sources[0]?.url).toBe(fixture.anilist.expectedFirst.sourceUrl);
    expect(first.externalId).toBeNull();
    expect(first.overview).not.toContain("<i>");
    expect(first.tags).toContain("rewatch");
    expect(first.startDate).toBe("2024-01-05T00:00:00.000Z");
    expect(first.endDate).toBe("2024-03-22T00:00:00.000Z");
  });

  it("parses Trakt object exports and merges duplicate watched + rating entries", () => {
    const raw = JSON.stringify(fixture.trakt.objectPayload);
    expect(detectExtendedFormat(raw, fixture.trakt.fileName)).toBe("trakt");
    const res = parseTraktJson(raw);
    const items = res.docs.library.items;
    expect(items).toHaveLength(fixture.trakt.expectedCount);

    const arrival = items.find((i) => i.title === "Arrival");
    expect(arrival?.rating).toBe(fixture.trakt.expectedArrivalRating);
    expect(arrival?.status).toBe("completed");
    expect(arrival?.sources[0]?.url).toBe(fixture.trakt.expectedArrivalSourceUrl);
    expect(arrival?.externalId).toBeNull();

    const andor = items.find((i) => i.title === "Andor");
    expect(andor?.status).toBe("plan_to_consume");
  });

  it("parses Steam JSON with playtime hours and store links", () => {
    const raw = JSON.stringify(fixture.steam.payload);
    expect(detectExtendedFormat(raw, fixture.steam.fileName)).toBe("steam");
    const res = parseSteamExport(raw);
    const items = res.docs.library.items;
    expect(items).toHaveLength(fixture.steam.expectedCount);
    expect(items[0].hoursPlayed).toBe(fixture.steam.expectedFirstHours);
    expect(items[0].sources[0]?.url).toBe(fixture.steam.expectedFirstSourceUrl);
    expect(items[1].status).toBe("plan_to_consume");
  });

  it("parses StoryGraph CSV with currently-reading, reread tags, moods, and UID link", () => {
    const raw = fixture.storygraph.csv as string;
    expect(detectExtendedFormat(raw, fixture.storygraph.fileName)).toBe("storygraph");
    const res = parseStoryGraphCsv(raw);
    const items = res.docs.library.items;
    expect(items).toHaveLength(fixture.storygraph.expectedCount);
    expect(items[0].rating).toBe(fixture.storygraph.expectedFirstRating);
    expect(items[0].tags).toEqual(fixture.storygraph.expectedFirstTags);
    expect(items[0].sources[0]?.url).toContain("thestorygraph.com/books/9780441172719");
    expect(items[1].status).toBe("in_progress");
  });
});
