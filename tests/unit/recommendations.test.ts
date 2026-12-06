import { describe, it, expect, vi } from "vitest";
import {
  genreKey,
  itemWeight,
  tasteProfile,
  itunesMovieGenre,
  openLibrarySubject,
  steamGenre,
  tvmazeGenre,
  kitsuCategorySlug,
  rankCandidates,
  type Candidate,
} from "@/lib/domain/recommendations";
import { buildRecommendations, recommendableTypes, type LibraryTasteItem, type DiscoverFetchers } from "@/lib/db/recommendations";

const item = (over: Partial<LibraryTasteItem>): LibraryTasteItem => ({
  mediaType: "movie",
  genres: [],
  rating: null,
  isFavorite: false,
  status: "completed",
  externalId: null,
  externalSource: null,
  ...over,
});

const cand = (title: string, over: Partial<Candidate> = {}): Candidate => ({
  externalId: title.toLowerCase().replace(/\W+/g, "-"),
  externalSource: "itunes",
  mediaType: "movie",
  title,
  posterUrl: `https://img.test/${encodeURIComponent(title)}.jpg`,
  year: 2020,
  genres: [],
  overview: "",
  externalRating: null,
  ...over,
});

describe("taste profile", () => {
  it("normalises genre names and drops placeholders", () => {
    expect(genreKey("Science-Fiction")).toBe("science fiction");
    expect(genreKey("Sci-Fi & Fantasy")).toBe("science fiction");
    expect(genreKey("Anime")).toBeNull();
    expect(genreKey("Video Game")).toBeNull();
    expect(genreKey("  Drama ")).toBe("drama");
  });

  it("weights favourites and high ratings up and dropped titles down", () => {
    expect(itemWeight({ status: "completed", isFavorite: true, rating: 10 })).toBeGreaterThan(
      itemWeight({ status: "completed", isFavorite: false, rating: 7 })
    );
    expect(itemWeight({ status: "dropped", isFavorite: false, rating: 3 })).toBeLessThan(0);
  });

  it("ranks genres per type, heaviest first, ignoring disliked ones", () => {
    const profile = tasteProfile([
      item({ genres: ["Thriller", "Drama"], rating: 9, isFavorite: true }),
      item({ genres: ["Drama"], rating: 7 }),
      item({ genres: ["Horror"], rating: 2, status: "dropped" }),
      item({ mediaType: "tv", genres: ["Comedy"], rating: 8 }),
      item({ mediaType: "music", genres: ["Jazz"], rating: 10 }),
    ]);
    expect(profile.get("movie")!.map((g) => g.label)).toEqual(["Drama", "Thriller"]);
    expect(profile.get("tv")!.map((g) => g.key)).toEqual(["comedy"]);
    expect(profile.has("music" as never)).toBe(false);
  });

  it("lists types with signal, counting Kitsu seeds for anime and manga", () => {
    const types = recommendableTypes([
      item({ genres: ["Drama"], rating: 7 }),
      item({ mediaType: "anime", genres: ["Anime"], rating: 10, isFavorite: true, externalSource: "kitsu", externalId: "1" }),
    ]);
    expect(types).toEqual(["anime", "movie"]);
  });
});

describe("genre mappings", () => {
  it("maps to each catalogue's browse keys", () => {
    expect(itunesMovieGenre("science fiction")).toBe(4413);
    expect(itunesMovieGenre("crime")).toBe(4416);
    expect(itunesMovieGenre("drama")).toBe(4406);
    expect(itunesMovieGenre("cooking")).toBeNull();
    expect(openLibrarySubject("fantasy fiction")).toBe("fantasy");
    expect(openLibrarySubject("mysteries and thrillers")).toBe("mystery_and_detective_stories");
    expect(steamGenre("rpg")).toBe("RPG");
    expect(steamGenre("action")).toBe("Action");
    expect(tvmazeGenre("science fiction")).toBe("Science-Fiction");
    expect(kitsuCategorySlug("slice of life")).toBe("slice-of-life");
    expect(kitsuCategorySlug("science fiction")).toBe("science-fiction");
  });
});

describe("rankCandidates", () => {
  const drama = { key: "drama", label: "Drama", weight: 3 };
  const thriller = { key: "thriller", label: "Thriller", weight: 2 };

  it("skips what the user owns, merges pools and prefers multi-genre matches", () => {
    const recs = rankCandidates(
      [
        { genre: drama, candidates: [cand("Owned By Id", { externalId: "own-1" }), cand("Owned Title"), cand("Only Drama"), cand("Both")] },
        { genre: thriller, candidates: [cand("Both"), cand("Only Thriller")] },
      ],
      [
        { mediaType: "movie", title: "Something else", externalId: "own-1" },
        { mediaType: "movie", title: "owned title", externalId: null },
      ]
    );
    expect(recs.map((r) => r.title)).toEqual(["Both", "Only Drama", "Only Thriller"]);
    expect(recs[0].because).toEqual(["Drama", "Thriller"]);
  });

  it("drops candidates without a poster and keeps one entry per franchise", () => {
    const recs = rankCandidates(
      [
        {
          genre: drama,
          candidates: [
            cand("Attack on Titan"),
            cand("Attack on Titan Season 2"),
            cand("No Poster", { posterUrl: null }),
            cand("Frieren Season 2"),
          ],
        },
      ],
      [{ mediaType: "movie", title: "Frieren", externalId: null }]
    );
    expect(recs.map((r) => r.title)).toEqual(["Attack on Titan"]);
  });

  it("respects the limit", () => {
    const many = Array.from({ length: 30 }, (_, i) => cand(`Film ${String.fromCharCode(65 + (i % 26))}${i}`));
    expect(rankCandidates([{ genre: drama, candidates: many }], [], 5)).toHaveLength(5);
  });
});

describe("buildRecommendations", () => {
  const fetchers = (): DiscoverFetchers => ({
    kitsuCategories: vi.fn(async () => [
      { slug: "fantasy", title: "Fantasy" },
      { slug: "anime", title: "Anime" },
    ]),
    discoverKitsu: vi.fn(async (_t, slug: string) => [cand(`Kitsu ${slug}`, { mediaType: "anime", externalSource: "kitsu" })]),
    discoverBooks: vi.fn(async (subject: string) => [cand(`Book ${subject}`, { mediaType: "novel" })]),
    discoverMovies: vi.fn(async (id: number) => [cand(`Movie ${id}`)]),
    tvShowPool: vi.fn(async () => [
      { ...cand("Show A", { mediaType: "tv", popularity: 0.9 }), tvGenres: ["Drama"] },
      { ...cand("Show B", { mediaType: "tv", popularity: 0.95 }), tvGenres: ["Comedy"] },
    ]),
    discoverGames: vi.fn(async (g: string) => [cand(`Game ${g}`, { mediaType: "game" })]),
  });

  it("browses one pool per distinct catalogue genre", async () => {
    const f = fetchers();
    const r = await buildRecommendations(
      "movie",
      [item({ genres: ["Mystery", "Crime", "Drama"], rating: 9 })],
      [],
      f
    );
    // Mystery and Crime both map to iTunes "Thriller", so it is fetched once.
    expect(f.discoverMovies).toHaveBeenCalledTimes(2);
    expect(r.items.map((i) => i.title).sort()).toEqual(["Movie 4406", "Movie 4416"]);
  });

  it("learns anime taste from Kitsu categories of liked titles", async () => {
    const f = fetchers();
    const r = await buildRecommendations(
      "anime",
      [
        item({ mediaType: "anime", genres: ["Anime"], rating: 10, externalSource: "kitsu", externalId: "7" }),
        item({ mediaType: "anime", genres: ["Anime"], rating: 2, status: "dropped", externalSource: "kitsu", externalId: "8" }),
      ],
      [],
      f
    );
    expect(f.kitsuCategories).toHaveBeenCalledTimes(1);
    expect(f.kitsuCategories).toHaveBeenCalledWith("anime", "7");
    expect(r.because).toEqual(["Fantasy"]);
    expect(r.items[0].title).toBe("Kitsu fantasy");
  });

  it("filters the TV index by genre and skips network calls without a profile", async () => {
    const f = fetchers();
    const r = await buildRecommendations("tv", [item({ mediaType: "tv", genres: ["Drama"], rating: 8 })], [], f);
    expect(r.items.map((i) => i.title)).toEqual(["Show A"]);
    const none = await buildRecommendations("game", [], [], f);
    expect(none.items).toEqual([]);
    expect(f.discoverGames).not.toHaveBeenCalled();
  });
});
