import { MediaSearchResult } from "./types";

interface AniListMedia {
  id: number;
  title?: { english?: string | null; romaji?: string | null; native?: string | null };
  coverImage?: { extraLarge?: string | null; large?: string | null };
  seasonYear?: number | null;
  startDate?: { year?: number | null };
  genres?: string[];
  description?: string | null;
  averageScore?: number | null;
  episodes?: number | null;
  chapters?: number | null;
  popularity?: number | null;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

async function queryAniList(query: string, type: "ANIME" | "MANGA"): Promise<MediaSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const gql = `
    query ($search: String, $type: MediaType) {
      Page(page: 1, perPage: 10) {
        media(search: $search, type: $type, sort: SEARCH_MATCH) {
          id
          title { english romaji native }
          coverImage { extraLarge large }
          seasonYear
          startDate { year }
          genres
          description(asHtml: false)
          averageScore
          episodes
          chapters
          popularity
        }
      }
    }
  `;

  try {
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: gql, variables: { search: trimmed, type } }),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return [];
    const json = await res.json();
    const list: AniListMedia[] = json?.data?.Page?.media || [];

    return list.map((item) => {
      const title = item.title?.english || item.title?.romaji || item.title?.native || trimmed;
      const year = item.seasonYear || item.startDate?.year || null;
      const rating = typeof item.averageScore === "number" ? Math.round((item.averageScore / 10) * 10) / 10 : null;
      const pop = typeof item.popularity === "number" ? Math.min(1, item.popularity / 500000) : 0;

      return {
        externalId: String(item.id),
        externalSource: "anilist",
        mediaType: type === "ANIME" ? "anime" : "manga",
        title,
        posterUrl: item.coverImage?.extraLarge || item.coverImage?.large || null,
        year,
        genres: item.genres?.length ? item.genres.slice(0, 6) : [type === "ANIME" ? "Anime" : "Manga"],
        overview: item.description ? stripTags(item.description).slice(0, 1500) : "",
        externalRating: rating,
        popularity: pop,
        totalEpisodes: type === "ANIME" ? item.episodes || undefined : undefined,
        totalChapters: type === "MANGA" ? item.chapters || undefined : undefined,
      };
    });
  } catch (err) {
    console.error(`AniList ${type} search error:`, err);
    return [];
  }
}

export function searchAniListAnime(query: string): Promise<MediaSearchResult[]> {
  return queryAniList(query, "ANIME");
}

export function searchAniListManga(query: string): Promise<MediaSearchResult[]> {
  return queryAniList(query, "MANGA");
}
