/**
 * Pure Domain: Media Personality & Taste Profile + Offline Friend Compatibility.
 * Zero network, DB, or framework imports.
 */

import { genreKey, itemWeight, type RecommendableType, RECOMMENDABLE_TYPES } from "./recommendations";
import { normalizeTitle } from "./cover-fallback";

export interface TasteSourceItem {
  id: string;
  mediaType: string;
  title: string;
  genres: string[];
  rating: number | null;
  status: string;
  isFavorite: boolean;
  year?: number | null;
  endDate?: Date | string | null;
  createdAt?: Date | string | null;
  tags?: string[];
}

export interface GenreDnaEntry {
  key: string;
  label: string;
  /** Honest share of total weighted genre footprint (sums to ~100% across all genres). */
  sharePercent: number;
  /** Bar width normalized to the #1 genre so top bar fills visually. */
  barPercent: number;
  weight: number;
  count: number;
}

export interface MediumBreakdownEntry {
  mediaType: string;
  count: number;
  sharePercent: number;
  avgRating: number | null;
}

export interface TasteEvolutionPeriod {
  period: string; // e.g. "2026-Q4"
  topGenre: string;
  titlesCount: number;
}

export interface TasteArchetype {
  name: string;
  tagline: string;
  description: string;
}

export interface RatingPersonality {
  label: "Generous" | "Balanced" | "Selective" | "Polarized" | "Unrated";
  average: number | null;
  ratedCount: number;
  spread: number;
  description: string;
}

export interface TasteProfileResult {
  archetype: TasteArchetype;
  genreDna: GenreDnaEntry[];
  signatureGenre: string | null;
  favouriteMedium: string | null;
  mediumBreakdown: MediumBreakdownEntry[];
  ratingPersonality: RatingPersonality;
  compatibleGenres: string[];
  unusualFavourites: { id: string; title: string; mediaType: string; rating: number | null }[];
  tasteEvolution: TasteEvolutionPeriod[];
  totalTitles: number;
}

/** Portable zero-cloud profile card format for offline taste comparison. */
export interface PortableTasteFile {
  format: "mlocker-taste";
  version: 1;
  displayName: string;
  generatedAt: string;
  archetype: string;
  genreShares: Record<string, number>;
  topMedium: string | null;
  titles: { key: string; title: string; mediaType: string; rating: number | null; isFavorite: boolean }[];
}

export interface TasteCompatibilityResult {
  friendName: string;
  scorePercent: number;
  label: "Soulmates" | "High Compatibility" | "Shared Wavelength" | "Complementary" | "Opposites";
  sharedFavourites: { title: string; mediaType: string; yourRating: number | null; friendRating: number | null }[];
  biggestDisagreements: { title: string; mediaType: string; yourRating: number; friendRating: number; diff: number }[];
  overlappingGenres: string[];
}

function titleCase(key: string): string {
  if (key === "rpg") return "RPG";
  return key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

const ARCHETYPE_SCORERS: { keywords: string[]; archetype: TasteArchetype }[] = [
  {
    keywords: ["sports", "racing", "motorsport", "football", "basketball", "soccer", "baseball", "boxing", "tennis", "hockey", "golf", "olympics", "wrestling", "athletics"],
    archetype: {
      name: "The Competitor",
      tagline: "Fueled by rivalry, grit, and clutch moments.",
      description: "High-stakes matches, teamwork, and underdog breakthroughs sit at the heart of your library.",
    },
  },
  {
    keywords: ["action", "adventure", "rpg", "shooter", "fighting", "martial arts", "hack and slash", "platformer", "roguelike"],
    archetype: {
      name: "The Odyssey Seeker",
      tagline: "Always chasing momentum, stakes, and grand journeys.",
      description: "High-energy arcs, bold heroes, and unforgettable quests define your favourite corners of media.",
    },
  },
  {
    keywords: ["science fiction", "sci-fi", "cyberpunk", "space", "mecha", "dystopian", "time travel", "post-apocalyptic"],
    archetype: {
      name: "The Futurist",
      tagline: "Drawn to tomorrow's technology, stars, and big ideas.",
      description: "Speculative worlds, cosmic scale, and thought-provoking futures shape what pulls you back in.",
    },
  },
  {
    keywords: ["fantasy", "high fantasy", "epic fantasy", "isekai", "magic", "mythology", "sword and sorcery"],
    archetype: {
      name: "The Realm Walker",
      tagline: "Drawn to vast lore, magic systems, and mythic quests.",
      description: "You gravitate toward richly built realms, legendary journeys, and imaginative escapism.",
    },
  },
  {
    keywords: ["psychological", "thriller", "mystery", "crime", "noir", "detective", "espionage", "suspense"],
    archetype: {
      name: "The Mind Detective",
      tagline: "Obsessed with tension, twists, and moral grey areas.",
      description: "You enjoy slow-burn suspense, unreliable perspectives, and narratives that keep you guessing.",
    },
  },
  {
    keywords: ["romance", "drama", "melodrama", "coming of age", "josei", "shojo", "shoujo"],
    archetype: {
      name: "The Heartfelt Collector",
      tagline: "Driven by emotion, relationships, and human stories.",
      description: "You value character growth, memorable bonds, and stories that linger long after the credits roll.",
    },
  },
  {
    keywords: ["slice of life", "iyashikei", "cozy", "family", "music", "food", "cooking", "simulation", "farming"],
    archetype: {
      name: "The Quiet Observer",
      tagline: "Finding warmth in everyday rhythms and small moments.",
      description: "Comforting atmospheres, genuine charm, and unhurried storytelling define your favourite picks.",
    },
  },
  {
    keywords: ["history", "historical", "documentary", "biography", "memoir", "war", "politics", "true crime", "non-fiction", "nonfiction"],
    archetype: {
      name: "The Chronicler",
      tagline: "Curating real lives, eras, and turning points.",
      description: "You gravitate toward grounded stories, historical depth, and narratives rooted in reality.",
    },
  },
  {
    keywords: ["horror", "supernatural", "survival", "dark fantasy", "slasher", "zombie", "gothic"],
    archetype: {
      name: "The Night Stalker",
      tagline: "Drawn to tension, dread, and the supernatural.",
      description: "Eerie atmospheres, survival stakes, and dark thrills pull you straight back in.",
    },
  },
  {
    keywords: ["comedy", "parody", "satire", "humor", "humour", "sitcom", "rom-com"],
    archetype: {
      name: "The Laugh Track",
      tagline: "Curating wit, charm, and unforgettable comedic timing.",
      description: "You love sharp banter, lighthearted escapes, and stories that know how to keep things fun.",
    },
  },
];

const COMPLETIONIST_ARCHETYPE: TasteArchetype = {
  name: "The Completionist",
  tagline: "Committed from episode one to the final page.",
  description: "Few titles escape unfinished — your library reads like a disciplined, deeply curated archive.",
};

const COMPATIBLE_PAIRS: Record<string, string[]> = {
  "science fiction": ["Cyberpunk", "Thriller", "Mystery", "Philosophy"],
  fantasy: ["Adventure", "RPG", "Dark Fantasy", "Historical"],
  psychological: ["Thriller", "Drama", "Mystery", "Horror"],
  thriller: ["Crime", "Mystery", "Psychological", "Noir"],
  romance: ["Drama", "Slice Of Life", "Comedy"],
  action: ["Adventure", "Sci-Fi", "Thriller"],
  horror: ["Mystery", "Psychological", "Supernatural"],
  comedy: ["Slice Of Life", "Romance", "Adventure"],
};

function toQuarter(input: Date | string | null | undefined): string | null {
  if (!input) return null;
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  const q = Math.floor(d.getUTCMonth() / 3) + 1;
  return `${d.getUTCFullYear()}-Q${q}`;
}

export function buildTasteProfile(items: TasteSourceItem[]): TasteProfileResult {
  const genreWeights = new Map<string, number>();
  const genreCounts = new Map<string, number>();
  const mediumMap = new Map<string, { count: number; weightSum: number; ratingSum: number; ratingCount: number }>();
  const quarterGenres = new Map<string, { count: number; genres: Map<string, number> }>();

  let completed = 0;
  const ratings: number[] = [];

  for (const item of items) {
    if (item.status === "completed") completed++;
    if (typeof item.rating === "number" && item.rating > 0) {
      ratings.push(item.rating);
    }

    const w = Math.max(0.1, itemWeight(item));
    const med = RECOMMENDABLE_TYPES.includes(item.mediaType as RecommendableType)
      ? item.mediaType
      : item.mediaType || "movie";
    const mEntry = mediumMap.get(med) ?? { count: 0, weightSum: 0, ratingSum: 0, ratingCount: 0 };
    mEntry.count += 1;
    mEntry.weightSum += w;
    if (typeof item.rating === "number" && item.rating > 0) {
      mEntry.ratingSum += item.rating;
      mEntry.ratingCount += 1;
    }
    mediumMap.set(med, mEntry);
    const qKey = toQuarter(item.endDate ?? item.createdAt);
    const seen = new Set<string>();
    for (const raw of item.genres) {
      const k = genreKey(raw);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      genreWeights.set(k, (genreWeights.get(k) ?? 0) + w);
      genreCounts.set(k, (genreCounts.get(k) ?? 0) + 1);
      if (qKey) {
        const qe = quarterGenres.get(qKey) ?? { count: 0, genres: new Map<string, number>() };
        qe.genres.set(k, (qe.genres.get(k) ?? 0) + 1);
        quarterGenres.set(qKey, qe);
      }
    }
    if (qKey) {
      const qe = quarterGenres.get(qKey) ?? { count: 0, genres: new Map<string, number>() };
      qe.count += 1;
      quarterGenres.set(qKey, qe);
    }
  }

  const maxWeight = Math.max(1, ...genreWeights.values());
  const totalGenreWeight = Math.max(1, [...genreWeights.values()].reduce((s, w) => s + w, 0));
  const genreDna: GenreDnaEntry[] = [...genreWeights.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([key, weight]) => ({
      key,
      label: titleCase(key),
      weight: Math.round(weight * 10) / 10,
      sharePercent: Math.max(1, Math.round((weight / totalGenreWeight) * 100)),
      barPercent: Math.min(100, Math.round((weight / maxWeight) * 100)),
      count: genreCounts.get(key) ?? 0,
    }));

  const total = items.length || 1;
  const mediumBreakdown: MediumBreakdownEntry[] = [...mediumMap.entries()]
    .sort((a, b) => b[1].weightSum - a[1].weightSum || b[1].count - a[1].count)
    .map(([mediaType, v]) => ({
      mediaType,
      count: v.count,
      sharePercent: Math.round((v.count / total) * 100),
      avgRating: v.ratingCount > 0 ? Math.round((v.ratingSum / v.ratingCount) * 10) / 10 : null,
    }));

  const favouriteMedium = mediumBreakdown[0]?.mediaType ?? null;
  const signatureGenre = genreDna[0]?.label ?? null;

  // Rating personality
  let ratingPersonality: RatingPersonality;
  if (ratings.length < 3) {
    ratingPersonality = {
      label: "Unrated",
      average: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      ratedCount: ratings.length,
      spread: 0,
      description: "Rate a few more titles to reveal your scoring style.",
    };
  } else {
    const avg = ratings.reduce((a, b) => a + b, 0) / ratings.length;
    const variance = ratings.reduce((acc, r) => acc + (r - avg) ** 2, 0) / ratings.length;
    const spread = Math.round(Math.sqrt(variance) * 10) / 10;
    const roundedAvg = Math.round(avg * 10) / 10;
    if (spread >= 2.2) {
      ratingPersonality = {
        label: "Polarized",
        average: roundedAvg,
        ratedCount: ratings.length,
        spread,
        description: "You feel strongly — favourites soar near 10 while misses drop sharply.",
      };
    } else if (roundedAvg >= 8.0) {
      ratingPersonality = {
        label: "Generous",
        average: roundedAvg,
        ratedCount: ratings.length,
        spread,
        description: "You curate thoughtfully and love celebrating what works.",
      };
    } else if (roundedAvg < 6.4) {
      ratingPersonality = {
        label: "Selective",
        average: roundedAvg,
        ratedCount: ratings.length,
        spread,
        description: "High bar — earning an 8+ from you truly means something.",
      };
    } else {
      ratingPersonality = {
        label: "Balanced",
        average: roundedAvg,
        ratedCount: ratings.length,
        spread,
        description: "Measured and consistent across the entire 1–10 scale.",
      };
    }
  }

  // Weighted archetype scoring: sum the actual weights of each archetype's genres
  // (with an extra boost for the user's #1–#3 genres) instead of first-match order.
  const completedRatio = items.length ? completed / items.length : 0;
  let matchedArchetype: TasteArchetype = {
    name: "The Archivist",
    tagline: "Building an eclectic entertainment life across mediums.",
    description: "Keep adding, rating, and tracking titles to sharpen your personal profile.",
  };

  let bestScore = 0;
  for (const rule of ARCHETYPE_SCORERS) {
    let score = 0;
    for (const [key, weight] of genreWeights.entries()) {
      if (rule.keywords.some((kw) => key === kw || key.includes(kw))) {
        const rankIdx = genreDna.findIndex((g) => g.key === key);
        const rankMultiplier = rankIdx === 0 ? 1.5 : rankIdx === 1 ? 1.25 : rankIdx === 2 ? 1.15 : 1.0;
        score += weight * rankMultiplier;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      matchedArchetype = rule.archetype;
    }
  }
  if (bestScore === 0 && items.length >= 15 && completedRatio >= 0.75) {
    matchedArchetype = COMPLETIONIST_ARCHETYPE;
  }

  // Compatible genres not yet dominant
  const existingTop = new Set(genreDna.slice(0, 3).map((g) => g.label.toLowerCase()));
  const compatibleSet = new Set<string>();
  for (const g of genreDna.slice(0, 3)) {
    for (const pair of COMPATIBLE_PAIRS[g.key] ?? []) {
      if (!existingTop.has(pair.toLowerCase())) compatibleSet.add(pair);
    }
  }

  // Unusual favourites: highly rated titles whose genres are rare in the user's library
  const unusualFavourites = items
    .filter((i) => (i.isFavorite || (i.rating ?? 0) >= 8.5) && i.genres.length > 0)
    .map((i) => {
      const rarity =
        i.genres
          .map((g) => genreKey(g))
          .filter((k): k is string => Boolean(k))
          .reduce((sum, k) => sum + 1 / Math.max(1, genreCounts.get(k) ?? 1), 0) /
        Math.max(1, i.genres.length);
      return { i, rarity };
    })
    .sort((a, b) => b.rarity - a.rarity)
    .slice(0, 4)
    .map(({ i }) => ({ id: i.id, title: i.title, mediaType: i.mediaType, rating: i.rating }));

  const tasteEvolution: TasteEvolutionPeriod[] = [...quarterGenres.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-8)
    .map(([period, info]) => {
      const topG = [...info.genres.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return {
        period,
        topGenre: topG ? titleCase(topG) : "Mixed",
        titlesCount: info.count,
      };
    });

  return {
    archetype: matchedArchetype,
    genreDna,
    signatureGenre,
    favouriteMedium,
    mediumBreakdown,
    ratingPersonality,
    compatibleGenres: [...compatibleSet].slice(0, 5),
    unusualFavourites,
    tasteEvolution,
    totalTitles: items.length,
  };
}

export function exportPortableTaste(
  displayName: string,
  items: TasteSourceItem[],
  profile: TasteProfileResult
): PortableTasteFile {
  const genreShares: Record<string, number> = {};
  for (const g of profile.genreDna) {
    genreShares[g.key] = g.sharePercent;
  }
  return {
    format: "mlocker-taste",
    version: 1,
    displayName: displayName.trim().slice(0, 80) || "MLocker User",
    generatedAt: new Date().toISOString(),
    archetype: profile.archetype.name,
    genreShares,
    topMedium: profile.favouriteMedium,
    titles: items.slice(0, 1000).map((i) => ({
      key: `${i.mediaType}|${normalizeTitle(i.title)}`,
      title: i.title,
      mediaType: i.mediaType,
      rating: i.rating,
      isFavorite: i.isFavorite,
    })),
  };
}

/**
 * Computes offline taste compatibility between the current user and an imported
 * `.mltaste.json` file (cosine similarity over genre shares + shared rating agreement).
 */
export function compareTasteProfiles(
  localItems: TasteSourceItem[],
  localProfile: TasteProfileResult,
  friend: PortableTasteFile
): TasteCompatibilityResult {
  const localShares: Record<string, number> = {};
  for (const g of localProfile.genreDna) localShares[g.key] = g.sharePercent;

  const allGenres = new Set([...Object.keys(localShares), ...Object.keys(friend.genreShares)]);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const overlapping: { key: string; weight: number }[] = [];

  for (const g of allGenres) {
    const a = localShares[g] ?? 0;
    const b = friend.genreShares[g] ?? 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
    if (a > 0 && b > 0) overlapping.push({ key: g, weight: Math.min(a, b) });
  }

  const genreSim = normA > 0 && normB > 0 ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;

  const localByKey = new Map<string, TasteSourceItem>();
  for (const item of localItems) {
    localByKey.set(`${item.mediaType}|${normalizeTitle(item.title)}`, item);
  }

  const sharedFavs: TasteCompatibilityResult["sharedFavourites"] = [];
  const disagreements: TasteCompatibilityResult["biggestDisagreements"] = [];
  let ratingSimSum = 0;
  let ratingMatches = 0;

  for (const ft of friend.titles) {
    const mine = localByKey.get(ft.key);
    if (!mine) continue;
    const yr = mine.rating;
    const fr = ft.rating;
    if ((mine.isFavorite || (yr ?? 0) >= 8) && (ft.isFavorite || (fr ?? 0) >= 8)) {
      sharedFavs.push({ title: mine.title, mediaType: mine.mediaType, yourRating: yr, friendRating: fr });
    }
    if (typeof yr === "number" && yr > 0 && typeof fr === "number" && fr > 0) {
      const diff = Math.abs(yr - fr);
      ratingSimSum += Math.max(0, 1 - diff / 10);
      ratingMatches += 1;
      if (diff >= 2) {
        disagreements.push({ title: mine.title, mediaType: mine.mediaType, yourRating: yr, friendRating: fr, diff: Math.round(diff * 10) / 10 });
      }
    }
  }

  const ratingSim = ratingMatches > 0 ? ratingSimSum / ratingMatches : genreSim;
  const scorePercent = Math.max(0, Math.min(100, Math.round((genreSim * 0.6 + ratingSim * 0.4) * 100)));

  const label: TasteCompatibilityResult["label"] =
    scorePercent >= 88
      ? "Soulmates"
      : scorePercent >= 74
        ? "High Compatibility"
        : scorePercent >= 56
          ? "Shared Wavelength"
          : scorePercent >= 38
            ? "Complementary"
            : "Opposites";

  return {
    friendName: friend.displayName,
    scorePercent,
    label,
    sharedFavourites: sharedFavs.slice(0, 8),
    biggestDisagreements: disagreements.sort((a, b) => b.diff - a.diff).slice(0, 5),
    overlappingGenres: overlapping
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 6)
      .map((o) => titleCase(o.key)),
  };
}
