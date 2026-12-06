import {
  episodeCode,
  nextUnwatchedEpisode,
  parseStoreReleaseDate,
  sortUpcoming,
  type ScheduleEntry,
} from "@/lib/domain/up-next";
import type { AnimeSchedule, GameRelease, TvSchedule } from "@/lib/api/schedule";

export interface ScheduleItem {
  id: string;
  title: string;
  posterUrl: string | null;
  mediaType: string;
  externalId: string | null;
  externalSource: string | null;
  status: string;
  watchedEpisodes: number | null;
}

export interface UpNextEntry {
  itemId: string;
  title: string;
  posterUrl: string | null;
  mediaType: string;
  /** "S01E05 · Name" or "Episode 6". */
  label: string;
  /** Episode number in watchedEpisodes terms, used by "Mark watched". */
  episodeIndex: number;
  /** null when the provider doesn't say whether it has aired yet. */
  aired: boolean | null;
  at: string | null;
}

export interface ScheduleFetchers {
  tv(id: string): Promise<TvSchedule | null>;
  anime(id: string): Promise<AnimeSchedule | null>;
  game(id: string): Promise<GameRelease | null>;
}

/** Statuses that still care about new releases. */
const FOLLOWING = new Set(["in_progress", "plan_to_consume", "on_hold", "completed"]);

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function withName(code: string, name: string): string {
  return name ? `${code} · ${name}` : code;
}

export async function buildSchedule(
  items: ScheduleItem[],
  fetchers: ScheduleFetchers,
  now: Date = new Date()
): Promise<{ upNext: UpNextEntry[]; upcoming: ScheduleEntry[] }> {
  const upNext: UpNextEntry[] = [];
  const upcoming: ScheduleEntry[] = [];

  const relevant = items.filter(
    (i) =>
      i.externalId &&
      FOLLOWING.has(i.status) &&
      ((i.mediaType === "tv" && i.externalSource === "tvmaze") ||
        (i.mediaType === "anime" && i.externalSource === "kitsu") ||
        (i.mediaType === "game" && i.externalSource === "steam"))
  );

  await mapLimit(relevant, 6, async (item) => {
    const base = {
      itemId: item.id,
      title: item.title,
      posterUrl: item.posterUrl,
      mediaType: item.mediaType,
    };
    const id = item.externalId as string;

    if (item.mediaType === "tv") {
      const tv = await fetchers.tv(id);
      if (!tv) return;
      if (item.status === "in_progress") {
        const next = nextUnwatchedEpisode(tv.episodes, item.watchedEpisodes ?? 0, now);
        if (next) {
          upNext.push({
            ...base,
            label: withName(episodeCode(next.season, next.number), next.name),
            episodeIndex: next.index,
            aired: next.aired,
            at: next.airstamp,
          });
        }
      }
      if (tv.nextAiring?.airstamp) {
        upcoming.push({
          ...base,
          label: withName(episodeCode(tv.nextAiring.season, tv.nextAiring.number), tv.nextAiring.name),
          at: tv.nextAiring.airstamp,
          approximate: false,
        });
      }
      return;
    }

    if (item.mediaType === "anime") {
      const anime = await fetchers.anime(id);
      const watched = item.watchedEpisodes ?? 0;
      if (item.status === "in_progress") {
        const total = anime?.episodeCount ?? null;
        if (total === null || watched < total) {
          upNext.push({
            ...base,
            label: `Episode ${watched + 1}`,
            episodeIndex: watched + 1,
            aired: anime?.status === "finished" ? true : null,
            at: null,
          });
        }
      }
      if (!anime) return;
      if (anime.status === "current" && anime.nextRelease) {
        upcoming.push({ ...base, label: "New episode", at: anime.nextRelease, approximate: false });
      } else if ((anime.status === "upcoming" || anime.status === "unreleased") && anime.startDate) {
        const parsed = parseStoreReleaseDate(anime.startDate);
        upcoming.push({
          ...base,
          label: "Premiere",
          at: parsed.at ? parsed.at.toISOString() : null,
          approximate: parsed.approximate,
        });
      }
      return;
    }

    if (item.mediaType === "game") {
      const game = await fetchers.game(id);
      if (!game?.comingSoon) return;
      const parsed = parseStoreReleaseDate(game.date);
      upcoming.push({
        ...base,
        label: "Release",
        at: parsed.at ? parsed.at.toISOString() : null,
        approximate: parsed.approximate,
      });
    }
  });

  // Aired episodes first (ready to watch), then by air time.
  upNext.sort((a, b) => {
    const rank = (e: UpNextEntry) => (e.aired === true ? 0 : e.aired === null ? 1 : 2);
    return rank(a) - rank(b) || (a.at ? Date.parse(a.at) : 0) - (b.at ? Date.parse(b.at) : 0);
  });

  return { upNext, upcoming: sortUpcoming(upcoming, now, 90).slice(0, 30) };
}
