import {
  genreKey,
  itemWeight,
  itunesMovieGenre,
  kitsuCategorySlug,
  openLibrarySubject,
  rankCandidates,
  steamGenre,
  tasteProfile,
  tvmazeGenre,
  type Candidate,
  type GenreWeight,
  type OwnedTitle,
  type Recommendation,
  type RecommendableType,
  type TasteItem,
} from "@/lib/domain/recommendations";

export interface LibraryTasteItem extends TasteItem {
  externalId: string | null;
  externalSource: string | null;
}

export interface DiscoverFetchers {
  kitsuCategories: (type: "anime" | "manga", id: string) => Promise<{ slug: string; title: string }[]>;
  discoverKitsu: (type: "anime" | "manga", slug: string) => Promise<Candidate[]>;
  discoverBooks: (subject: string) => Promise<Candidate[]>;
  discoverMovies: (genreId: number) => Promise<Candidate[]>;
  tvShowPool: () => Promise<(Candidate & { tvGenres: string[] })[]>;
  discoverGames: (genre: string) => Promise<Candidate[]>;
}

/** Genres to browse per type (more genres = more provider calls). */
const GENRES_PER_TYPE: Record<RecommendableType, number> = {
  movie: 3,
  tv: 3,
  anime: 3,
  manga: 3,
  novel: 3,
  game: 2,
};
const KITSU_SEEDS = 4;

function isKitsuSeed(item: LibraryTasteItem, type: "anime" | "manga") {
  return item.mediaType === type && item.externalSource === "kitsu" && !!item.externalId && itemWeight(item) > 0;
}

/** Media types the user has enough signal for, strongest first. */
export function recommendableTypes(items: LibraryTasteItem[]): RecommendableType[] {
  const profile = tasteProfile(items);
  const totals = new Map<RecommendableType, number>();
  for (const [type, genres] of profile) totals.set(type, genres.reduce((s, g) => s + g.weight, 0));
  for (const type of ["anime", "manga"] as const) {
    const seedWeight = items.filter((i) => isKitsuSeed(i, type)).reduce((s, i) => s + itemWeight(i), 0);
    if (seedWeight > 0) totals.set(type, Math.max(totals.get(type) ?? 0, seedWeight));
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

/**
 * Anime and manga from Kitsu carry no genres in the library, so their taste
 * comes from the Kitsu categories of the user's best-liked titles.
 */
async function kitsuProfile(
  type: "anime" | "manga",
  items: LibraryTasteItem[],
  fetchers: DiscoverFetchers,
  fromGenres: GenreWeight[]
): Promise<GenreWeight[]> {
  const sums = new Map<string, { label: string; weight: number }>();
  for (const g of fromGenres) {
    const slug = kitsuCategorySlug(g.key);
    if (slug) sums.set(slug, { label: g.label, weight: g.weight });
  }
  const seeds = items
    .filter((i) => isKitsuSeed(i, type))
    .sort((a, b) => itemWeight(b) - itemWeight(a))
    .slice(0, KITSU_SEEDS);
  const categories = await Promise.all(seeds.map((s) => fetchers.kitsuCategories(type, s.externalId as string)));
  seeds.forEach((seed, i) => {
    const w = itemWeight(seed);
    for (const c of categories[i]) {
      if (!genreKey(c.title)) continue;
      const prev = sums.get(c.slug);
      sums.set(c.slug, { label: c.title, weight: (prev?.weight ?? 0) + w });
    }
  });
  return [...sums.entries()]
    .sort((a, b) => b[1].weight - a[1].weight || a[0].localeCompare(b[0]))
    .map(([slug, v]) => ({ key: slug, label: v.label, weight: v.weight }));
}

/** Picks up to `n` genres whose mapped browse key is distinct. */
function distinctBy<T>(genres: GenreWeight[], map: (key: string) => T | null, n: number): { genre: GenreWeight; target: T }[] {
  const out: { genre: GenreWeight; target: T }[] = [];
  const seen = new Set<T>();
  for (const genre of genres) {
    const target = map(genre.key);
    if (target === null || seen.has(target)) continue;
    seen.add(target);
    out.push({ genre, target });
    if (out.length >= n) break;
  }
  return out;
}

export interface RecommendationResult {
  mediaType: RecommendableType;
  because: string[];
  items: Recommendation[];
}

/** Recommendations of one media type for the user's library. */
export async function buildRecommendations(
  type: RecommendableType,
  items: LibraryTasteItem[],
  owned: OwnedTitle[],
  fetchers: DiscoverFetchers,
  limit = 12
): Promise<RecommendationResult> {
  const profile = tasteProfile(items.filter((i) => i.mediaType === type), 8).get(type) ?? [];
  const n = GENRES_PER_TYPE[type];
  let pools: { genre: GenreWeight; candidates: Candidate[] }[] = [];

  switch (type) {
    case "anime":
    case "manga": {
      const genres = (await kitsuProfile(type, items, fetchers, profile)).slice(0, n);
      pools = await Promise.all(genres.map(async (genre) => ({ genre, candidates: await fetchers.discoverKitsu(type, genre.key) })));
      break;
    }
    case "novel": {
      const picks = distinctBy(profile, openLibrarySubject, n);
      pools = await Promise.all(picks.map(async ({ genre, target }) => ({ genre, candidates: await fetchers.discoverBooks(target) })));
      break;
    }
    case "movie": {
      const picks = distinctBy(profile, itunesMovieGenre, n);
      pools = await Promise.all(picks.map(async ({ genre, target }) => ({ genre, candidates: await fetchers.discoverMovies(target) })));
      break;
    }
    case "tv": {
      const picks = distinctBy(profile, tvmazeGenre, n);
      if (picks.length > 0) {
        const pool = await fetchers.tvShowPool();
        pools = picks.map(({ genre, target }) => ({
          genre,
          candidates: pool
            .filter((s) => s.tvGenres.includes(target))
            .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || (b.externalRating ?? 0) - (a.externalRating ?? 0))
            .slice(0, 30)
            .map(({ tvGenres: _drop, ...c }) => {
              void _drop;
              return c;
            }),
        }));
      }
      break;
    }
    case "game": {
      const picks = distinctBy(profile, steamGenre, n);
      pools = await Promise.all(picks.map(async ({ genre, target }) => ({ genre, candidates: await fetchers.discoverGames(target) })));
      break;
    }
  }

  return {
    mediaType: type,
    because: pools.map((p) => p.genre.label),
    items: rankCandidates(pools, owned.filter((o) => o.mediaType === type), limit),
  };
}
