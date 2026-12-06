/**
 * Pure helpers for "Recommended for you": a taste profile built from the
 * user's own ratings, favourites and statuses, mappings from genre names to
 * what each free catalogue can be browsed by, and ranking of the candidates
 * those catalogues return. No network or database access here.
 */

import { normalizeTitle } from "@/lib/domain/cover-fallback";

export type RecommendableType = "movie" | "tv" | "anime" | "manga" | "game" | "novel";
export const RECOMMENDABLE_TYPES: RecommendableType[] = ["movie", "tv", "anime", "manga", "game", "novel"];

export interface TasteItem {
  mediaType: string;
  genres: string[];
  rating: number | null;
  isFavorite: boolean;
  status: string;
}

export interface GenreWeight {
  /** Lower-case key used for matching. */
  key: string;
  /** Display label, e.g. "Science Fiction". */
  label: string;
  weight: number;
}

/** Labels that say nothing about taste (placeholders the catalogues use). */
const GENERIC = new Set([
  "anime",
  "manga",
  "video game",
  "games",
  "movie",
  "movies",
  "film",
  "tv",
  "television",
  "book",
  "books",
  "ebook",
  "ebooks",
  "novel",
  "fiction",
  "general",
  "fiction, general",
  "accessible book",
  "protected daisy",
  "in library",
]);

const ALIASES: Record<string, string> = {
  "science-fiction": "science fiction",
  "sci-fi": "science fiction",
  scifi: "science fiction",
  "sci-fi & fantasy": "science fiction",
  "sf": "science fiction",
  "action & adventure": "action",
  "action and adventure": "action",
  "mystery & thriller": "thriller",
  "mysteries & thrillers": "thriller",
  "suspense": "thriller",
  "kids & family": "family",
  "children": "family",
  "children's": "family",
  rpg: "rpg",
  "role-playing": "rpg",
  "role playing": "rpg",
};

/** Lower-case canonical key for a genre label, or null for a generic one. */
export function genreKey(label: string): string | null {
  const key = label.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key || key.length > 60 || GENERIC.has(key)) return null;
  return ALIASES[key] ?? key;
}

function displayLabel(key: string): string {
  if (key === "rpg") return "RPG";
  return key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/**
 * How much one title says about what the user likes. Favourites and high
 * ratings count most; dropped titles and low ratings count against.
 */
export function itemWeight(item: Pick<TasteItem, "rating" | "isFavorite" | "status">): number {
  let w = 0;
  if (item.status === "completed") w += 1;
  else if (item.status === "in_progress") w += 0.75;
  else if (item.status === "dropped") w -= 1.5;
  else if (item.status === "plan_to_consume") w += 0.25;
  if (item.isFavorite) w += 1.5;
  if (item.rating !== null && item.rating > 0) w += (item.rating - 6) / 2;
  return w;
}

/** Top genres per media type, heaviest first. */
export function tasteProfile(items: TasteItem[], perType = 4): Map<RecommendableType, GenreWeight[]> {
  const sums = new Map<RecommendableType, Map<string, number>>();
  for (const item of items) {
    const type = item.mediaType as RecommendableType;
    if (!RECOMMENDABLE_TYPES.includes(type)) continue;
    const w = itemWeight(item);
    if (w === 0) continue;
    const seen = new Set<string>();
    for (const g of item.genres) {
      const key = genreKey(g);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const byGenre = sums.get(type) ?? new Map<string, number>();
      byGenre.set(key, (byGenre.get(key) ?? 0) + w);
      sums.set(type, byGenre);
    }
  }
  const out = new Map<RecommendableType, GenreWeight[]>();
  for (const [type, byGenre] of sums) {
    const top = [...byGenre.entries()]
      .filter(([, w]) => w > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, perType)
      .map(([key, weight]) => ({ key, label: displayLabel(key), weight }));
    if (top.length > 0) out.set(type, top);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Genre -> catalogue mappings
// ---------------------------------------------------------------------------

/** iTunes movie chart genre ids. */
const ITUNES_MOVIE_GENRES: [RegExp, number][] = [
  [/science fiction|fantasy/, 4413],
  [/action|adventure|martial|war/, 4401],
  [/comedy|humou?r/, 4404],
  [/documentar/, 4405],
  [/thriller|myster|crime|suspense|noir/, 4416],
  [/horror/, 4408],
  [/romance|romantic/, 4412],
  [/family|kids|animation|animated/, 4410],
  [/music/, 4411],
  [/western/, 4418],
  [/sport/, 4417],
  [/independent|indie/, 4409],
  [/classic/, 4403],
  [/anime/, 4402],
  [/drama|history|biograph/, 4406],
];

export function itunesMovieGenre(key: string): number | null {
  return ITUNES_MOVIE_GENRES.find(([re]) => re.test(key))?.[1] ?? null;
}

/** Open Library subject slugs. */
const OPEN_LIBRARY_SUBJECTS: [RegExp, string][] = [
  [/science fiction/, "science_fiction"],
  [/fantasy|magic/, "fantasy"],
  [/myster|detective/, "mystery_and_detective_stories"],
  [/thriller|suspense/, "thrillers"],
  [/romance|love/, "romance"],
  [/horror|ghost/, "horror"],
  [/historical fiction/, "historical_fiction"],
  [/biograph|memoir/, "biography"],
  [/history/, "history"],
  [/young adult|teen/, "young_adult_fiction"],
  [/family|juvenile|children/, "juvenile_fiction"],
  [/humou?r|comed/, "humor"],
  [/poetry/, "poetry"],
  [/philosoph/, "philosophy"],
  [/psycholog/, "psychology"],
  [/self-help|self help/, "self-help"],
  [/business|econom/, "business"],
  [/comic|graphic novel/, "comics_&_graphic_novels"],
  [/classic|literature/, "classic_literature"],
  [/adventure/, "adventure_and_adventurers"],
];

export function openLibrarySubject(key: string): string | null {
  return OPEN_LIBRARY_SUBJECTS.find(([re]) => re.test(key))?.[1] ?? null;
}

/** Steam store genres that can be browsed. */
const STEAM_GENRES: [RegExp, string][] = [
  [/rpg/, "RPG"],
  [/strateg/, "Strategy"],
  [/simulat/, "Simulation"],
  [/racing/, "Racing"],
  [/sport/, "Sports"],
  [/massively|mmo/, "Massively Multiplayer"],
  [/casual|puzzle/, "Casual"],
  [/indie/, "Indie"],
  [/adventure/, "Adventure"],
  [/action|shooter|fight/, "Action"],
];

export function steamGenre(key: string): string | null {
  return STEAM_GENRES.find(([re]) => re.test(key))?.[1] ?? null;
}

/** TVMaze genre names as their index lists them. */
const TVMAZE_GENRES: [RegExp, string][] = [
  [/science fiction/, "Science-Fiction"],
  [/fantasy/, "Fantasy"],
  [/supernatural/, "Supernatural"],
  [/comedy|humou?r/, "Comedy"],
  [/crime/, "Crime"],
  [/thriller|suspense/, "Thriller"],
  [/myster/, "Mystery"],
  [/horror/, "Horror"],
  [/romance/, "Romance"],
  [/action/, "Action"],
  [/adventure/, "Adventure"],
  [/family|children|kids/, "Family"],
  [/anime/, "Anime"],
  [/history/, "History"],
  [/war/, "War"],
  [/legal/, "Legal"],
  [/medical/, "Medical"],
  [/music/, "Music"],
  [/sport/, "Sports"],
  [/western/, "Western"],
  [/espionage|spy/, "Espionage"],
  [/drama/, "Drama"],
];

export function tvmazeGenre(key: string): string | null {
  return TVMAZE_GENRES.find(([re]) => re.test(key))?.[1] ?? null;
}

/** Kitsu category slug for a genre key ("slice of life" -> "slice-of-life"). */
export function kitsuCategorySlug(key: string): string | null {
  const slug = key
    .replace(/science fiction/, "science-fiction")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug && slug.length <= 40 ? slug : null;
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

export interface Candidate {
  externalId: string;
  externalSource: string;
  mediaType: string;
  title: string;
  posterUrl: string | null;
  year: number | null;
  genres: string[];
  overview: string;
  externalRating: number | null;
  /** 0–1, higher = more popular in the source's own ranking. */
  popularity?: number;
}

export interface OwnedTitle {
  mediaType: string;
  title: string;
  externalId: string | null;
}

export interface Recommendation extends Candidate {
  /** Taste genres that led here, e.g. ["Fantasy", "Adventure"]. */
  because: string[];
}

/**
 * Drops titles the user already has (same catalogue id, or same title and
 * type), merges duplicates from different genre pools, and orders by how well
 * each matches the taste profile, then by popularity and rating.
 *
 * @param pools candidates grouped by the profile genre key that found them
 */
export function rankCandidates(
  pools: { genre: GenreWeight; candidates: Candidate[] }[],
  owned: OwnedTitle[],
  limit = 12
): Recommendation[] {
  const ownedIds = new Set(owned.filter((o) => o.externalId).map((o) => `${o.mediaType}|${o.externalId}`));
  const ownedTitles = new Set(owned.map((o) => `${o.mediaType}|${normalizeTitle(o.title)}`));
  const merged = new Map<string, { rec: Recommendation; score: number }>();

  for (const { genre, candidates } of pools) {
    candidates.forEach((c, index) => {
      if (!c.title || !c.posterUrl) return;
      const titleKey = `${c.mediaType}|${normalizeTitle(c.title)}`;
      if (ownedIds.has(`${c.mediaType}|${c.externalId}`) || ownedTitles.has(titleKey)) return;
      const popularity = c.popularity ?? 1 - index / Math.max(candidates.length, 1);
      const existing = merged.get(titleKey);
      if (existing) {
        if (!existing.rec.because.includes(genre.label)) existing.rec.because.push(genre.label);
        existing.score += genre.weight;
        return;
      }
      const rating = c.externalRating ?? 0;
      merged.set(titleKey, {
        rec: { ...c, because: [genre.label] },
        score: genre.weight + popularity * 0.5 + rating / 20,
      });
    });
  }

  // One entry per franchise: skip "X Season 2" / "X: Part II" when "X" is already
  // in the list or in the library.
  const kept: Recommendation[] = [];
  const bases = new Map<string, string[]>();
  for (const o of owned) {
    const list = bases.get(o.mediaType) ?? [];
    list.push(normalizeTitle(o.title));
    bases.set(o.mediaType, list);
  }
  const sorted = [...merged.values()].sort((a, b) => b.score - a.score || a.rec.title.localeCompare(b.rec.title));
  for (const { rec } of sorted) {
    if (kept.length >= limit) break;
    const title = normalizeTitle(rec.title);
    const list = bases.get(rec.mediaType) ?? [];
    if (list.some((base) => base.length >= 3 && title.startsWith(`${base} `))) continue;
    kept.push(rec);
    list.push(title);
    bases.set(rec.mediaType, list);
  }
  return kept;
}
