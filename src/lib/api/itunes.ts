import { MediaSearchResult } from "./types";

interface ITunesItem {
  trackId?: number;
  collectionId?: number;
  trackName?: string;
  collectionName?: string;
  kind?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  longDescription?: string;
  shortDescription?: string;
  trackViewUrl?: string;
  artistName?: string;
  description?: string;
  genres?: string[];
  averageUserRating?: number;
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Book search via Apple Books (iTunes Search API, media=ebook). Key-free, and it
 * keeps book search and covers working when Open Library is unavailable.
 */
export async function searchEbooks(query: string): Promise<MediaSearchResult[]> {
  if (!query || !query.trim()) return [];
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query.trim())}&media=ebook&country=us&limit=15`,
      { next: { revalidate: 3600 }, signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const items: ITunesItem[] = data.results || [];

    return items
      .filter((item) => item.trackId && item.trackName)
      .map((item) => {
        const year = item.releaseDate ? new Date(item.releaseDate).getFullYear() || null : null;
        const poster = item.artworkUrl100 ? item.artworkUrl100.replace("100x100bb", "600x900bb") : null;
        const byline = item.artistName ? `By ${item.artistName}` : "";
        const description = item.description ? stripHtml(item.description).slice(0, 1500) : "";

        return {
          externalId: String(item.trackId),
          externalSource: "itunes" as const,
          mediaType: "novel" as const,
          title: item.trackName as string,
          posterUrl: poster,
          year,
          genres: (item.genres || []).filter((g) => g !== "Books").slice(0, 3),
          overview: [byline, description].filter(Boolean).join("\n\n"),
          creator: item.artistName || null,
          externalRating:
            typeof item.averageUserRating === "number"
              ? Math.round(item.averageUserRating * 2 * 10) / 10
              : null,
        };
      });
  } catch (err) {
    console.error("Apple Books Search Error:", err);
    return [];
  }
}

export async function searchTvShows(query: string): Promise<MediaSearchResult[]> {
  if (!query || !query.trim()) return [];
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query.trim())}&media=tvShow&entity=tvSeason&country=us&limit=12`,
      { next: { revalidate: 3600 }, signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const items: ITunesItem[] = data.results || [];
    const seen = new Set<string>();

    return items
      .filter((item) => item.artistName || item.collectionName)
      .flatMap((item) => {
        const rawTitle = (item.artistName || item.collectionName || query)
          .replace(/,?\s*Season\s+\d+.*$/i, "")
          .trim();
        const key = rawTitle.toLowerCase();
        if (!rawTitle || seen.has(key)) return [];
        seen.add(key);

        const year = item.releaseDate ? new Date(item.releaseDate).getFullYear() || null : null;
        const poster = item.artworkUrl100 ? item.artworkUrl100.replace("100x100bb", "600x900bb") : null;
        return [{
          externalId: String(item.collectionId || item.trackId || rawTitle),
          externalSource: "itunes" as const,
          mediaType: "tv" as const,
          title: rawTitle,
          posterUrl: poster,
          year,
          genres: item.primaryGenreName ? [item.primaryGenreName] : ["TV"],
          overview: item.longDescription || item.shortDescription || "",
          externalRating: null,
        }];
      });
  } catch (err) {
    console.error("iTunes TV Search Error:", err);
    return [];
  }
}

export async function searchMovies(query: string): Promise<MediaSearchResult[]> {
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=movie&entity=movie&country=us&limit=18`,
      { next: { revalidate: 3600 }, signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const items: ITunesItem[] = data.results || [];

    // Filter strictly for feature movies (never podcasts, audiobooks, or songs)
    const movies = items.filter((item) => item.kind === "feature-movie");

    return movies.map((item) => {
      let year: number | null = null;
      if (item.releaseDate) {
        year = new Date(item.releaseDate).getFullYear() || null;
      }

      let poster = item.artworkUrl100 || null;
      if (poster) {
        poster = poster.replace("100x100bb", "600x900bb");
      }

      return {
        externalId: String(item.trackId || item.collectionId || Math.random()),
        externalSource: "itunes",
        mediaType: "movie",
        // Apple often appends the year ("Casino Royale (1967)"); it's shown separately.
        title: (item.trackName || item.collectionName || query).replace(/\s*\((19|20)\d{2}\)\s*$/, ""),
        posterUrl: poster,
        year,
        genres: item.primaryGenreName ? [item.primaryGenreName] : ["Movie"],
        overview: item.longDescription || item.shortDescription || "",
        externalRating: null,
        watchProviders: [
          {
            name: "Apple TV",
            url: item.trackViewUrl || undefined,
            type: "stream",
          },
        ],
      };
    });
  } catch (err) {
    console.error("iTunes Movie Search Error:", err);
    return [];
  }
}
