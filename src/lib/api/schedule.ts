import type { EpisodeInfo } from "@/lib/domain/up-next";

/**
 * Key-free schedule lookups for titles already in the library. Each returns
 * null on any failure so one slow provider never breaks the dashboard.
 * Responses are cached for an hour by Next's fetch cache.
 */

const SAFE_ID = /^\d{1,12}$/;
const FETCH_OPTS = { next: { revalidate: 3600 }, signal: undefined as AbortSignal | undefined };

async function getJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { ...FETCH_OPTS, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export interface TvSchedule {
  status: string | null;
  episodes: EpisodeInfo[];
  nextAiring: EpisodeInfo | null;
}

interface TvMazeEpisode {
  season?: number | null;
  number?: number | null;
  name?: string;
  airstamp?: string | null;
  type?: string;
}

function toEpisode(e: TvMazeEpisode): EpisodeInfo {
  return {
    season: typeof e.season === "number" ? e.season : null,
    number: typeof e.number === "number" ? e.number : null,
    name: typeof e.name === "string" ? e.name : "",
    airstamp: typeof e.airstamp === "string" ? e.airstamp : null,
    type: typeof e.type === "string" ? e.type : "regular",
  };
}

export async function fetchTvSchedule(showId: string): Promise<TvSchedule | null> {
  if (!SAFE_ID.test(showId)) return null;
  const data = (await getJson(
    `https://api.tvmaze.com/shows/${showId}?embed[]=episodes&embed[]=nextepisode`
  )) as {
    status?: string;
    _embedded?: { episodes?: TvMazeEpisode[]; nextepisode?: TvMazeEpisode };
  } | null;
  if (!data) return null;
  return {
    status: typeof data.status === "string" ? data.status : null,
    episodes: (data._embedded?.episodes ?? []).map(toEpisode),
    nextAiring: data._embedded?.nextepisode ? toEpisode(data._embedded.nextepisode) : null,
  };
}

export interface AnimeSchedule {
  status: string | null;
  nextRelease: string | null;
  episodeCount: number | null;
  startDate: string | null;
}

export async function fetchAnimeSchedule(kitsuId: string): Promise<AnimeSchedule | null> {
  if (!SAFE_ID.test(kitsuId)) return null;
  const data = (await getJson(
    `https://kitsu.io/api/edge/anime/${kitsuId}?fields[anime]=status,nextRelease,episodeCount,startDate`
  )) as { data?: { attributes?: Record<string, unknown> } } | null;
  const a = data?.data?.attributes;
  if (!a) return null;
  return {
    status: typeof a.status === "string" ? a.status : null,
    nextRelease: typeof a.nextRelease === "string" ? a.nextRelease : null,
    episodeCount: typeof a.episodeCount === "number" ? a.episodeCount : null,
    startDate: typeof a.startDate === "string" ? a.startDate : null,
  };
}

export interface GameRelease {
  comingSoon: boolean;
  date: string | null;
}

export async function fetchGameRelease(appId: string): Promise<GameRelease | null> {
  if (!SAFE_ID.test(appId)) return null;
  const data = (await getJson(
    `https://store.steampowered.com/api/appdetails?appids=${appId}&filters=release_date`
  )) as Record<string, { success?: boolean; data?: { release_date?: { coming_soon?: boolean; date?: string } } }> | null;
  const entry = data?.[appId];
  if (!entry?.success || !entry.data?.release_date) return null;
  return {
    comingSoon: Boolean(entry.data.release_date.coming_soon),
    date: typeof entry.data.release_date.date === "string" ? entry.data.release_date.date : null,
  };
}
