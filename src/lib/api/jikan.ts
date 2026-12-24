import { MediaSearchResult } from "./types";

interface JikanEntry {
  mal_id: number;
  title?: string;
  title_english?: string | null;
  images?: {
    jpg?: { large_image_url?: string | null; image_url?: string | null };
    webp?: { large_image_url?: string | null; image_url?: string | null };
  };
  year?: number | null;
  aired?: { prop?: { from?: { year?: number | null } } };
  published?: { prop?: { from?: { year?: number | null } } };
  genres?: Array<{ name?: string }>;
  synopsis?: string | null;
  score?: number | null;
  episodes?: number | null;
  chapters?: number | null;
}

async function queryJikan(query: string, kind: "anime" | "manga"): Promise<MediaSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  try {
    const res = await fetch(
      `https://api.jikan.moe/v4/${kind}?q=${encodeURIComponent(trimmed)}&limit=8&sfw=true`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(3500),
      }
    );
    if (!res.ok) return [];
    const json = await res.json();
    const list: JikanEntry[] = json?.data || [];

    return list.map((item) => {
      const poster =
        item.images?.webp?.large_image_url ||
        item.images?.jpg?.large_image_url ||
        item.images?.jpg?.image_url ||
        null;
      const year =
        item.year ||
        item.aired?.prop?.from?.year ||
        item.published?.prop?.from?.year ||
        null;
      const genres = (item.genres || []).map((g) => g.name).filter((n): n is string => Boolean(n));

      return {
        externalId: String(item.mal_id),
        externalSource: "jikan",
        mediaType: kind,
        title: item.title_english || item.title || trimmed,
        posterUrl: poster,
        year,
        genres: genres.length > 0 ? genres.slice(0, 6) : [kind === "anime" ? "Anime" : "Manga"],
        overview: (item.synopsis || "").slice(0, 1500),
        externalRating: typeof item.score === "number" ? Math.round(item.score * 10) / 10 : null,
        totalEpisodes: kind === "anime" ? item.episodes || undefined : undefined,
        totalChapters: kind === "manga" ? item.chapters || undefined : undefined,
      };
    });
  } catch (err) {
    console.error(`Jikan ${kind} search error:`, err);
    return [];
  }
}

export function searchJikanAnime(query: string): Promise<MediaSearchResult[]> {
  return queryJikan(query, "anime");
}

export function searchJikanManga(query: string): Promise<MediaSearchResult[]> {
  return queryJikan(query, "manga");
}
