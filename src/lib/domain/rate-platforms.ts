/**
 * Pure Domain: MLocker v5.6 One-Click "Rate on Platform" External Navigation.
 *
 * Builds safe HTTPS links to popular rating platforms (IMDb, Letterboxd, Trakt,
 * TMDB, TVMaze, AniList, MyAnimeList, Kitsu, Goodreads, The StoryGraph,
 * Open Library, Steam, Backloggd, IGDB). Prefers exact title URLs whenever a
 * matching `MediaProviderRef` (or primary external ID) exists; otherwise falls
 * back to the platform's title search page.
 *
 * Zero Next.js, Electron, or Prisma imports. Mirrored 1:1 in `RatePlatforms.kt`
 * and verified against `shared/fixtures/rate-platforms-v56.json`.
 */

export interface PlatformRefInput {
  provider: string;
  externalId: string;
  url?: string | null;
}

export interface RatePlatformLink {
  platform: string;
  label: string;
  url: string;
  isDirect: boolean;
}

function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function findRef(refs: readonly PlatformRefInput[], aliases: readonly string[]): PlatformRefInput | null {
  const set = new Set(aliases.map((a) => a.toLowerCase()));
  return refs.find((r) => set.has(r.provider.trim().toLowerCase())) ?? null;
}

function isDigits(id: string): boolean {
  return /^\d+$/.test(id.trim());
}

function isImdbId(id: string): boolean {
  return /^tt\d+$/i.test(id.trim());
}

function isOpenLibraryWorkId(id: string): boolean {
  return /^OL\d+W$/i.test(id.trim());
}

function resolveUrl(
  ref: PlatformRefInput | null,
  directFromId: (id: string) => string | null,
  searchUrl: string
): { url: string; isDirect: boolean } {
  const explicit = safeHttpUrl(ref?.url);
  if (explicit) return { url: explicit, isDirect: true };
  if (ref?.externalId) {
    const built = directFromId(ref.externalId.trim());
    if (built) return { url: built, isDirect: true };
  }
  return { url: searchUrl, isDirect: false };
}

export function buildRatePlatformLinks(
  mediaType: string,
  title: string,
  providerRefs: readonly PlatformRefInput[] = [],
  primarySource?: string | null,
  primaryExternalId?: string | null
): RatePlatformLink[] {
  const cleanTitle = title.trim();
  if (!cleanTitle) return [];
  const q = encodeURIComponent(cleanTitle);
  const normType = mediaType.toLowerCase() === "book" ? "novel" : mediaType.toLowerCase();

  const mergedRefs: PlatformRefInput[] = [...providerRefs];
  if (primarySource && primaryExternalId) {
    mergedRefs.push({ provider: primarySource, externalId: primaryExternalId, url: null });
  }

  const pushLink = (
    out: RatePlatformLink[],
    platform: string,
    label: string,
    aliases: readonly string[],
    directFromId: (id: string) => string | null,
    searchUrl: string
  ) => {
    const ref = findRef(mergedRefs, aliases);
    const resolved = resolveUrl(ref, directFromId, searchUrl);
    out.push({ platform, label, url: resolved.url, isDirect: resolved.isDirect });
  };

  const out: RatePlatformLink[] = [];

  if (normType === "movie") {
    pushLink(
      out,
      "imdb",
      "IMDb",
      ["imdb"],
      (id) => (isImdbId(id) ? `https://www.imdb.com/title/${id.toLowerCase()}/` : null),
      `https://www.imdb.com/find/?q=${q}`
    );
    pushLink(
      out,
      "letterboxd",
      "Letterboxd",
      ["letterboxd"],
      () => null,
      `https://letterboxd.com/search/${q}/`
    );
    pushLink(
      out,
      "trakt",
      "Trakt",
      ["trakt"],
      () => null,
      `https://trakt.tv/search/movies?query=${q}`
    );
    pushLink(
      out,
      "tmdb",
      "TMDB",
      ["tmdb", "themoviedb"],
      (id) => (isDigits(id) ? `https://www.themoviedb.org/movie/${id}` : null),
      `https://www.themoviedb.org/search/movie?query=${q}`
    );
    return out;
  }

  if (normType === "tv") {
    pushLink(
      out,
      "imdb",
      "IMDb",
      ["imdb"],
      (id) => (isImdbId(id) ? `https://www.imdb.com/title/${id.toLowerCase()}/` : null),
      `https://www.imdb.com/find/?q=${q}`
    );
    pushLink(
      out,
      "trakt",
      "Trakt",
      ["trakt"],
      () => null,
      `https://trakt.tv/search/shows?query=${q}`
    );
    pushLink(
      out,
      "tmdb",
      "TMDB",
      ["tmdb", "themoviedb"],
      (id) => (isDigits(id) ? `https://www.themoviedb.org/tv/${id}` : null),
      `https://www.themoviedb.org/search/tv?query=${q}`
    );
    pushLink(
      out,
      "tvmaze",
      "TVMaze",
      ["tvmaze"],
      (id) => (isDigits(id) ? `https://www.tvmaze.com/shows/${id}` : null),
      `https://www.tvmaze.com/search?q=${q}`
    );
    return out;
  }

  if (normType === "anime") {
    pushLink(
      out,
      "anilist",
      "AniList",
      ["anilist"],
      (id) => (isDigits(id) ? `https://anilist.co/anime/${id}` : null),
      `https://anilist.co/search/anime?search=${q}`
    );
    pushLink(
      out,
      "mal",
      "MyAnimeList",
      ["mal", "myanimelist"],
      (id) => (isDigits(id) ? `https://myanimelist.net/anime/${id}` : null),
      `https://myanimelist.net/anime.php?q=${q}`
    );
    pushLink(
      out,
      "kitsu",
      "Kitsu",
      ["kitsu"],
      (id) => (isDigits(id) ? `https://kitsu.app/anime/${id}` : null),
      `https://kitsu.app/anime?text=${q}`
    );
    pushLink(
      out,
      "imdb",
      "IMDb",
      ["imdb"],
      (id) => (isImdbId(id) ? `https://www.imdb.com/title/${id.toLowerCase()}/` : null),
      `https://www.imdb.com/find/?q=${q}`
    );
    return out;
  }

  if (normType === "manga") {
    pushLink(
      out,
      "anilist",
      "AniList",
      ["anilist"],
      (id) => (isDigits(id) ? `https://anilist.co/manga/${id}` : null),
      `https://anilist.co/search/manga?search=${q}`
    );
    pushLink(
      out,
      "mal",
      "MyAnimeList",
      ["mal", "myanimelist"],
      (id) => (isDigits(id) ? `https://myanimelist.net/manga/${id}` : null),
      `https://myanimelist.net/manga.php?q=${q}`
    );
    pushLink(
      out,
      "kitsu",
      "Kitsu",
      ["kitsu"],
      (id) => (isDigits(id) ? `https://kitsu.app/manga/${id}` : null),
      `https://kitsu.app/manga?text=${q}`
    );
    return out;
  }

  if (normType === "novel") {
    pushLink(
      out,
      "goodreads",
      "Goodreads",
      ["goodreads"],
      () => null,
      `https://www.goodreads.com/search?q=${q}`
    );
    pushLink(
      out,
      "storygraph",
      "StoryGraph",
      ["storygraph", "thestorygraph"],
      () => null,
      `https://app.thestorygraph.com/browse?search_term=${q}`
    );
    pushLink(
      out,
      "openlibrary",
      "Open Library",
      ["openlibrary"],
      (id) => {
        const clean = id.replace(/^\/works\//i, "");
        return isOpenLibraryWorkId(clean) ? `https://openlibrary.org/works/${clean.toUpperCase()}` : null;
      },
      `https://openlibrary.org/search?q=${q}`
    );
    return out;
  }

  if (normType === "game") {
    pushLink(
      out,
      "steam",
      "Steam",
      ["steam"],
      (id) => (isDigits(id) ? `https://store.steampowered.com/app/${id}` : null),
      `https://store.steampowered.com/search/?term=${q}`
    );
    pushLink(
      out,
      "backloggd",
      "Backloggd",
      ["backloggd"],
      () => null,
      `https://backloggd.com/search/games/${q}/`
    );
    pushLink(
      out,
      "igdb",
      "IGDB",
      ["igdb"],
      () => null,
      `https://www.igdb.com/search?type=138&q=${q}`
    );
    return out;
  }

  return out;
}
