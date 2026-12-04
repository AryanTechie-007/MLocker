import { MediaSearchResult, MediaType } from "./types";

/**
 * Key-free search over English Wikipedia, limited to articles that carry the
 * infobox for the category (film, TV series, video game, book). It fills the
 * gaps of the store-based providers: films not sold on Apple TV (e.g. Iron Man,
 * Casino Royale 2006), console games not on Steam, and books when Open Library
 * is down. Posters come from the article's lead image.
 */
type WikiCategory = Extract<MediaType, "movie" | "tv" | "game" | "novel">;

const INFOBOX: Record<WikiCategory, string> = {
  movie: "Infobox film",
  tv: "Infobox television",
  game: "Infobox video game",
  novel: "Infobox book",
};

const FALLBACK_GENRE: Record<WikiCategory, string> = {
  movie: "Film",
  tv: "TV Series",
  game: "Video Game",
  novel: "Book",
};

interface WikiPage {
  pageid: number;
  title: string;
  index?: number;
  description?: string;
  extract?: string;
  thumbnail?: { source: string };
}

const YEAR_RE = /\b(1[89]\d{2}|20\d{2})\b/;

/** "Casino Royale (2006 film)" -> "Casino Royale" */
export function stripDisambiguation(title: string): string {
  return title.replace(/\s*\([^)]*\)\s*$/, "").trim() || title;
}

/** First plausible year from the short description, the title, or the extract's opening. */
export function extractYear(page: Pick<WikiPage, "title" | "description" | "extract">): number | null {
  for (const text of [page.description, page.title, page.extract?.slice(0, 200)]) {
    const match = text?.match(YEAR_RE);
    if (match) return Number(match[1]);
  }
  return null;
}

/** "1953 novel by Ian Fleming, the first James Bond book" -> "Ian Fleming" */
export function extractAuthor(description: string | undefined): string | null {
  const match = description?.match(/\bby\s+([^,;(]+)/i);
  const name = match?.[1]?.trim();
  return name && name.length <= 80 ? name : null;
}

function isSafeImageUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".wikimedia.org");
  } catch {
    return false;
  }
}

export async function searchWikipedia(
  query: string,
  type: WikiCategory
): Promise<MediaSearchResult[]> {
  const trimmed = (query || "").trim();
  if (!trimmed) return [];

  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: `${trimmed} hastemplate:"${INFOBOX[type]}"`,
    gsrlimit: "10",
    gsrnamespace: "0",
    prop: "pageimages|description|extracts",
    piprop: "thumbnail",
    pithumbsize: "600",
    pilicense: "any",
    exintro: "1",
    explaintext: "1",
    exsentences: "3",
    exlimit: "max",
    origin: "*",
  });

  try {
    const res = await fetch(`https://en.wikipedia.org/w/api.php?${params.toString()}`, {
      headers: { "User-Agent": "MediaLocker/1.0 (personal media tracker)" },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const pages: WikiPage[] = data?.query?.pages || [];

    return pages
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((page, i) => ({
        externalId: String(page.pageid),
        externalSource: "wikipedia" as const,
        mediaType: type,
        title: stripDisambiguation(page.title),
        posterUrl: isSafeImageUrl(page.thumbnail?.source) ? page.thumbnail.source : null,
        year: extractYear(page),
        genres: [FALLBACK_GENRE[type]],
        overview: (page.extract || page.description || "").trim(),
        externalRating: null,
        creator: type === "novel" ? extractAuthor(page.description) : null,
        // Wikipedia's search order tracks notability: the 2006 Casino Royale
        // outranks a 1954 TV adaptation with the same title.
        popularity: Math.max(0, 1 - i / 10),
      }));
  } catch (err) {
    console.error(`Wikipedia ${type} search error:`, err);
    return [];
  }
}
