/**
 * Pure Domain: MLocker v5.1 Natural-Language Library Search Parser
 *
 * Parses natural-language queries (e.g. "unwatched sci-fi movies under 2h rated 8+")
 * into inspectable filter chips users can toggle off or clear. Exact Kotlin parity
 * in `NlSearchParser.kt` verified against `shared/fixtures/nl-search-v51.json`.
 */

export interface NlFilterChip {
  id: string;
  label: string;
  kind: "type" | "status" | "genre" | "rating" | "hours" | "favorite" | "rewatched";
}

export interface ParsedNlQuery {
  mediaType: string | null;
  status: string | null;
  genres: string[];
  minRating: number | null;
  maxHours: number | null;
  minHours: number | null;
  favoriteOnly: boolean;
  rewatchedOnly: boolean;
  residualText: string;
  chips: NlFilterChip[];
  isStructured: boolean;
}

export interface NlSearchableItem {
  id: string;
  title: string;
  mediaType: string;
  status: string;
  rating: number | null;
  isFavorite: boolean;
  genres: string[];
  tags: string[];
  hoursPlayed: number;
  repeatCount: number;
  totalEpisodes?: number | null;
  totalChapters?: number | null;
}

const KNOWN_GENRES = [
  "sci-fi",
  "science fiction",
  "fantasy",
  "horror",
  "thriller",
  "mystery",
  "romance",
  "comedy",
  "drama",
  "action",
  "adventure",
  "slice of life",
  "cyberpunk",
  "psychological",
  "historical",
  "rpg",
];

const GENRE_MATCH_ALIASES: Record<string, string[]> = {
  "sci-fi": ["sci-fi", "science fiction", "scifi"],
  "science fiction": ["sci-fi", "science fiction", "scifi"],
};

function stripToken(text: string, regex: RegExp): string {
  return text.replace(regex, " ").replace(/\s+/g, " ").trim();
}

export function parseNlQuery(rawQuery: string): ParsedNlQuery {
  let working = ` ${rawQuery.toLowerCase().trim()} `;
  const chips: NlFilterChip[] = [];

  let mediaType: string | null = null;
  if (/\b(movies?|films?)\b/.test(working)) {
    mediaType = "movie";
    working = stripToken(working, /\b(movies?|films?)\b/g);
    chips.push({ id: "type:movie", label: "Movies", kind: "type" });
  } else if (/\banime\b/.test(working)) {
    mediaType = "anime";
    working = stripToken(working, /\banime\b/g);
    chips.push({ id: "type:anime", label: "Anime", kind: "type" });
  } else if (/\bmanga\b/.test(working)) {
    mediaType = "manga";
    working = stripToken(working, /\bmanga\b/g);
    chips.push({ id: "type:manga", label: "Manga", kind: "type" });
  } else if (/\b(games?|gaming)\b/.test(working)) {
    mediaType = "game";
    working = stripToken(working, /\b(games?|gaming)\b/g);
    chips.push({ id: "type:game", label: "Games", kind: "type" });
  } else if (/\b(books?|novels?)\b/.test(working)) {
    mediaType = "novel";
    working = stripToken(working, /\b(books?|novels?)\b/g);
    chips.push({ id: "type:novel", label: "Books", kind: "type" });
  } else if (/\b(tv|shows?|series)\b/.test(working)) {
    mediaType = "tv";
    working = stripToken(working, /\b(tv|shows?|series)\b/g);
    chips.push({ id: "type:tv", label: "TV Shows", kind: "type" });
  }

  let status: string | null = null;
  if (/\b(unwatched|unread|unplayed|backlog|planned|plan to consume)\b/.test(working)) {
    status = "plan_to_consume";
    working = stripToken(working, /\b(unwatched|unread|unplayed|backlog|planned|plan to consume)\b/g);
    chips.push({ id: "status:plan_to_consume", label: "Planned", kind: "status" });
  } else if (/\b(dropped|abandoned)\b/.test(working)) {
    status = "dropped";
    working = stripToken(working, /\b(dropped|abandoned)\b/g);
    chips.push({ id: "status:dropped", label: "Dropped", kind: "status" });
  } else if (/\b(completed|finished)\b/.test(working)) {
    status = "completed";
    working = stripToken(working, /\b(completed|finished)\b/g);
    chips.push({ id: "status:completed", label: "Completed", kind: "status" });
  } else if (/\b(watching|reading|playing|in progress|active)\b/.test(working)) {
    status = "in_progress";
    working = stripToken(working, /\b(watching|reading|playing|in progress|active)\b/g);
    chips.push({ id: "status:in_progress", label: "In Progress", kind: "status" });
  } else if (/\b(on hold|paused)\b/.test(working)) {
    status = "on_hold";
    working = stripToken(working, /\b(on hold|paused)\b/g);
    chips.push({ id: "status:on_hold", label: "On Hold", kind: "status" });
  }

  let favoriteOnly = false;
  if (/\b(favou?rites?|favs?|loved)\b/.test(working)) {
    favoriteOnly = true;
    working = stripToken(working, /\b(favou?rites?|favs?|loved)\b/g);
    chips.push({ id: "flag:favorite", label: "Favorites", kind: "favorite" });
  }

  let rewatchedOnly = false;
  if (/\b(rewatched|reread|replayed|rewatch|repeat|repeats)\b/.test(working)) {
    rewatchedOnly = true;
    working = stripToken(working, /\b(rewatched|reread|replayed|rewatch|repeat|repeats)\b/g);
    chips.push({ id: "flag:rewatched", label: "Rewatched / Repeated", kind: "rewatched" });
  }

  let minRating: number | null = null;
  const ratingMatch = working.match(/(?:rated\s*|rating\s*|[>≥]\s*)(\d+(?:\.\d+)?)\s*\+?/);
  if (ratingMatch) {
    const val = Number(ratingMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 10) {
      minRating = val;
      working = working.replace(ratingMatch[0], " ");
      chips.push({ id: `rating:min:${val}`, label: `Rated ${val}+`, kind: "rating" });
    }
  }

  let maxHours: number | null = null;
  const maxHrMatch = working.match(/(?:under|less than|<)\s*(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b/);
  if (maxHrMatch) {
    const val = Number(maxHrMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      maxHours = val;
      working = working.replace(maxHrMatch[0], " ");
      chips.push({ id: `hours:max:${val}`, label: `Under ${val}h`, kind: "hours" });
    }
  }

  let minHours: number | null = null;
  const minHrMatch = working.match(/(?:after|over|more than|>)\s*(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b/);
  if (minHrMatch) {
    const val = Number(minHrMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      minHours = val;
      working = working.replace(minHrMatch[0], " ");
      chips.push({ id: `hours:min:${val}`, label: `Over ${val}h`, kind: "hours" });
    }
  }

  const genres: string[] = [];
  for (const g of KNOWN_GENRES) {
    const escaped = g.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(`\\b${escaped}\\b`, "i");
    if (rx.test(working)) {
      if (g === "science fiction" && genres.includes("sci-fi")) continue;
      genres.push(g);
      working = stripToken(working, new RegExp(`\\b${escaped}\\b`, "gi"));
      chips.push({ id: `genre:${g}`, label: g, kind: "genre" });
    }
  }

  const residualText = stripToken(working, /\b(i|my|me|the|a|an|that|which|with|in|of|and|or|are|is|have|had)\b/g);

  return {
    mediaType,
    status,
    genres,
    minRating,
    maxHours,
    minHours,
    favoriteOnly,
    rewatchedOnly,
    residualText,
    chips,
    isStructured: chips.length > 0,
  };
}

function estimateHours(item: NlSearchableItem): number {
  if (item.mediaType === "game") return item.hoursPlayed;
  if (item.mediaType === "movie") return 2;
  if (item.mediaType === "anime") return Math.round(((item.totalEpisodes ?? 12) * 24) / 60 * 10) / 10;
  if (item.mediaType === "tv") return Math.round(((item.totalEpisodes ?? 10) * 45) / 60 * 10) / 10;
  if (item.mediaType === "manga") return Math.round(((item.totalChapters ?? 30) * 7) / 60 * 10) / 10;
  if (item.mediaType === "novel" || item.mediaType === "book") return Math.round(((item.totalChapters ?? 20) * 25) / 60 * 10) / 10;
  return 2;
}

export function matchesNlSearch(
  item: NlSearchableItem,
  parsed: ParsedNlQuery,
  disabledChipIds: ReadonlySet<string> = new Set()
): boolean {
  const canonicalType = item.mediaType === "book" ? "novel" : item.mediaType;

  if (parsed.mediaType && !disabledChipIds.has(`type:${parsed.mediaType}`)) {
    if (canonicalType !== parsed.mediaType) return false;
  }
  if (parsed.status && !disabledChipIds.has(`status:${parsed.status}`)) {
    if (item.status !== parsed.status) return false;
  }
  if (parsed.favoriteOnly && !disabledChipIds.has("flag:favorite") && !item.isFavorite) {
    return false;
  }
  if (parsed.rewatchedOnly && !disabledChipIds.has("flag:rewatched") && item.repeatCount <= 0) {
    return false;
  }
  if (parsed.minRating != null && !disabledChipIds.has(`rating:min:${parsed.minRating}`)) {
    if (item.rating == null || item.rating < parsed.minRating) return false;
  }
  const hrs = estimateHours(item);
  if (parsed.maxHours != null && !disabledChipIds.has(`hours:max:${parsed.maxHours}`)) {
    if (hrs > parsed.maxHours) return false;
  }
  if (parsed.minHours != null && !disabledChipIds.has(`hours:min:${parsed.minHours}`)) {
    if (hrs < parsed.minHours) return false;
  }
  const lowerGenres = item.genres.map((g) => g.toLowerCase());
  for (const g of parsed.genres) {
    if (disabledChipIds.has(`genre:${g}`)) continue;
    const aliases = GENRE_MATCH_ALIASES[g] ?? [g];
    if (!lowerGenres.some((ig) => aliases.some((a) => ig.includes(a)))) return false;
  }
  if (parsed.residualText) {
    const hay = `${item.title} ${item.genres.join(" ")} ${item.tags.join(" ")}`.toLowerCase();
    if (!hay.includes(parsed.residualText)) return false;
  }
  return true;
}
