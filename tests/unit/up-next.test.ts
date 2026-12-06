import { describe, it, expect, vi } from "vitest";
import {
  episodeCode,
  justReleased,
  nextUnwatchedEpisode,
  parseStoreReleaseDate,
  reminderKey,
  sortUpcoming,
  type EpisodeInfo,
  type ScheduleEntry,
} from "@/lib/domain/up-next";
import { buildSchedule, type ScheduleItem } from "@/lib/db/up-next";

const NOW = new Date("2026-12-06T12:00:00Z");

const ep = (season: number, number: number | null, airstamp: string | null, type = "regular"): EpisodeInfo => ({
  season,
  number,
  name: `S${season}E${number}`,
  airstamp,
  type,
});

describe("nextUnwatchedEpisode", () => {
  const episodes = [
    ep(2, 1, "2026-11-01T01:00:00Z"),
    ep(1, 2, "2025-01-08T01:00:00Z"),
    ep(1, 1, "2025-01-01T01:00:00Z"),
    ep(1, null, "2025-02-01T01:00:00Z", "significant_special"),
    ep(2, 2, "2026-12-20T01:00:00Z"),
  ];

  it("counts regular episodes in season order and skips specials", () => {
    expect(nextUnwatchedEpisode(episodes, 0, NOW)).toMatchObject({ season: 1, number: 1, index: 1, aired: true });
    expect(nextUnwatchedEpisode(episodes, 2, NOW)).toMatchObject({ season: 2, number: 1, index: 3, aired: true });
  });

  it("marks future episodes as not aired, and returns null when caught up", () => {
    expect(nextUnwatchedEpisode(episodes, 3, NOW)).toMatchObject({ season: 2, number: 2, aired: false });
    expect(nextUnwatchedEpisode(episodes, 4, NOW)).toBeNull();
  });

  it("treats bad watched counts as zero", () => {
    expect(nextUnwatchedEpisode(episodes, -3, NOW)?.index).toBe(1);
  });
});

describe("episodeCode", () => {
  it("formats season and episode", () => {
    expect(episodeCode(1, 5)).toBe("S01E05");
    expect(episodeCode(null, 7)).toBe("Episode 7");
    expect(episodeCode(null, null)).toBe("Next episode");
  });
});

describe("parseStoreReleaseDate", () => {
  it.each([
    ["4 Sep, 2025", "2025-09-04", false],
    ["Sep 4, 2025", "2025-09-04", false],
    ["September 2026", "2026-09-01", true],
    ["Q3 2027", "2027-07-01", true],
    ["2028", "2028-01-01", true],
    ["2027-03-15", "2027-03-15", false],
  ])("%s", (text, iso, approximate) => {
    const parsed = parseStoreReleaseDate(text);
    expect(parsed.at?.toISOString().slice(0, 10)).toBe(iso);
    expect(parsed.approximate).toBe(approximate);
  });

  it("returns no date for 'Coming soon' or empty", () => {
    expect(parseStoreReleaseDate("Coming soon").at).toBeNull();
    expect(parseStoreReleaseDate("To be announced").at).toBeNull();
    expect(parseStoreReleaseDate("").at).toBeNull();
    expect(parseStoreReleaseDate(null).at).toBeNull();
  });
});

const entry = (over: Partial<ScheduleEntry>): ScheduleEntry => ({
  itemId: "i",
  title: "T",
  posterUrl: null,
  mediaType: "tv",
  label: "S01E01",
  at: null,
  approximate: false,
  ...over,
});

describe("sortUpcoming / justReleased", () => {
  const list = [
    entry({ itemId: "late", at: "2026-12-30T00:00:00Z" }),
    entry({ itemId: "tba", at: null }),
    entry({ itemId: "soon", at: "2026-12-07T00:00:00Z" }),
    entry({ itemId: "earlier-today", at: "2026-12-06T08:00:00Z" }),
    entry({ itemId: "past", at: "2026-11-01T00:00:00Z" }),
    entry({ itemId: "far", at: "2027-12-01T00:00:00Z" }),
  ];

  it("orders soonest first, keeps today's airings, drops the past and far future, puts TBA last", () => {
    expect(sortUpcoming(list, NOW, 90).map((e) => e.itemId)).toEqual(["earlier-today", "soon", "late", "tba"]);
  });

  it("reminds only about exact times that passed in the last 12 hours", () => {
    const due = justReleased(
      [...list, entry({ itemId: "approx", at: "2026-12-06T10:00:00Z", approximate: true })],
      NOW,
      12
    );
    expect(due.map((e) => e.itemId)).toEqual(["earlier-today"]);
  });

  it("builds a stable reminder key", () => {
    expect(reminderKey(entry({ itemId: "a", label: "S01E02", at: "x" }))).toBe("a|S01E02|x");
  });
});

describe("buildSchedule", () => {
  const item = (over: Partial<ScheduleItem>): ScheduleItem => ({
    id: "id",
    title: "Title",
    posterUrl: null,
    mediaType: "tv",
    externalId: "82",
    externalSource: "tvmaze",
    status: "in_progress",
    watchedEpisodes: 1,
    ...over,
  });

  const fetchers = {
    tv: vi.fn(async () => ({
      status: "Running",
      episodes: [ep(1, 1, "2025-01-01T00:00:00Z"), ep(1, 2, "2025-01-08T00:00:00Z"), ep(1, 3, "2026-12-08T01:00:00Z")],
      nextAiring: ep(1, 3, "2026-12-08T01:00:00Z"),
    })),
    anime: vi.fn(async (id: string) =>
      id === "12"
        ? { status: "current", nextRelease: "2026-12-13T00:30:00Z", episodeCount: null, startDate: "1999-10-20" }
        : { status: "upcoming", nextRelease: null, episodeCount: 12, startDate: "2027-01-31" }
    ),
    game: vi.fn(async (id: string) =>
      id === "1" ? { comingSoon: true, date: "Q1 2027" } : { comingSoon: false, date: "4 Sep, 2025" }
    ),
  };

  it("lists the next episode and the next airing for a show in progress", async () => {
    const { upNext, upcoming } = await buildSchedule([item({ id: "got" })], fetchers, NOW);
    expect(upNext).toEqual([
      expect.objectContaining({ itemId: "got", label: "S01E02 · S1E2", episodeIndex: 2, aired: true }),
    ]);
    expect(upcoming).toEqual([expect.objectContaining({ itemId: "got", label: "S01E03 · S1E3" })]);
  });

  it("covers anime and unreleased games, and ignores dropped or unsupported titles", async () => {
    const { upNext, upcoming } = await buildSchedule(
      [
        item({ id: "op", mediaType: "anime", externalSource: "kitsu", externalId: "12", watchedEpisodes: 1100 }),
        item({ id: "new-anime", mediaType: "anime", externalSource: "kitsu", externalId: "99", status: "plan_to_consume" }),
        item({ id: "game", mediaType: "game", externalSource: "steam", externalId: "1", status: "plan_to_consume" }),
        item({ id: "released", mediaType: "game", externalSource: "steam", externalId: "2" }),
        item({ id: "dropped", status: "dropped" }),
        item({ id: "manual", externalSource: "manual" }),
        item({ id: "no-id", externalId: null }),
      ],
      fetchers,
      NOW
    );
    expect(upNext.map((e) => [e.itemId, e.label])).toEqual([["op", "Episode 1101"]]);
    expect(upcoming.map((e) => [e.itemId, e.label, e.approximate])).toEqual([
      ["op", "New episode", false],
      ["game", "Release", true], // Q1 2027 = 1 Jan, before the 31 Jan premiere
      ["new-anime", "Premiere", false],
    ]);
  });

  it("skips titles whose provider lookup fails", async () => {
    const failing = { tv: async () => null, anime: async () => null, game: async () => null };
    const result = await buildSchedule([item({}), item({ mediaType: "game", externalSource: "steam" })], failing, NOW);
    expect(result).toEqual({ upNext: [], upcoming: [] });
  });

  it("does not suggest another episode once every episode is watched", async () => {
    const { upNext } = await buildSchedule(
      [item({ mediaType: "anime", externalSource: "kitsu", externalId: "99", watchedEpisodes: 12 })],
      fetchers,
      NOW
    );
    expect(upNext).toEqual([]);
  });
});
