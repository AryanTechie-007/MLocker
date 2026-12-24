import { describe, it, expect } from "vitest";
import { buildTasteProfile, exportPortableTaste, compareTasteProfiles } from "@/lib/domain/taste-profile";
import { buildWrappedSummary, buildWrappedSvgCard } from "@/lib/domain/wrapped";
import { parseMoodTimeQuery, runDiscoveryMode, DISCOVERY_MODES } from "@/lib/domain/discovery";
import { buildBacklogOverview } from "@/lib/domain/backlog";
import { buildIcsCalendar, groupEventsByDay } from "@/lib/domain/calendar";
import { averageStructuredRating, compareRatingsDelta, parseStructuredRatings } from "@/lib/domain/journal";
import { buildUniversalTimeline, groupTimelineByMonth } from "@/lib/domain/timeline";
import { sortFranchiseEntries, computeFranchiseProgress, STARTER_FRANCHISE_TEMPLATES } from "@/lib/domain/franchises";
import { evaluateAchievements } from "@/lib/domain/achievements";
import { applySmartFilter, fuzzyIncludes, editDistance } from "@/lib/domain/smart-collections";
import { answerLibraryQuery, findDuplicateCandidates } from "@/lib/domain/assistant";
import { isLoopbackHttpUrl, parseEcosystemPreferences } from "@/lib/domain/ecosystem-prefs";
import {
  parseAniListJson,
  parseTraktJson,
  parseSimklJson,
  parseStoryGraphCsv,
  parseHardcoverCsv,
  parseBackloggdCsv,
  parseSteamExport,
  parseNetflixCsv,
  parseKindleClippings,
  parseGenericImport,
  detectExtendedFormat,
} from "@/lib/domain/extended-import";

const SAMPLE_ITEMS = [
  {
    id: "m1",
    mediaType: "anime",
    title: "Cyberpunk: Edgerunners",
    posterUrl: null,
    year: 2022,
    genres: ["Science Fiction", "Cyberpunk", "Action"],
    overview: "Atmospheric futuristic story in Night City",
    status: "completed",
    rating: 10,
    review: "Incredible pacing",
    isFavorite: true,
    totalEpisodes: 10,
    watchedEpisodes: 10,
    totalChapters: null,
    readChapters: null,
    hoursPlayed: null,
    tags: ["futuristic"],
    startDate: "2026-01-01T00:00:00Z",
    endDate: "2026-01-10T00:00:00Z",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-10T00:00:00Z",
  },
  {
    id: "m2",
    mediaType: "movie",
    title: "Interstellar",
    posterUrl: null,
    year: 2014,
    genres: ["Science Fiction", "Drama"],
    overview: "Space exploration emotional journey",
    status: "completed",
    rating: 9,
    review: null,
    isFavorite: true,
    totalEpisodes: null,
    watchedEpisodes: null,
    totalChapters: null,
    readChapters: null,
    hoursPlayed: null,
    tags: ["space"],
    startDate: "2026-02-01T00:00:00Z",
    endDate: "2026-02-01T00:00:00Z",
    createdAt: "2026-02-01T00:00:00Z",
    updatedAt: "2026-02-01T00:00:00Z",
  },
  {
    id: "m3",
    mediaType: "movie",
    title: "Blade Runner 2049",
    posterUrl: null,
    year: 2017,
    genres: ["Science Fiction", "Psychological", "Thriller"],
    overview: "Atmospheric, psychological and futuristic noir",
    status: "plan_to_consume",
    rating: null,
    review: null,
    isFavorite: false,
    totalEpisodes: null,
    watchedEpisodes: null,
    totalChapters: null,
    readChapters: null,
    hoursPlayed: null,
    tags: ["noir"],
    startDate: null,
    endDate: null,
    createdAt: "2025-01-01T00:00:00Z",
    updatedAt: "2025-01-01T00:00:00Z",
  },
  {
    id: "m4",
    mediaType: "novel",
    title: "Dune",
    posterUrl: null,
    year: 1965,
    genres: ["Science Fiction", "Fantasy"],
    overview: "Desert planet politics",
    status: "on_hold",
    rating: 8,
    review: null,
    isFavorite: false,
    totalEpisodes: null,
    watchedEpisodes: null,
    totalChapters: 40,
    readChapters: 12,
    hoursPlayed: null,
    tags: [],
    startDate: "2025-06-01T00:00:00Z",
    endDate: null,
    createdAt: "2025-06-01T00:00:00Z",
    updatedAt: "2025-07-01T00:00:00Z",
  },
];

describe("Ecosystem pure domain modules", () => {
  it("enforces loopback-only local AI URLs", () => {
    expect(isLoopbackHttpUrl("http://127.0.0.1:11434")).toBe(true);
    expect(isLoopbackHttpUrl("http://localhost:11434")).toBe(true);
    expect(isLoopbackHttpUrl("https://api.openai.com/v1")).toBe(false);
    expect(isLoopbackHttpUrl("http://evil.example:11434")).toBe(false);
    expect(parseEcosystemPreferences("invalid").achievementsEnabled).toBe(false);
  });

  it("builds Taste Profile and computes offline friend compatibility", () => {
    const profile = buildTasteProfile(SAMPLE_ITEMS);
    expect(profile.archetype.name).toBe("The Worldbuilder");
    expect(profile.genreDna[0].key).toBe("science fiction");
    expect(profile.ratingPersonality.average).toBe(9);

    const exported = exportPortableTaste("Alice", SAMPLE_ITEMS, profile);
    expect(exported.format).toBe("mlocker-taste");

    const friend = {
      ...exported,
      displayName: "Bob",
      titles: exported.titles.map((t) => ({ ...t, rating: t.title === "Interstellar" ? 5 : t.rating })),
    };
    const compat = compareTasteProfiles(SAMPLE_ITEMS, profile, friend);
    expect(compat.scorePercent).toBeGreaterThan(50);
    expect(compat.sharedFavourites.some((f) => f.title === "Cyberpunk: Edgerunners")).toBe(true);
    expect(compat.biggestDisagreements.some((d) => d.title === "Interstellar")).toBe(true);
  });

  it("builds Wrapped recap excluding private sessions and renders SVG card", () => {
    const summary = buildWrappedSummary(
      SAMPLE_ITEMS,
      [
        { userMediaId: "m1", startedAt: "2026-01-05T12:00:00Z", activeSeconds: 7200, status: "completed", isPrivate: false },
        { userMediaId: "m2", startedAt: "2026-02-05T12:00:00Z", activeSeconds: 36000, status: "completed", isPrivate: true },
      ],
      "year",
      2026
    );
    expect(summary.totalCompleted).toBe(2);
    expect(summary.totalTrackedSeconds).toBe(7200);
    expect(summary.highestRated?.title).toBe("Cyberpunk: Edgerunners");
    const svg = buildWrappedSvgCard(summary, "story");
    expect(svg).toContain("viewBox=\"0 0 1080 1920\"");
    expect(svg).toContain("MLOCKER WRAPPED");
  });

  it("parses mood/time queries and runs all discovery modes including cross-medium", () => {
    const parsed = parseMoodTimeQuery("I have two hours tonight and want something atmospheric, psychological and futuristic movie");
    expect(parsed.maxMinutes).toBe(120);
    expect(parsed.mediaTypeHint).toBe("movie");
    expect(parsed.moodKeywords).toContain("psychological");

    const cross = runDiscoveryMode(SAMPLE_ITEMS, "cross_medium");
    expect(cross.some((r) => r.title === "Cyberpunk 2077")).toBe(true);
    expect(cross.some((r) => r.title === "Neuromancer")).toBe(true);

    for (const mode of DISCOVERY_MODES) {
      const res = runDiscoveryMode(SAMPLE_ITEMS, mode, { seed: 42 });
      expect(Array.isArray(res)).toBe(true);
    }
  });

  it("computes backlog intelligence and decisive next pick", () => {
    const ov = buildBacklogOverview(SAMPLE_ITEMS, 10 * 3600, { now: new Date("2026-12-01T00:00:00Z"), maxMinutes: 120 });
    expect(ov.unstartedCount).toBe(1);
    expect(ov.onHoldCount).toBe(1);
    expect(ov.estimatedTotalHours).toBeGreaterThan(0);
    expect(ov.suggestedNext?.id).toBe("m3");

    // Regression: "Survival Horror" must NOT return an unrelated Action/Drama sci-fi show
    const realBacklog = [
      { ...SAMPLE_ITEMS[2], id: "sg", title: "Supergirl", mediaType: "tv", status: "plan_to_consume", genres: ["Drama", "Action", "Science-Fiction"], overview: "DC Comics superhero drama" },
      { ...SAMPLE_ITEMS[2], id: "dmc", title: "Devil May Cry", mediaType: "tv", status: "plan_to_consume", genres: ["Action", "Fantasy", "Horror"], overview: "Demon hunter vs gates of Hell" },
      { ...SAMPLE_ITEMS[2], id: "tlou2", title: "The Last of Us Part II", mediaType: "game", status: "plan_to_consume", genres: ["Action", "Adventure"], overview: "Roguelike survival experience" },
      { ...SAMPLE_ITEMS[2], id: "fs", title: "Fear Street: Prom Queen", mediaType: "movie", status: "plan_to_consume", genres: ["Film"], overview: "American slasher film" },
    ];
    const horrorPick = buildBacklogOverview(realBacklog, 3600, { mood: "Survival Horror", maxMinutes: 80 * 60 });
    expect(horrorPick.suggestedNext?.id).not.toBe("sg");
    expect(horrorPick.smartQueue.some((i) => i.id === "sg")).toBe(false);
    expect(horrorPick.smartQueue.some((i) => i.id === "dmc")).toBe(true);
    expect(horrorPick.smartQueue.some((i) => i.id === "tlou2")).toBe(true);
    expect(horrorPick.smartQueue.some((i) => i.id === "fs")).toBe(true);

    // Regression: Action (top) + Drama + Adventure must pick The Odyssey Seeker, not The Heartfelt Collector
    const actionProfile = buildTasteProfile([
      ...Array.from({ length: 10 }, (_, i) => ({ ...SAMPLE_ITEMS[0], id: `a-${i}`, genres: ["Action"] })),
      ...Array.from({ length: 6 }, (_, i) => ({ ...SAMPLE_ITEMS[0], id: `d-${i}`, genres: ["Drama"] })),
      ...Array.from({ length: 5 }, (_, i) => ({ ...SAMPLE_ITEMS[0], id: `v-${i}`, genres: ["Adventure"] })),
    ]);
    expect(actionProfile.archetype.name).toBe("The Odyssey Seeker");
    expect(actionProfile.genreDna[0].sharePercent).toBeLessThan(100);
    expect(actionProfile.genreDna[0].barPercent).toBe(100);
  });

  it("exports valid RFC 5545 ICS calendar", () => {
    const events = [
      { id: "e1", title: "Dune; Part Two", mediaType: "movie", at: "2026-12-25T20:00:00Z", label: "Movie night, fun", kind: "session" as const },
    ];
    const ics = buildIcsCalendar(events);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("Dune\\; Part Two — Movie night\\, fun");
    expect(groupEventsByDay(events)["2026-12-25"]).toHaveLength(1);
  });

  it("handles structured ratings, rating deltas, timeline, franchises, achievements", () => {
    const parsed = parseStructuredRatings('{"story":9,"visuals":10}');
    expect(averageStructuredRating(parsed)).toBe(9.5);
    expect(compareRatingsDelta([
      { rating: 7, recordedAt: "2024-01-01T00:00:00Z" },
      { rating: 10, recordedAt: "2026-01-01T00:00:00Z", isRewatch: true },
    ]).delta).toBe(3);

    const tl = buildUniversalTimeline({
      media: SAMPLE_ITEMS,
      ratingHistory: [{ id: "r1", userMediaId: "m1", rating: 10, review: null, isRewatch: true, note: "Still amazing", recordedAt: "2026-03-01T00:00:00Z" }],
      journalEntries: [{ id: "j1", userMediaId: "m1", entryType: "quote", unitLabel: "Ep 10", title: null, body: "I couldn't wait for you to come and clear the cupboards", isSpoiler: true, createdAt: "2026-03-02T00:00:00Z" }],
      sessions: [{ id: "s1", userMediaId: "m1", startedAt: "2026-03-03T00:00:00Z", activeSeconds: 1500, status: "completed", notes: null }],
    });
    expect(tl.length).toBeGreaterThan(4);
    expect(groupTimelineByMonth(tl).length).toBeGreaterThan(0);

    const tmpl = STARTER_FRANCHISE_TEMPLATES[0];
    const view = tmpl.entries.map((e, i) => ({ ...e, id: `fe-${i}`, userMediaId: null, status: i === 0 ? "completed" : null }));
    expect(computeFranchiseProgress(view, true).percent).toBe(50);
    expect(sortFranchiseEntries(view, "chronological", true)).toHaveLength(2);

    const ach = evaluateAchievements({ items: SAMPLE_ITEMS, sessions: [], completedFranchises: 1 });
    expect(ach.achievements.find((a) => a.id === "franchise_master")?.unlocked).toBe(true);
  });

  it("evaluates smart filters, fuzzy matching, and local assistant rules", () => {
    expect(editDistance("dune", "duna")).toBe(1);
    expect(fuzzyIncludes("cyberpunk edgerunners", "cybrpunk")).toBe(true);

    const filtered = applySmartFilter(SAMPLE_ITEMS, { mediaTypes: ["movie"], minRating: 8 });
    expect(filtered.map((i) => i.id)).toEqual(["m2"]);

    const dupes = findDuplicateCandidates([
      { id: "1", title: "Dune", mediaType: "novel" },
      { id: "2", title: "Dune!", mediaType: "novel" },
    ]);
    expect(dupes).toHaveLength(1);

    const ans = answerLibraryQuery("Which anime in my backlog are under 12 episodes?", SAMPLE_ITEMS);
    expect(ans.mode).toBe("local_rules");
    const leftOff = answerLibraryQuery("Where did I leave off in Dune?", SAMPLE_ITEMS);
    expect(leftOff.reply).toContain("Chapter 12");
  });

  it("parses all extended import formats cleanly", () => {
    expect(detectExtendedFormat('{"MediaListCollection":{}}', "anilist.json")).toBe("anilist");
    expect(parseAniListJson(JSON.stringify({
      MediaListCollection: { lists: [{ entries: [{ status: "COMPLETED", score: 90, progress: 12, media: { type: "ANIME", title: { english: "Frieren" }, episodes: 28, seasonYear: 2023, genres: ["Fantasy"] } }] }] },
    })).docs.library.items[0].rating).toBe(9);

    expect(parseTraktJson(JSON.stringify([{ movie: { title: "Arrival", year: 2016 }, rating: 9, last_watched_at: "2026-01-01" }])).docs.library.items).toHaveLength(1);
    expect(parseSimklJson(JSON.stringify({ anime: [{ status: "completed", user_rating: 8, anime: { title: "Akira", year: 1988 } }] })).docs.library.items).toHaveLength(1);
    expect(parseStoryGraphCsv("Title,Authors,Read Status,Star Rating,Review,Last Date Read,Moods\nDune,Frank Herbert,read,5,Great,2026-01-01,epic").docs.library.items[0].rating).toBe(10);
    expect(parseHardcoverCsv("title,status,rating\nNeuromancer,read,4.5").docs.library.items[0].rating).toBe(9);
    expect(parseBackloggdCsv("Name,Status,Rating\nHollow Knight,played,5").docs.library.items[0].mediaType).toBe("game");
    expect(parseSteamExport(JSON.stringify({ response: { games: [{ name: "Portal 2", playtime_forever: 600 }] } })).docs.library.items[0].hoursPlayed).toBe(10);
    expect(parseNetflixCsv("Title,Date\n\"Stranger Things: Season 1: Episode 1\",1/2/26\n\"Arrival\",1/3/26").docs.library.items).toHaveLength(2);
    expect(parseKindleClippings("Neuromancer (William Gibson)\n- Your Highlight\n\nThe sky above the port\n==========").docs.library.items[0].title).toBe("Neuromancer");
    expect(parseGenericImport("title,type,rating\nHades,game,9.5").docs.library.items[0].mediaType).toBe("game");
  });
});
