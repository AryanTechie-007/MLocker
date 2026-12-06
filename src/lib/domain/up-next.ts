/**
 * Pure helpers for "Up Next" (the next thing to watch in a show you're
 * following) and upcoming releases (new episodes, game launches). No I/O.
 */

export interface EpisodeInfo {
  season: number | null;
  number: number | null;
  name: string;
  /** ISO timestamp of the first airing, when known. */
  airstamp: string | null;
  type?: string;
}

export interface NextEpisode {
  season: number | null;
  number: number | null;
  name: string;
  airstamp: string | null;
  /** 1-based position in the show's regular episodes (what watchedEpisodes counts). */
  index: number;
  aired: boolean;
}

/**
 * The episode after the ones already watched. watchedEpisodes counts regular
 * episodes from the start of the show, so specials are skipped.
 */
export function nextUnwatchedEpisode(
  episodes: EpisodeInfo[],
  watched: number,
  now: Date = new Date()
): NextEpisode | null {
  const regular = episodes
    .filter((e) => (e.type ?? "regular") === "regular" && e.number !== null)
    .slice()
    .sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.number ?? 0) - (b.number ?? 0));
  const position = Math.max(0, Math.floor(watched));
  const next = regular[position];
  if (!next) return null;
  const at = next.airstamp ? Date.parse(next.airstamp) : NaN;
  return {
    season: next.season,
    number: next.number,
    name: next.name,
    airstamp: next.airstamp,
    index: position + 1,
    aired: Number.isFinite(at) ? at <= now.getTime() : false,
  };
}

export function episodeCode(season: number | null, number: number | null): string {
  if (season === null || number === null) return number !== null ? `Episode ${number}` : "Next episode";
  return `S${String(season).padStart(2, "0")}E${String(number).padStart(2, "0")}`;
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

export interface ParsedRelease {
  /** Earliest moment the release could happen (UTC), or null when unknown. */
  at: Date | null;
  /** True when only the month, quarter or year is known. */
  approximate: boolean;
}

/**
 * Steam's release_date.date is free text: "4 Sep, 2025", "Sep 4, 2025",
 * "September 2026", "Q1 2027", "2027", "Coming soon", "To be announced".
 */
export function parseStoreReleaseDate(text: string | null | undefined): ParsedRelease {
  const raw = (text || "").trim();
  if (!raw) return { at: null, approximate: true };
  const lower = raw.toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ").trim();

  let m = lower.match(/^(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})$/);
  if (m && MONTHS[m[2]] !== undefined) {
    return { at: new Date(Date.UTC(Number(m[3]), MONTHS[m[2]], Number(m[1]))), approximate: false };
  }
  m = lower.match(/^([a-z]{3})[a-z]* (\d{1,2}) (\d{4})$/);
  if (m && MONTHS[m[1]] !== undefined) {
    return { at: new Date(Date.UTC(Number(m[3]), MONTHS[m[1]], Number(m[2]))), approximate: false };
  }
  m = lower.match(/^([a-z]{3})[a-z]* (\d{4})$/);
  if (m && MONTHS[m[1]] !== undefined) {
    return { at: new Date(Date.UTC(Number(m[2]), MONTHS[m[1]], 1)), approximate: true };
  }
  m = lower.match(/^q([1-4]) (\d{4})$/);
  if (m) {
    return { at: new Date(Date.UTC(Number(m[2]), (Number(m[1]) - 1) * 3, 1)), approximate: true };
  }
  m = lower.match(/^(\d{4})$/);
  if (m) return { at: new Date(Date.UTC(Number(m[1]), 0, 1)), approximate: true };

  const iso = Date.parse(raw);
  if (Number.isFinite(iso)) return { at: new Date(iso), approximate: false };
  return { at: null, approximate: true };
}

export interface ScheduleEntry {
  itemId: string;
  title: string;
  posterUrl: string | null;
  mediaType: string;
  /** What is coming: "S02E05 · Name", "Episode 1120", "Release". */
  label: string;
  /** ISO time, or null when only "coming soon" is known. */
  at: string | null;
  approximate: boolean;
}

/**
 * Upcoming entries from now until `horizonDays` ahead, soonest first; undated
 * "coming soon" entries go last. Anything already past is dropped.
 */
export function sortUpcoming(
  entries: ScheduleEntry[],
  now: Date = new Date(),
  horizonDays = 90
): ScheduleEntry[] {
  const start = now.getTime() - 12 * 60 * 60 * 1000; // keep today's earlier airings
  const end = now.getTime() + horizonDays * 24 * 60 * 60 * 1000;
  const dated = entries
    .filter((e) => e.at !== null)
    .filter((e) => {
      const t = Date.parse(e.at as string);
      return Number.isFinite(t) && t >= start && t <= end;
    })
    .sort((a, b) => Date.parse(a.at as string) - Date.parse(b.at as string));
  const undated = entries.filter((e) => e.at === null);
  return [...dated, ...undated];
}

/**
 * Entries that came out within the last `hours` (exact times only): what a
 * "new episode is out" reminder should mention.
 */
export function justReleased(entries: ScheduleEntry[], now: Date = new Date(), hours = 12): ScheduleEntry[] {
  const start = now.getTime() - hours * 60 * 60 * 1000;
  return entries.filter((e) => {
    if (!e.at || e.approximate) return false;
    const t = Date.parse(e.at);
    return Number.isFinite(t) && t >= start && t <= now.getTime();
  });
}

/** Stable key for "already reminded about this". */
export function reminderKey(entry: ScheduleEntry): string {
  return `${entry.itemId}|${entry.label}|${entry.at ?? ""}`;
}
