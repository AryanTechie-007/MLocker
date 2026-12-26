/**
 * Browse free catalogues by genre for recommendations. All key-free; every
 * function returns [] (never throws) when a provider is slow or down.
 * Responses are cached for a day (a week for the TVMaze index).
 */

import type { Candidate } from "@/lib/domain/recommendations";

const DAY = 86400;
const TIMEOUT = 8000;

async function getJson<T>(url: string, revalidate = DAY, headers?: Record<string, string>): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers,
      next: { revalidate },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function yearOf(value: string | undefined | null): number | null {
  const y = Number.parseInt((value || "").slice(0, 4), 10);
  return y >= 1800 && y <= 2200 ? y : null;
}

const stripHtml = (s: string | undefined | null) => (s || "").replace(/<[^>]*>?/g, "").trim();

// ---------------------------------------------------------------------------
// Kitsu (anime, manga)
// ---------------------------------------------------------------------------

const KITSU_HEADERS = { Accept: "application/vnd.api+json" };

interface KitsuList {
  data?: {
    id: string;
    attributes?: {
      canonicalTitle?: string;
      titles?: { en?: string; en_jp?: string };
      posterImage?: { large?: string; medium?: string };
      startDate?: string;
      synopsis?: string;
      averageRating?: string;
      episodeCount?: number;
      chapterCount?: number;
      slug?: string;
      title?: string;
    };
  }[];
}

/** Category slugs and titles of one Kitsu title (used to learn anime/manga taste). */
export async function kitsuCategories(type: "anime" | "manga", id: string): Promise<{ slug: string; title: string }[]> {
  if (!/^\d{1,12}$/.test(id)) return [];
  const json = await getJson<KitsuList>(
    `https://kitsu.io/api/edge/${type}/${id}/categories?fields[categories]=slug,title&page[limit]=20`,
    DAY * 7,
    KITSU_HEADERS
  );
  return (json?.data ?? [])
    .map((c) => ({ slug: c.attributes?.slug ?? "", title: c.attributes?.title ?? "" }))
    .filter((c) => c.slug && c.title);
}

/** Most popular titles in a Kitsu category. */
export async function discoverKitsu(type: "anime" | "manga", categorySlug: string): Promise<Candidate[]> {
  if (!/^[a-z0-9-]{1,40}$/.test(categorySlug)) return [];
  const json = await getJson<KitsuList>(
    `https://kitsu.io/api/edge/${type}?filter[categories]=${categorySlug}&sort=popularityRank&page[limit]=20`,
    DAY,
    KITSU_HEADERS
  );
  return (json?.data ?? []).map((item) => {
    const a = item.attributes ?? {};
    return {
      externalId: String(item.id),
      externalSource: "kitsu",
      mediaType: type,
      title: a.canonicalTitle || a.titles?.en || a.titles?.en_jp || "",
      posterUrl: a.posterImage?.large || a.posterImage?.medium || null,
      year: yearOf(a.startDate),
      genres: [],
      overview: (a.synopsis || "").slice(0, 2000),
      externalRating: a.averageRating ? Math.round(parseFloat(a.averageRating)) / 10 : null,
      ...(type === "anime" && a.episodeCount ? { totalEpisodes: a.episodeCount } : {}),
      ...(type === "manga" && a.chapterCount ? { totalChapters: a.chapterCount } : {}),
    };
  });
}

// ---------------------------------------------------------------------------
// Open Library (books)
// ---------------------------------------------------------------------------

interface OpenLibrarySubject {
  works?: {
    key: string;
    title: string;
    cover_id?: number | null;
    first_publish_year?: number | null;
    authors?: { name: string }[];
  }[];
}

export async function discoverBooks(subject: string): Promise<Candidate[]> {
  if (!/^[a-z0-9_&-]{1,60}$/.test(subject)) return [];
  const json = await getJson<OpenLibrarySubject>(
    `https://openlibrary.org/subjects/${encodeURIComponent(subject)}.json?limit=30`
  );
  return (json?.works ?? []).map((w) => ({
    externalId: w.key.replace("/works/", ""),
    externalSource: "openlibrary",
    mediaType: "novel",
    title: w.title,
    posterUrl: w.cover_id ? `https://covers.openlibrary.org/b/id/${w.cover_id}-L.jpg` : null,
    year: w.first_publish_year ?? null,
    genres: [],
    overview: w.authors?.length ? `By ${w.authors.slice(0, 2).map((a) => a.name).join(", ")}` : "",
    externalRating: null,
  }));
}

// ---------------------------------------------------------------------------
// iTunes charts (movies)
// ---------------------------------------------------------------------------

interface ItunesFeed {
  feed?: {
    entry?: ItunesEntry[] | ItunesEntry;
  };
}
interface ItunesEntry {
  "im:name"?: { label?: string };
  "im:image"?: { label?: string }[];
  "im:releaseDate"?: { label?: string };
  summary?: { label?: string };
  category?: { attributes?: { label?: string } };
  id?: { attributes?: { "im:id"?: string } };
}

/** Current top movies in an iTunes genre. */
export async function discoverMovies(genreId: number): Promise<Candidate[]> {
  if (!Number.isInteger(genreId) || genreId < 4400 || genreId > 4500) return [];
  const json = await getJson<ItunesFeed>(`https://itunes.apple.com/us/rss/topmovies/limit=30/genre=${genreId}/json`);
  return parseItunesMovieFeed(json);
}

/** Current overall top trending movies chart (key-free iTunes RSS feed, cached 6h). */
export async function fetchTrendingMovies(limit = 18): Promise<Candidate[]> {
  const safeLimit = Math.max(1, Math.min(30, Math.round(limit)));
  const json = await getJson<ItunesFeed>(
    `https://itunes.apple.com/us/rss/topmovies/limit=${safeLimit}/json`,
    21600
  );
  return parseItunesMovieFeed(json);
}

function parseItunesMovieFeed(json: ItunesFeed | null): Candidate[] {
  const raw = json?.feed?.entry;
  const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return entries
    .map((e): Candidate | null => {
      const id = e.id?.attributes?.["im:id"];
      const title = e["im:name"]?.label;
      const images = e["im:image"] ?? [];
      const image = images[images.length - 1]?.label ?? null;
      if (!id || !title) return null;
      return {
        externalId: id,
        externalSource: "itunes",
        mediaType: "movie",
        title,
        // Chart artwork is tiny; the same path serves larger sizes.
        posterUrl: image ? image.replace(/\/\d+x\d+bb\.(png|jpg)$/, "/600x900bb.jpg") : null,
        year: yearOf(e["im:releaseDate"]?.label),
        genres: e.category?.attributes?.label ? [e.category.attributes.label] : [],
        overview: (e.summary?.label || "").slice(0, 2000),
        externalRating: null,
      };
    })
    .filter((c): c is Candidate => c !== null);
}

// ---------------------------------------------------------------------------
// TVMaze (TV)
// ---------------------------------------------------------------------------

interface TvMazeIndexShow {
  id: number;
  name: string;
  genres?: string[];
  premiered?: string | null;
  weight?: number;
  rating?: { average?: number | null };
  image?: { medium?: string; original?: string } | null;
  summary?: string | null;
  language?: string | null;
}

/**
 * The first pages of TVMaze's show index: its longest-listed, most-followed
 * shows, with genres and a popularity weight. Filtered by genre in memory.
 */
export async function tvShowPool(pages = 4): Promise<(Candidate & { tvGenres: string[] })[]> {
  const results = await Promise.all(
    Array.from({ length: pages }, (_, page) => getJson<TvMazeIndexShow[]>(`https://api.tvmaze.com/shows?page=${page}`, DAY * 7))
  );
  return results
    .flatMap((r) => r ?? [])
    .filter((s) => (s.weight ?? 0) >= 75 && s.image)
    .map((s) => ({
      externalId: String(s.id),
      externalSource: "tvmaze",
      mediaType: "tv",
      title: s.name,
      posterUrl: s.image?.original || s.image?.medium || null,
      year: yearOf(s.premiered),
      genres: s.genres ?? [],
      tvGenres: s.genres ?? [],
      overview: stripHtml(s.summary).slice(0, 2000),
      externalRating: s.rating?.average ?? null,
      popularity: (s.weight ?? 0) / 100,
    }));
}

// ---------------------------------------------------------------------------
// Steam (games)
// ---------------------------------------------------------------------------

interface SteamGenrePage {
  tabs?: Record<string, { items?: { type: number; id: number }[] }>;
}
interface SteamDetails {
  [id: string]: {
    success: boolean;
    data?: {
      type?: string;
      name?: string;
      short_description?: string;
      genres?: { description: string }[];
      release_date?: { date?: string };
    };
  };
}

/** Top sellers in a Steam genre, with names from the store (at most `max` lookups). */
export async function discoverGames(genre: string, max = 10): Promise<Candidate[]> {
  if (!/^[A-Za-z ]{2,30}$/.test(genre)) return [];
  const page = await getJson<SteamGenrePage>(
    `https://store.steampowered.com/api/getappsingenre/?genre=${encodeURIComponent(genre)}&cc=us&l=english`
  );
  const ids = (page?.tabs?.topsellers?.items ?? [])
    .filter((i) => i.type === 0)
    .map((i) => i.id)
    .slice(0, max);
  const details = await Promise.all(
    ids.map((id) =>
      getJson<SteamDetails>(
        `https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic,genres,release_date&cc=us&l=english`
      )
    )
  );
  return ids
    .map((id, i): Candidate | null => {
      const d = details[i]?.[String(id)];
      if (!d?.success || !d.data?.name || d.data.type !== "game") return null;
      return {
        externalId: String(id),
        externalSource: "steam",
        mediaType: "game",
        title: d.data.name,
        posterUrl: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`,
        year: yearOf(d.data.release_date?.date?.match(/\d{4}/)?.[0]),
        genres: (d.data.genres ?? []).map((g) => g.description).slice(0, 3),
        overview: stripHtml(d.data.short_description).slice(0, 2000),
        externalRating: null,
      };
    })
    .filter((c): c is Candidate => c !== null);
}
