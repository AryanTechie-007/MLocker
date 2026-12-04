import { searchMovies, searchEbooks } from "./itunes";
import { searchTV } from "./tvmaze";
import { searchGames } from "./steam";
import { searchAnime as searchKitsuAnime, searchManga as searchKitsuManga } from "./kitsu";
import { searchBooks as searchOpenLibraryBooks } from "./openLibrary";
import { searchWikipedia } from "./wikipedia";
import { MediaSearchResult, MediaType } from "./types";

export function normalizeString(str: string): string {
  return (str || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** How well the title matches the query, ignoring poster/rating bonuses. */
export function titleRelevance(title: string, query: string): number {
  const cleanTitle = normalizeString(title);
  const cleanQuery = normalizeString(query);

  if (!cleanTitle || !cleanQuery) return 0;

  // Exact full title match (e.g. "Dune: Part Two" vs "dune part two")
  if (cleanTitle === cleanQuery) return 1000;
  if (cleanTitle.startsWith(cleanQuery)) return 750;
  if (cleanTitle.includes(cleanQuery)) return 500;

  // Check token matching
  const queryTokens = cleanQuery.split(" ").filter((t) => t.length > 1);
  const titleTokens = cleanTitle.split(" ").filter((t) => t.length > 1);
  if (queryTokens.length === 0) return 0;

  let matchedCount = 0;
  for (const qToken of queryTokens) {
    if (titleTokens.some((tToken) => tToken.includes(qToken) || qToken.includes(tToken))) {
      matchedCount++;
    }
  }

  if (matchedCount === queryTokens.length) return 400; // All search words present in title
  if (matchedCount > 0) return Math.round((matchedCount / queryTokens.length) * 200);
  return 0;
}

export function calculateScore(item: MediaSearchResult, query: string): number {
  let score = titleRelevance(item.title, query);
  if (score === 0 && (!normalizeString(item.title) || !normalizeString(query))) return 0;

  // Bonus for items with posters, ratings, and watch providers
  if (item.posterUrl) score += 25;
  if (item.externalRating) score += 15;
  if (item.watchProviders && item.watchProviders.length > 0) score += 20;
  if (item.popularity) score += Math.round(Math.min(1, Math.max(0, item.popularity)) * 40);

  return score;
}

// All providers below are free public APIs that need no API key. Each category
// asks several sources in parallel so one outage or gap doesn't empty the results.
async function safe(
  label: string,
  run: () => Promise<MediaSearchResult[]>
): Promise<MediaSearchResult[]> {
  try {
    return await run();
  } catch (err) {
    console.error(`${label} Search Error:`, err);
    return [];
  }
}

async function combine(...sources: Promise<MediaSearchResult[]>[]): Promise<MediaSearchResult[]> {
  return (await Promise.all(sources)).flat();
}

async function getMovies(query: string): Promise<MediaSearchResult[]> {
  // Wikipedia first: on equal scores the earlier source wins, and its film
  // articles are the canonical ones (Apple's store misses many films).
  return combine(
    safe("Wikipedia Film", () => searchWikipedia(query, "movie")),
    safe("iTunes Movie", () => searchMovies(query))
  );
}

async function getTVShows(query: string): Promise<MediaSearchResult[]> {
  return combine(
    safe("TVMaze", () => searchTV(query)),
    safe("Wikipedia TV", () => searchWikipedia(query, "tv"))
  );
}

async function getAnime(query: string): Promise<MediaSearchResult[]> {
  return safe("Kitsu Anime", () => searchKitsuAnime(query));
}

async function getManga(query: string): Promise<MediaSearchResult[]> {
  return safe("Kitsu Manga", () => searchKitsuManga(query));
}

async function getGamesSafe(query: string): Promise<MediaSearchResult[]> {
  // Steam only lists PC games it sells; Wikipedia covers console and older games.
  return combine(
    safe("Steam Game", () => searchGames(query)),
    safe("Wikipedia Game", () => searchWikipedia(query, "game"))
  );
}

async function getNovels(query: string): Promise<MediaSearchResult[]> {
  // Open Library, Apple Books and Wikipedia in parallel, so books still turn up
  // (with covers) when Open Library is down.
  return combine(
    safe("Open Library Book", () => searchOpenLibraryBooks(query)),
    safe("Apple Books", () => searchEbooks(query)),
    safe("Wikipedia Book", () => searchWikipedia(query, "novel"))
  );
}

export async function searchMedia(
  query: string,
  type?: MediaType | "book" | "all"
): Promise<MediaSearchResult[]> {
  if (!query || query.trim().length === 0) return [];

  const trimmed = query.trim();
  const normalizedType = type === "book" ? "novel" : type;

  if (normalizedType && normalizedType !== "all") {
    return sortAndDeduplicate(await searchCandidatesByType(trimmed, normalizedType), trimmed);
  }

  // Unified Search: Movies, TV Shows, Anime, Manga, Games, and Novels in parallel
  const [movies, tvShows, anime, manga, games, novels] = await Promise.all([
    getMovies(trimmed),
    getTVShows(trimmed),
    getAnime(trimmed),
    getManga(trimmed),
    getGamesSafe(trimmed),
    getNovels(trimmed),
  ]);

  return sortAndDeduplicate(
    [...movies, ...tvShows, ...anime, ...manga, ...games, ...novels],
    trimmed
  );
}

/**
 * All provider results for one media type, without scoring or de-duplication.
 * Used to find a replacement poster, where two works can share a title and the
 * year decides which one is right.
 */
export async function searchCandidatesByType(
  query: string,
  type: MediaType | "book"
): Promise<MediaSearchResult[]> {
  const trimmed = (query || "").trim();
  if (!trimmed) return [];
  switch (type === "book" ? "novel" : type) {
    case "movie":
      return getMovies(trimmed);
    case "tv":
      return getTVShows(trimmed);
    case "anime":
      return getAnime(trimmed);
    case "manga":
      return getManga(trimmed);
    case "game":
      return getGamesSafe(trimmed);
    case "novel":
      return getNovels(trimmed);
    default:
      return [];
  }
}

/** Relevance at which every search word appears in the title. */
const STRONG_MATCH = 400;

export function sortAndDeduplicate(
  items: MediaSearchResult[],
  query: string
): MediaSearchResult[] {
  if (items.length === 0) return [];

  // Score each item
  const scored = items.map((item) => ({
    item,
    relevance: titleRelevance(item.title, query),
    score: calculateScore(item, query),
  }));

  // Keep items with positive relevance; when some titles contain every search
  // word, drop the partial matches (e.g. "Casino Lily" for "casino royale").
  let pool = scored.filter((s) => s.score >= 50);
  if (pool.some((s) => s.relevance >= STRONG_MATCH)) {
    pool = pool.filter((s) => s.relevance >= STRONG_MATCH);
  }
  if (pool.length === 0) pool = scored;

  // Sort descending by relevance score (stable: earlier sources win ties)
  pool.sort((a, b) => b.score - a.score);

  // Deduplicate by media type + title + year, so different works that share a
  // title (Casino Royale 1967 vs 2006) are both kept. Books use the author when
  // known instead of the year, so reprints of one book collapse into one entry.
  const seen = new Set<string>();
  const deduplicated: MediaSearchResult[] = [];

  for (const { item } of pool) {
    const creator = item.mediaType === "novel" && item.creator ? normalizeString(item.creator) : "";
    const distinguisher = creator ? `by:${creator}` : `y:${item.year ?? ""}`;
    const key = `${item.mediaType}:${normalizeString(item.title)}:${distinguisher}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduplicated.push(item);
    }
  }

  return deduplicated.slice(0, 36);
}
