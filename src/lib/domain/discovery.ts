/**
 * Pure Domain: Intelligent Discovery, Cross-Medium Bridge Engine,
 * 10 Discovery Modes, and Mood / Time Query Parsing.
 */

import { genreKey, itemWeight } from "./recommendations";
import { normalizeTitle } from "./cover-fallback";

export const DISCOVERY_MODES = [
  "similar_to_favourites",
  "cross_medium",
  "hidden_gems",
  "short_and_worth_it",
  "weekend_marathon",
  "critically_acclaimed",
  "finish_backlog",
  "outside_comfort_zone",
  "recently_released",
  "forgotten_favourites",
  "random_pick",
] as const;

export type DiscoveryMode = (typeof DISCOVERY_MODES)[number];

export const DISCOVERY_MODE_LABELS: Record<DiscoveryMode, { label: string; description: string }> = {
  similar_to_favourites: { label: "Similar to Your Favourites", description: "Matches your highest-rated genres & tags" },
  cross_medium: { label: "Cross-Medium Bridges", description: "Stories linked across movies, anime, manga, games & books" },
  hidden_gems: { label: "Hidden Gems", description: "Strong matches that aren't your most crowded genres" },
  short_and_worth_it: { label: "Short & Worth It", description: "Fits neatly into an evening (~2–5 hours)" },
  weekend_marathon: { label: "Weekend Marathon", description: "Deep multi-episode or multi-hour epics" },
  critically_acclaimed: { label: "Critically Acclaimed", description: "Your highest-scoring titles & standout picks" },
  finish_backlog: { label: "Finish Your Backlog", description: "Unstarted & paused titles ready to resume" },
  outside_comfort_zone: { label: "Outside Your Comfort Zone", description: "Genres you haven't explored much yet" },
  recently_released: { label: "Recently Released", description: "Newest release years in your collection" },
  forgotten_favourites: { label: "Forgotten Favourites", description: "Loved titles you haven't touched in a while" },
  random_pick: { label: "Random Pick", description: "One spontaneous roll from your eligible library" },
};

export interface DiscoveryItem {
  id: string;
  mediaType: string;
  title: string;
  posterUrl: string | null;
  year: number | null;
  genres: string[];
  overview: string | null;
  status: string;
  rating: number | null;
  isFavorite: boolean;
  totalEpisodes: number | null;
  watchedEpisodes: number | null;
  totalChapters: number | null;
  readChapters: number | null;
  hoursPlayed: number | null;
  tags: string[];
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface CrossMediumBridge {
  sourceTitle: string;
  sourceType: string;
  targets: { title: string; mediaType: string; reason: string }[];
}

export const CROSS_MEDIUM_BRIDGES: CrossMediumBridge[] = [
  {
    sourceTitle: "Cyberpunk: Edgerunners",
    sourceType: "anime",
    targets: [
      { title: "Cyberpunk 2077", mediaType: "game", reason: "Same Night City universe" },
      { title: "Blame!", mediaType: "manga", reason: "Megastructure cyberpunk atmosphere" },
      { title: "Neuromancer", mediaType: "novel", reason: "Foundational cyberpunk fiction" },
    ],
  },
  {
    sourceTitle: "The Last of Us",
    sourceType: "tv",
    targets: [
      { title: "The Last of Us Part I", mediaType: "game", reason: "Original narrative source" },
      { title: "The Last of Us Part II", mediaType: "game", reason: "Direct continuation" },
      { title: "The Road", mediaType: "novel", reason: "Shared bleak journey tone" },
    ],
  },
  {
    sourceTitle: "Game of Thrones",
    sourceType: "tv",
    targets: [
      { title: "A Game of Thrones", mediaType: "novel", reason: "Original book series" },
      { title: "Elden Ring", mediaType: "game", reason: "George R.R. Martin worldbuilding" },
      { title: "Berserk", mediaType: "manga", reason: "Dark political fantasy" },
    ],
  },
  {
    sourceTitle: "Interstellar",
    sourceType: "movie",
    targets: [
      { title: "The Martian", mediaType: "novel", reason: "Grounded hard sci-fi survival" },
      { title: "Outer Wilds", mediaType: "game", reason: "Wonder-filled cosmic mystery" },
      { title: "Planetes", mediaType: "anime", reason: "Humanistic orbital sci-fi" },
    ],
  },
  {
    sourceTitle: "Death Note",
    sourceType: "anime",
    targets: [
      { title: "Monster", mediaType: "anime", reason: "Cat-and-mouse psychological duel" },
      { title: "Psycho-Pass", mediaType: "anime", reason: "Justice & moral dilemmas" },
      { title: "Liar Game", mediaType: "manga", reason: "High-stakes mind games" },
    ],
  },
  {
    sourceTitle: "The Witcher",
    sourceType: "tv",
    targets: [
      { title: "The Last Wish", mediaType: "novel", reason: "Original Witcher stories" },
      { title: "The Witcher 3: Wild Hunt", mediaType: "game", reason: "Iconic RPG continuation" },
    ],
  },
];

export interface ParsedMoodQuery {
  maxMinutes: number | null;
  moodKeywords: string[];
  rawTokens: string[];
  phrase: string;
  mediaTypeHint: string | null;
}

const QUERY_STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "for", "with", "want", "something", "have", "tonight",
  "today", "now", "me", "my", "to", "of", "in", "on", "is", "are", "i", "that", "like",
  "movie", "movies", "film", "anime", "manga", "game", "games", "book", "books", "novel",
  "show", "shows", "tv", "series", "watch", "read", "play", "hour", "hours", "hr", "hrs",
  "minute", "minutes", "min", "mins", "one", "two", "three", "under", "short", "good",
]);

const MOOD_SYNONYMS: Record<string, string[]> = {
  atmospheric: ["atmosphere", "atmospheric", "moody", "ambient", "noir", "cyberpunk", "sci-fi", "science fiction", "mystery"],
  psychological: ["psychological", "mind", "thriller", "suspense", "dark"],
  futuristic: ["science fiction", "sci-fi", "cyberpunk", "space", "future", "dystopian"],
  cozy: ["slice of life", "comedy", "romance", "heartwarming", "relaxing", "cozy"],
  epic: ["fantasy", "adventure", "war", "saga", "rpg", "action"],
  scary: ["horror", "supernatural", "thriller", "dark", "slasher", "haunting"],
  horror: ["horror", "slasher", "supernatural", "haunting", "terror", "zombie", "infected", "thriller", "demon", "evil"],
  survival: ["survival", "zombie", "infected", "apocalypse", "post-apocalyptic", "outbreak", "roguelike", "thriller", "horror"],
  "survival horror": ["survival", "horror", "zombie", "infected", "slasher", "haunting", "supernatural", "demon", "evil", "apocalypse"],
  emotional: ["drama", "romance", "melancholy", "tragedy"],
};

export function parseMoodTimeQuery(query: string): ParsedMoodQuery {
  const lower = query.toLowerCase().trim();
  let maxMinutes: number | null = null;
  const hourMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/);
  const minMatch = lower.match(/(\d+)\s*(?:minutes?|mins?|m)\b/);
  if (lower.includes("two hours")) maxMinutes = 120;
  else if (lower.includes("one hour")) maxMinutes = 60;
  else if (lower.includes("three hours")) maxMinutes = 180;
  else if (hourMatch) maxMinutes = Math.round(Number(hourMatch[1]) * 60);
  else if (minMatch) maxMinutes = Number(minMatch[1]);

  const rawTokens = lower
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !QUERY_STOP_WORDS.has(w) && !/^\d+$/.test(w));

  const moods = new Set<string>(rawTokens);
  for (const [mood, syns] of Object.entries(MOOD_SYNONYMS)) {
    if (lower.includes(mood)) {
      syns.forEach((s) => moods.add(s));
    }
  }

  let mediaTypeHint: string | null = null;
  if (/\bmovie|film\b/.test(lower)) mediaTypeHint = "movie";
  else if (/\banime\b/.test(lower)) mediaTypeHint = "anime";
  else if (/\bmanga\b/.test(lower)) mediaTypeHint = "manga";
  else if (/\bgame|play\b/.test(lower)) mediaTypeHint = "game";
  else if (/\bbook|novel|read\b/.test(lower)) mediaTypeHint = "novel";
  else if (/\bshow|tv|series\b/.test(lower)) mediaTypeHint = "tv";

  return {
    maxMinutes,
    moodKeywords: [...moods],
    rawTokens,
    phrase: rawTokens.join(" "),
    mediaTypeHint,
  };
}

/**
 * Rough completion time estimate in hours (used only for discovery/backlog filtering).
 */
export function estimateItemHours(item: Pick<DiscoveryItem, "mediaType" | "totalEpisodes" | "watchedEpisodes" | "totalChapters" | "readChapters" | "hoursPlayed">): number {
  switch (item.mediaType) {
    case "movie":
      return 2;
    case "anime": {
      const remaining = Math.max(1, (item.totalEpisodes ?? 12) - (item.watchedEpisodes ?? 0));
      return Math.round(((remaining * 24) / 60) * 10) / 10;
    }
    case "tv": {
      const remaining = Math.max(1, (item.totalEpisodes ?? 16) - (item.watchedEpisodes ?? 0));
      return Math.round(((remaining * 45) / 60) * 10) / 10;
    }
    case "manga": {
      const remaining = Math.max(1, (item.totalChapters ?? 30) - (item.readChapters ?? 0));
      return Math.round(((remaining * 7) / 60) * 10) / 10;
    }
    case "novel": {
      const remaining = Math.max(1, (item.totalChapters ?? 20) - (item.readChapters ?? 0));
      return Math.round(((remaining * 25) / 60) * 10) / 10;
    }
    case "game":
      return Math.max(2, Math.round((20 - Math.min(18, item.hoursPlayed ?? 0)) * 10) / 10);
    default:
      return 2;
  }
}

export interface DiscoveryResultItem {
  id?: string;
  title: string;
  mediaType: string;
  posterUrl?: string | null;
  year?: number | null;
  rating?: number | null;
  estimatedHours: number;
  reason: string;
  score: number;
  inLibrary: boolean;
}

export function runDiscoveryMode(
  items: DiscoveryItem[],
  mode: DiscoveryMode,
  options: { query?: string; maxMinutes?: number | null; mood?: string; limit?: number; seed?: number } = {}
): DiscoveryResultItem[] {
  const limit = options.limit ?? 12;
  const parsed = parseMoodTimeQuery(`${options.query ?? ""} ${options.mood ?? ""}`.trim());
  const maxHours = (options.maxMinutes ?? parsed.maxMinutes) ? ((options.maxMinutes ?? parsed.maxMinutes)! / 60) : null;
  const moodWords = parsed.moodKeywords;

  const genreWeights = new Map<string, number>();
  const genreFreq = new Map<string, number>();
  for (const item of items) {
    const w = itemWeight(item);
    for (const g of item.genres) {
      const k = genreKey(g);
      if (!k) continue;
      genreWeights.set(k, (genreWeights.get(k) ?? 0) + w);
      genreFreq.set(k, (genreFreq.get(k) ?? 0) + 1);
    }
  }

  const ownedKeys = new Set(items.map((i) => `${i.mediaType}|${normalizeTitle(i.title)}`));

  if (mode === "cross_medium") {
    const out: DiscoveryResultItem[] = [];
    const loved = items.filter((i) => i.isFavorite || (i.rating ?? 0) >= 8 || i.status === "completed");
    const lovedTitles = new Map(loved.map((i) => [normalizeTitle(i.title), i]));
    for (const bridge of CROSS_MEDIUM_BRIDGES) {
      const matched = lovedTitles.get(normalizeTitle(bridge.sourceTitle));
      if (!matched) continue;
      for (const target of bridge.targets) {
        if (ownedKeys.has(`${target.mediaType}|${normalizeTitle(target.title)}`)) continue;
        out.push({
          title: target.title,
          mediaType: target.mediaType,
          estimatedHours: estimateItemHours({ mediaType: target.mediaType, totalEpisodes: null, watchedEpisodes: 0, totalChapters: null, readChapters: 0, hoursPlayed: 0 }),
          reason: `Because you liked ${matched.title}: ${target.reason}`,
          score: (matched.isFavorite ? 10 : 8) + (matched.rating ?? 0) / 5,
          inLibrary: false,
        });
      }
    }
    if (out.length === 0) {
      // Fallback: surface high-rated cross-type genre matches inside the user's backlog
      return items
        .filter((i) => i.status === "plan_to_consume")
        .map((i) => {
          const score = i.genres.reduce((s, g) => s + (genreWeights.get(genreKey(g) ?? "") ?? 0), 0);
          return {
            id: i.id,
            title: i.title,
            mediaType: i.mediaType,
            posterUrl: i.posterUrl,
            year: i.year,
            rating: i.rating,
            estimatedHours: estimateItemHours(i),
            reason: `Matches your favourite genres across ${i.mediaType}`,
            score,
            inLibrary: true,
          };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
    }
    return out.slice(0, limit);
  }

  let pool = items.slice();
  if (parsed.mediaTypeHint) {
    pool = pool.filter((i) => i.mediaType === parsed.mediaTypeHint);
  }
  if (maxHours !== null) {
    pool = pool.filter((i) => estimateItemHours(i) <= maxHours + 0.5);
  }

  const matchesMood = (item: DiscoveryItem): number => {
    if (moodWords.length === 0) return 0;
    const hay = `${item.title} ${item.overview ?? ""} ${item.genres.join(" ")} ${item.tags.join(" ")}`.toLowerCase();
    return moodWords.filter((w) => hay.includes(w)).length;
  };

  if (moodWords.length > 0) {
    const moodHits = pool.filter((i) => matchesMood(i) > 0);
    if (moodHits.length > 0) pool = moodHits;
  }

  const nowMs = Date.now();
  const scored: DiscoveryResultItem[] = [];

  for (const item of pool) {
    const estHours = estimateItemHours(item);
    const tasteScore = item.genres.reduce((s, g) => s + (genreWeights.get(genreKey(g) ?? "") ?? 0), 0);
    const moodScore = matchesMood(item) * 2.5;
    const updatedMs = new Date(item.updatedAt).getTime();
    const ageDays = Number.isFinite(updatedMs) ? Math.max(0, (nowMs - updatedMs) / 86400000) : 0;

    let include = true;
    let score = tasteScore + moodScore;
    let reason = moodScore > 0 ? "Matches your mood & time query" : "Fits your taste profile";

    switch (mode) {
      case "similar_to_favourites":
        include = item.status !== "dropped";
        score = tasteScore + (item.isFavorite ? 3 : 0) + moodScore;
        reason = item.genres[0] ? `Shares ${item.genres.slice(0, 2).join(", ")}` : "Aligned with your top picks";
        break;
      case "hidden_gems": {
        const rarity = item.genres.reduce((s, g) => s + 1 / Math.max(1, genreFreq.get(genreKey(g) ?? "") ?? 1), 0);
        include = item.status !== "dropped" && (item.rating === null || item.rating >= 7);
        score = rarity * 4 + (item.rating ?? 7) / 2 + moodScore;
        reason = "Distinct gem outside your usual repeats";
        break;
      }
      case "short_and_worth_it":
        include = item.status !== "completed" && item.status !== "dropped" && estHours <= 6;
        score = (6 - estHours) + tasteScore * 0.4 + moodScore;
        reason = `Quick finish (~${estHours}h)`;
        break;
      case "weekend_marathon":
        include = item.status !== "completed" && item.status !== "dropped" && estHours >= 5;
        score = Math.min(20, estHours) * 0.3 + tasteScore + moodScore;
        reason = `Deep marathon (~${estHours}h)`;
        break;
      case "critically_acclaimed":
        include = (item.rating ?? 0) >= 8;
        score = (item.rating ?? 0) * 2 + (item.isFavorite ? 2 : 0) + moodScore;
        reason = `Rated ${item.rating}/10`;
        break;
      case "finish_backlog":
        include = item.status === "plan_to_consume" || item.status === "on_hold" || item.status === "in_progress";
        score = tasteScore + (item.status === "in_progress" ? 4 : item.status === "on_hold" ? 2 : 0) + moodScore;
        reason = item.status === "in_progress" ? "Already in progress" : item.status === "on_hold" ? "Paused — pick back up" : "Waiting in backlog";
        break;
      case "outside_comfort_zone": {
        const maxFreq = Math.max(1, ...genreFreq.values());
        const inverse = item.genres.reduce((s, g) => s + (maxFreq - (genreFreq.get(genreKey(g) ?? "") ?? 0)), 0);
        include = item.status === "plan_to_consume" || item.status === "on_hold";
        score = inverse + moodScore;
        reason = item.genres[0] ? `Explores ${item.genres[0]}` : "Fresh pick";
        break;
      }
      case "recently_released":
        include = typeof item.year === "number" && item.year > 1900;
        score = (item.year ?? 0) + moodScore;
        reason = `Released ${item.year}`;
        break;
      case "forgotten_favourites":
        include = (item.isFavorite || (item.rating ?? 0) >= 8.5) && ageDays >= 30;
        score = ageDays / 10 + (item.rating ?? 0) + moodScore;
        reason = `Unvisited for ${Math.round(ageDays)} days`;
        break;
      case "random_pick": {
        include = item.status !== "dropped";
        const seed = options.seed ?? Math.floor(Date.now() / 60000);
        let hash = seed;
        for (const ch of item.id) hash = (hash * 31 + ch.charCodeAt(0)) % 9973;
        score = hash + moodScore * 100;
        reason = "Spontaneous roll";
        break;
      }
    }

    if (include) {
      scored.push({
        id: item.id,
        title: item.title,
        mediaType: item.mediaType,
        posterUrl: item.posterUrl,
        year: item.year,
        rating: item.rating,
        estimatedHours: estHours,
        reason,
        score: Math.round(score * 10) / 10,
        inLibrary: true,
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, mode === "random_pick" ? 1 : limit);
}
