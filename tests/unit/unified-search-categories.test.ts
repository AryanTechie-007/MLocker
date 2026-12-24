import { describe, it, expect, vi, beforeEach } from "vitest";
import { searchMedia } from "@/lib/api/unified-search";
import * as itunes from "@/lib/api/itunes";
import * as tvmaze from "@/lib/api/tvmaze";
import * as kitsu from "@/lib/api/kitsu";
import * as anilist from "@/lib/api/anilist";
import * as jikan from "@/lib/api/jikan";
import * as steam from "@/lib/api/steam";
import * as openLibrary from "@/lib/api/openLibrary";
import * as wikipedia from "@/lib/api/wikipedia";
import { MediaSearchResult } from "@/lib/api/types";

vi.mock("@/lib/api/itunes", () => ({
  searchMovies: vi.fn(),
  searchEbooks: vi.fn(),
  searchTvShows: vi.fn(),
}));

vi.mock("@/lib/api/anilist", () => ({
  searchAniListAnime: vi.fn(),
  searchAniListManga: vi.fn(),
}));

vi.mock("@/lib/api/jikan", () => ({
  searchJikanAnime: vi.fn(),
  searchJikanManga: vi.fn(),
}));

vi.mock("@/lib/api/wikipedia", () => ({
  searchWikipedia: vi.fn(),
}));

vi.mock("@/lib/api/tvmaze", () => ({
  searchTV: vi.fn(),
}));

vi.mock("@/lib/api/kitsu", () => ({
  searchAnime: vi.fn(),
  searchManga: vi.fn(),
}));

vi.mock("@/lib/api/steam", () => ({
  searchGames: vi.fn(),
}));

vi.mock("@/lib/api/openLibrary", () => ({
  searchBooks: vi.fn(),
}));

describe("Unified Search: Six Media Categories & Resilience (key-free providers)", () => {
  const mockMovie: MediaSearchResult = {
    externalId: "m1",
    externalSource: "itunes",
    mediaType: "movie",
    title: "Akira Movie",
    posterUrl: "https://is1-ssl.mzstatic.com/m1.jpg",
    year: 1988,
    genres: ["Animation"],
    overview: "Classic anime film.",
    externalRating: null,
  };

  const mockTV: MediaSearchResult = {
    externalId: "tv1",
    externalSource: "tvmaze",
    mediaType: "tv",
    title: "Cowboy Bebop Series",
    posterUrl: "https://static.tvmaze.com/tv1.jpg",
    year: 1998,
    genres: ["Sci-Fi", "Action"],
    overview: "Space western series.",
    externalRating: 8.9,
  };

  const mockAnime: MediaSearchResult = {
    externalId: "ka1",
    externalSource: "kitsu",
    mediaType: "anime",
    title: "Attack on Titan",
    posterUrl: "https://media.kitsu.app/ka1.jpg",
    year: 2013,
    genres: ["Action"],
    overview: "Humanity fights Titans.",
    externalRating: 8.5,
  };

  const mockManga: MediaSearchResult = {
    externalId: "mg1",
    externalSource: "kitsu",
    mediaType: "manga",
    title: "Berserk Manga",
    posterUrl: "https://media.kitsu.app/mg1.jpg",
    year: 1989,
    genres: ["Dark Fantasy"],
    overview: "Guts journey.",
    externalRating: 9.3,
  };

  const mockGame: MediaSearchResult = {
    externalId: "g1",
    externalSource: "steam",
    mediaType: "game",
    title: "Elden Ring",
    posterUrl: "https://steam.com/g1.jpg",
    year: 2022,
    genres: ["RPG", "Action"],
    overview: "Souls-like game.",
    externalRating: 9.4,
  };

  const mockNovel: MediaSearchResult = {
    externalId: "n1",
    externalSource: "openlibrary",
    mediaType: "novel",
    title: "Dune",
    posterUrl: "https://covers.openlibrary.org/b/id/n1.jpg",
    year: 1965,
    genres: ["Science Fiction"],
    overview: "Frank Herbert masterpiece.",
    externalRating: 8.8,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(itunes.searchMovies).mockResolvedValue([mockMovie]);
    vi.mocked(tvmaze.searchTV).mockResolvedValue([mockTV]);
    vi.mocked(kitsu.searchAnime).mockResolvedValue([mockAnime]);
    vi.mocked(kitsu.searchManga).mockResolvedValue([mockManga]);
    vi.mocked(steam.searchGames).mockResolvedValue([mockGame]);
    vi.mocked(openLibrary.searchBooks).mockResolvedValue([mockNovel]);
    // Secondary sources return nothing unless a test says otherwise.
    vi.mocked(itunes.searchEbooks).mockResolvedValue([]);
    vi.mocked(itunes.searchTvShows).mockResolvedValue([]);
    vi.mocked(anilist.searchAniListAnime).mockResolvedValue([]);
    vi.mocked(anilist.searchAniListManga).mockResolvedValue([]);
    vi.mocked(jikan.searchJikanAnime).mockResolvedValue([]);
    vi.mocked(jikan.searchJikanManga).mockResolvedValue([]);
    vi.mocked(wikipedia.searchWikipedia).mockResolvedValue([]);
  });

  describe("Category-Specific Dispatches", () => {
    it("dispatches 'movie' to iTunes and Wikipedia films only", async () => {
      const results = await searchMedia("Akira", "movie");
      expect(itunes.searchMovies).toHaveBeenCalledWith("Akira");
      expect(wikipedia.searchWikipedia).toHaveBeenCalledWith("Akira", "movie");
      expect(wikipedia.searchWikipedia).toHaveBeenCalledTimes(1);
      expect(tvmaze.searchTV).not.toHaveBeenCalled();
      expect(kitsu.searchAnime).not.toHaveBeenCalled();
      expect(kitsu.searchManga).not.toHaveBeenCalled();
      expect(steam.searchGames).not.toHaveBeenCalled();
      expect(openLibrary.searchBooks).not.toHaveBeenCalled();

      expect(results.length).toBeGreaterThan(0);
      expect(results.every((r) => r.mediaType === "movie")).toBe(true);
      expect(results[0].externalSource).toBe("itunes");
    });

    it("dispatches 'tv' to TVMaze and Wikipedia TV only", async () => {
      const results = await searchMedia("Cowboy Bebop", "tv");
      expect(tvmaze.searchTV).toHaveBeenCalledWith("Cowboy Bebop");
      expect(wikipedia.searchWikipedia).toHaveBeenCalledWith("Cowboy Bebop", "tv");
      expect(itunes.searchMovies).not.toHaveBeenCalled();
      expect(kitsu.searchManga).not.toHaveBeenCalled();
      expect(openLibrary.searchBooks).not.toHaveBeenCalled();

      expect(results.length).toBeGreaterThan(0);
      expect(results.every((r) => r.mediaType === "tv")).toBe(true);
      expect(results[0].externalSource).toBe("tvmaze");
    });

    it("dispatches 'anime' to Kitsu, AniList, Jikan, and Wikipedia in parallel", async () => {
      const results = await searchMedia("Attack on Titan", "anime");
      expect(kitsu.searchAnime).toHaveBeenCalledWith("Attack on Titan");
      expect(anilist.searchAniListAnime).toHaveBeenCalledWith("Attack on Titan");
      expect(jikan.searchJikanAnime).toHaveBeenCalledWith("Attack on Titan");
      expect(wikipedia.searchWikipedia).toHaveBeenCalledWith("Attack on Titan", "tv");
      expect(itunes.searchMovies).not.toHaveBeenCalled();
      expect(tvmaze.searchTV).not.toHaveBeenCalled();
      expect(kitsu.searchManga).not.toHaveBeenCalled();

      expect(results[0].externalSource).toBe("kitsu");
      expect(results.every((r) => r.mediaType === "anime")).toBe(true);
    });

    it("dispatches 'game' to Steam and Wikipedia games only", async () => {
      const results = await searchMedia("Elden Ring", "game");
      expect(steam.searchGames).toHaveBeenCalledWith("Elden Ring");
      expect(wikipedia.searchWikipedia).toHaveBeenCalledWith("Elden Ring", "game");
      expect(itunes.searchMovies).not.toHaveBeenCalled();
      expect(kitsu.searchManga).not.toHaveBeenCalled();
      expect(openLibrary.searchBooks).not.toHaveBeenCalled();

      expect(results.length).toBeGreaterThan(0);
      expect(results.every((r) => r.mediaType === "game")).toBe(true);
    });

    it("dispatches 'manga' to Kitsu, AniList, Jikan, and Wikipedia in parallel", async () => {
      const results = await searchMedia("Berserk", "manga");
      expect(kitsu.searchManga).toHaveBeenCalledWith("Berserk");
      expect(anilist.searchAniListManga).toHaveBeenCalledWith("Berserk");
      expect(jikan.searchJikanManga).toHaveBeenCalledWith("Berserk");
      expect(kitsu.searchAnime).not.toHaveBeenCalled();
      expect(itunes.searchMovies).not.toHaveBeenCalled();
      expect(steam.searchGames).not.toHaveBeenCalled();
      expect(openLibrary.searchBooks).not.toHaveBeenCalled();

      expect(results.every((r) => r.mediaType === "manga")).toBe(true);
      expect(results[0].externalSource).toBe("kitsu");
    });

    it("dispatches 'novel' to Open Library, Apple Books and Wikipedia books", async () => {
      const results = await searchMedia("Dune", "novel");
      expect(openLibrary.searchBooks).toHaveBeenCalledWith("Dune");
      expect(itunes.searchEbooks).toHaveBeenCalledWith("Dune");
      expect(wikipedia.searchWikipedia).toHaveBeenCalledWith("Dune", "novel");
      expect(itunes.searchMovies).not.toHaveBeenCalled();
      expect(kitsu.searchManga).not.toHaveBeenCalled();
      expect(steam.searchGames).not.toHaveBeenCalled();

      expect(results.every((r) => r.mediaType === "novel")).toBe(true);
      expect(results[0].externalSource).toBe("openlibrary");
    });

    it("normalizes 'book' alias to 'novel' and dispatches to Open Library", async () => {
      const results = await searchMedia("Dune", "book");
      expect(openLibrary.searchBooks).toHaveBeenCalledWith("Dune");
      expect(itunes.searchMovies).not.toHaveBeenCalled();
      expect(results.every((r) => r.mediaType === "novel")).toBe(true);
    });
  });

  describe("Provider failures", () => {
    it("returns an empty array when Kitsu anime fails", async () => {
      vi.mocked(kitsu.searchAnime).mockRejectedValue(new Error("Kitsu down"));
      const results = await searchMedia("Attack on Titan", "anime");
      expect(results).toEqual([]);
    });

    it("returns an empty array when every movie source fails", async () => {
      vi.mocked(itunes.searchMovies).mockRejectedValue(new Error("iTunes down"));
      vi.mocked(wikipedia.searchWikipedia).mockRejectedValue(new Error("Wikipedia down"));
      const results = await searchMedia("Akira", "movie");
      expect(results).toEqual([]);
    });

    it("still finds films Apple doesn't sell via Wikipedia when iTunes fails", async () => {
      vi.mocked(itunes.searchMovies).mockRejectedValue(new Error("iTunes down"));
      vi.mocked(wikipedia.searchWikipedia).mockResolvedValue([
        { ...mockMovie, externalId: "w1", externalSource: "wikipedia", title: "Iron Man", year: 2008 },
      ]);
      const results = await searchMedia("Iron Man", "movie");
      expect(results.map((r) => [r.title, r.year, r.externalSource])).toEqual([["Iron Man", 2008, "wikipedia"]]);
    });

    it("still returns books with covers when Open Library is down", async () => {
      vi.mocked(openLibrary.searchBooks).mockRejectedValue(new Error("ECONNREFUSED"));
      vi.mocked(itunes.searchEbooks).mockResolvedValue([
        { ...mockNovel, externalId: "a1", externalSource: "itunes", posterUrl: "https://is1-ssl.mzstatic.com/a1/600x900bb.jpg" },
      ]);
      const results = await searchMedia("Dune", "novel");
      expect(results).toHaveLength(1);
      expect(results[0].externalSource).toBe("itunes");
      expect(results[0].posterUrl).toContain("mzstatic.com");
    });

    it("never needs an API key from the environment", async () => {
      const saved = process.env.TMDB_API_KEY;
      delete process.env.TMDB_API_KEY;
      try {
        const results = await searchMedia("Search Query", "all");
        expect(results.length).toBeGreaterThan(0);
      } finally {
        if (saved !== undefined) process.env.TMDB_API_KEY = saved;
      }
    });
  });

  describe("Unified 'all' Search: Six-Way Concurrent Dispatch & Resilience", () => {
    it("calls all six category providers when category is 'all'", async () => {
      const results = await searchMedia("Search Query", "all");

      expect(itunes.searchMovies).toHaveBeenCalledWith("Search Query");
      expect(tvmaze.searchTV).toHaveBeenCalledWith("Search Query");
      expect(kitsu.searchAnime).toHaveBeenCalledWith("Search Query");
      expect(kitsu.searchManga).toHaveBeenCalledWith("Search Query");
      expect(steam.searchGames).toHaveBeenCalledWith("Search Query");
      expect(openLibrary.searchBooks).toHaveBeenCalledWith("Search Query");

      const types = results.map((r) => r.mediaType);
      for (const t of ["movie", "tv", "anime", "manga", "game", "novel"]) {
        expect(types).toContain(t);
      }
    });

    it("defaults to 'all' six categories when type parameter is omitted", async () => {
      const results = await searchMedia("Search Query");
      expect(itunes.searchMovies).toHaveBeenCalledWith("Search Query");
      expect(tvmaze.searchTV).toHaveBeenCalledWith("Search Query");
      expect(openLibrary.searchBooks).toHaveBeenCalledWith("Search Query");
      expect(results.length).toBeGreaterThan(0);
    });

    it("continues and returns remaining results when individual providers fail", async () => {
      vi.mocked(openLibrary.searchBooks).mockRejectedValue(new Error("OpenLibrary 503"));
      vi.mocked(kitsu.searchManga).mockRejectedValue(new Error("Kitsu ETIMEDOUT"));

      const results = await searchMedia("Search Query", "all");
      const types = results.map((r) => r.mediaType);
      expect(types).toContain("movie");
      expect(types).toContain("tv");
      expect(types).toContain("anime");
      expect(types).toContain("game");
      expect(types).not.toContain("manga");
      expect(types).not.toContain("novel");
    });
  });

  describe("Category Isolation and Deduplication", () => {
    it("keeps different works that share a title (Casino Royale 1967 and 2006)", async () => {
      vi.mocked(itunes.searchMovies).mockResolvedValue([{ ...mockMovie, title: "Casino Royale", year: 1967 }]);
      vi.mocked(wikipedia.searchWikipedia).mockResolvedValue([
        { ...mockMovie, externalId: "w2006", externalSource: "wikipedia", title: "Casino Royale", year: 2006 },
        { ...mockMovie, externalId: "w1967", externalSource: "wikipedia", title: "Casino Royale", year: 1967 },
      ]);
      const results = await searchMedia("Casino Royale", "movie");
      expect(results.map((r) => r.year).sort()).toEqual([1967, 2006]);
      // Same work from two sources is merged; on a tie the Wikipedia entry is kept.
      expect(results.find((r) => r.year === 1967)?.externalSource).toBe("wikipedia");
    });

    it("drops partial-title matches when some titles contain every search word", async () => {
      vi.mocked(kitsu.searchManga).mockResolvedValue([{ ...mockManga, title: "Casino Lily", externalRating: 7.2 }]);
      vi.mocked(itunes.searchMovies).mockResolvedValue([{ ...mockMovie, title: "Casino Royale", year: 1967 }]);
      const results = await searchMedia("Casino Royale", "all");
      expect(results.map((r) => r.title)).toEqual(["Casino Royale"]);
    });

    it("keeps partial matches when nothing matches every search word", async () => {
      vi.mocked(kitsu.searchManga).mockResolvedValue([{ ...mockManga, title: "Casino Lily" }]);
      vi.mocked(itunes.searchMovies).mockResolvedValue([]);
      vi.mocked(tvmaze.searchTV).mockResolvedValue([]);
      vi.mocked(kitsu.searchAnime).mockResolvedValue([]);
      vi.mocked(steam.searchGames).mockResolvedValue([]);
      vi.mocked(openLibrary.searchBooks).mockResolvedValue([]);
      const results = await searchMedia("Casino Royale", "all");
      expect(results.map((r) => r.title)).toEqual(["Casino Lily"]);
    });

    it("preserves identical titles across different categories", async () => {
      const sharedTitle = "Cyberpunk";
      vi.mocked(steam.searchGames).mockResolvedValue([{ ...mockGame, title: sharedTitle }]);
      vi.mocked(kitsu.searchAnime).mockResolvedValue([{ ...mockAnime, title: sharedTitle }]);
      vi.mocked(itunes.searchMovies).mockResolvedValue([]);
      vi.mocked(tvmaze.searchTV).mockResolvedValue([]);
      vi.mocked(kitsu.searchManga).mockResolvedValue([]);
      vi.mocked(openLibrary.searchBooks).mockResolvedValue([]);

      const results = await searchMedia(sharedTitle, "all");
      const matched = results.filter((r) => r.title === sharedTitle);
      expect(matched.length).toBe(2);
      expect(matched.map((r) => r.mediaType).sort()).toEqual(["anime", "game"]);
    });
  });
});
