import { searchMovies, searchEbooks, searchTvShows } from "./itunes";
import { searchTV } from "./tvmaze";
import { searchGames } from "./steam";
import { searchAnime as searchKitsuAnime, searchManga as searchKitsuManga } from "./kitsu";
import { searchAniListAnime, searchAniListManga } from "./anilist";
import { searchJikanAnime, searchJikanManga } from "./jikan";
import { searchBooks as searchOpenLibraryBooks } from "./openLibrary";
import { searchWikipedia } from "./wikipedia";
import { MediaSearchResult, MediaType } from "./types";

const PROVIDER_TIMEOUT_MS = 3500;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const searchCache = new Map<string, { expiresAt: number; data: MediaSearchResult[] }>();

function cacheGet(key: string): MediaSearchResult[] | null {
  if (process.env.VITEST) return null;
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    searchCache.delete(key);
    return null;
  }
  return entry.data;
}

function cacheSet(key: string, data: MediaSearchResult[]) {
  if (process.env.VITEST) return;
  if (searchCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  searchCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data });
}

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
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<MediaSearchResult[]>((resolve) => {
      timer = setTimeout(() => resolve([]), PROVIDER_TIMEOUT_MS);
    });
    return await Promise.race([run(), timeout]);
  } catch (err) {
    console.error(`${label} Search Error:`, err);
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function combine(...sources: Promise<MediaSearchResult[]>[]): Promise<MediaSearchResult[]> {
  return (await Promise.all(sources)).flat();
}

async function getMovies(query: string): Promise<MediaSearchResult[]> {
  return combine(
    safe("Wikipedia Film", () => searchWikipedia(query, "movie")),
    safe("iTunes Movie", () => searchMovies(query))
  );
}

async function getTVShows(query: string): Promise<MediaSearchResult[]> {
  return combine(
    safe("TVMaze", () => searchTV(query)),
    safe("iTunes TV", () => searchTvShows(query)),
    safe("Wikipedia TV", () => searchWikipedia(query, "tv"))
  );
}

async function getAnime(query: string): Promise<MediaSearchResult[]> {
  return combine(
    safe("Kitsu Anime", () => searchKitsuAnime(query)),
    safe("AniList Anime", () => searchAniListAnime(query)),
    safe("Jikan Anime", () => searchJikanAnime(query)),
    safe("Wikipedia Anime", () => searchWikipedia(query, "tv"))
  );
}

async function getManga(query: string): Promise<MediaSearchResult[]> {
  return combine(
    safe("Kitsu Manga", () => searchKitsuManga(query)),
    safe("AniList Manga", () => searchAniListManga(query)),
    safe("Jikan Manga", () => searchJikanManga(query)),
    safe("Wikipedia Manga", () => searchWikipedia(query, "novel"))
  );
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
  const cacheKey = `search|${normalizedType || "all"}|${trimmed.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  let results: MediaSearchResult[];
  if (normalizedType && normalizedType !== "all") {
    results = sortAndDeduplicate(await searchCandidatesByType(trimmed, normalizedType), trimmed);
  } else {
    // Unified Search: all 6 categories in parallel with per-provider timeouts
    const [movies, tvShows, anime, manga, games, novels] = await Promise.all([
      getMovies(trimmed),
      getTVShows(trimmed),
      getAnime(trimmed),
      getManga(trimmed),
      getGamesSafe(trimmed),
      getNovels(trimmed),
    ]);
    results = sortAndDeduplicate(
      [...movies, ...tvShows, ...anime, ...manga, ...games, ...novels],
      trimmed
    );
  }

  cacheSet(cacheKey, results);
  return results;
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
  const norm = type === "book" ? "novel" : type;
  const cacheKey = `cand|${norm}|${trimmed.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  let out: MediaSearchResult[];
  switch (norm) {
    case "movie":
      out = await getMovies(trimmed);
      break;
    case "tv":
      out = await getTVShows(trimmed);
      break;
    case "anime":
      out = await getAnime(trimmed);
      break;
    case "manga":
      out = await getManga(trimmed);
      break;
    case "game":
      out = await getGamesSafe(trimmed);
      break;
    case "novel":
      out = await getNovels(trimmed);
      break;
    default:
      out = [];
  }
  cacheSet(cacheKey, out);
  return out;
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
  const seen = new Map<string, MediaSearchResult>();
  const deduplicated: MediaSearchResult[] = [];

  for (const { item } of pool) {
    const creator = item.mediaType === "novel" && item.creator ? normalizeString(item.creator) : "";
    const distinguisher = creator ? `by:${creator}` : `y:${item.year ?? ""}`;
    const key = `${item.mediaType}:${normalizeString(item.title)}:${distinguisher}`;
    const existing = seen.get(key);
    if (!existing) {
      const copy = { ...item };
      seen.set(key, copy);
      deduplicated.push(copy);
    } else {
      // Adopt missing poster/overview/rating from secondary providers
      if (!existing.posterUrl && item.posterUrl) existing.posterUrl = item.posterUrl;
      if (!existing.overview && item.overview) existing.overview = item.overview;
      if (existing.externalRating === null && item.externalRating !== null) {
        existing.externalRating = item.externalRating;
      }
    }
  }

  return deduplicated.slice(0, 36);
}
