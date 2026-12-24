/**
 * Pure Domain: Franchise & Universe Mapping.
 */

export const RELATION_TYPES = [
  "main",
  "prequel",
  "sequel",
  "spinoff",
  "adaptation",
  "side_story",
] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

export type FranchiseOrderMode = "recommended" | "chronological" | "release";

export interface FranchiseEntryView {
  id: string;
  userMediaId: string | null;
  title: string;
  mediaType: string;
  relationType: string;
  isCanon: boolean;
  chronologicalOrder: number;
  releaseOrder: number;
  recommendedOrder: number;
  notes: string | null;
  status?: string | null;
}

export interface FranchiseTemplate {
  id: string;
  name: string;
  description: string;
  entries: Omit<FranchiseEntryView, "id" | "userMediaId" | "status">[];
}

export const STARTER_FRANCHISE_TEMPLATES: FranchiseTemplate[] = [
  {
    id: "witcher",
    name: "The Witcher Universe",
    description: "Books, RPG trilogy, and television adaptation.",
    entries: [
      { title: "The Last Wish", mediaType: "novel", relationType: "main", isCanon: true, chronologicalOrder: 1, releaseOrder: 2, recommendedOrder: 1, notes: "Short story introduction" },
      { title: "Sword of Destiny", mediaType: "novel", relationType: "sequel", isCanon: true, chronologicalOrder: 2, releaseOrder: 1, recommendedOrder: 2, notes: null },
      { title: "The Witcher", mediaType: "game", relationType: "spinoff", isCanon: false, chronologicalOrder: 3, releaseOrder: 3, recommendedOrder: 3, notes: "Non-canon game continuation" },
      { title: "The Witcher 2: Assassins of Kings", mediaType: "game", relationType: "sequel", isCanon: false, chronologicalOrder: 4, releaseOrder: 4, recommendedOrder: 4, notes: null },
      { title: "The Witcher 3: Wild Hunt", mediaType: "game", relationType: "sequel", isCanon: false, chronologicalOrder: 5, releaseOrder: 5, recommendedOrder: 5, notes: null },
      { title: "The Witcher", mediaType: "tv", relationType: "adaptation", isCanon: false, chronologicalOrder: 1, releaseOrder: 6, recommendedOrder: 6, notes: "Live-action adaptation" },
    ],
  },
  {
    id: "cyberpunk",
    name: "Cyberpunk (Night City)",
    description: "Anime, game, and spiritual cyberpunk classics.",
    entries: [
      { title: "Cyberpunk: Edgerunners", mediaType: "anime", relationType: "prequel", isCanon: true, chronologicalOrder: 1, releaseOrder: 2, recommendedOrder: 1, notes: "Set in 2076" },
      { title: "Cyberpunk 2077", mediaType: "game", relationType: "main", isCanon: true, chronologicalOrder: 2, releaseOrder: 1, recommendedOrder: 2, notes: "Set in 2077" },
    ],
  },
  {
    id: "tlou",
    name: "The Last of Us",
    description: "Games and HBO television adaptation.",
    entries: [
      { title: "The Last of Us Part I", mediaType: "game", relationType: "main", isCanon: true, chronologicalOrder: 1, releaseOrder: 1, recommendedOrder: 1, notes: null },
      { title: "The Last of Us Part II", mediaType: "game", relationType: "sequel", isCanon: true, chronologicalOrder: 2, releaseOrder: 2, recommendedOrder: 2, notes: null },
      { title: "The Last of Us", mediaType: "tv", relationType: "adaptation", isCanon: false, chronologicalOrder: 1, releaseOrder: 3, recommendedOrder: 3, notes: "Season 1 covers Part I" },
    ],
  },
  {
    id: "middle-earth",
    name: "Middle-earth",
    description: "Novels and film trilogies.",
    entries: [
      { title: "The Hobbit", mediaType: "novel", relationType: "prequel", isCanon: true, chronologicalOrder: 1, releaseOrder: 1, recommendedOrder: 1, notes: null },
      { title: "The Fellowship of the Ring", mediaType: "novel", relationType: "main", isCanon: true, chronologicalOrder: 2, releaseOrder: 2, recommendedOrder: 2, notes: null },
      { title: "The Two Towers", mediaType: "novel", relationType: "sequel", isCanon: true, chronologicalOrder: 3, releaseOrder: 3, recommendedOrder: 3, notes: null },
      { title: "The Return of the King", mediaType: "novel", relationType: "sequel", isCanon: true, chronologicalOrder: 4, releaseOrder: 4, recommendedOrder: 4, notes: null },
    ],
  },
];

export function sortFranchiseEntries(
  entries: FranchiseEntryView[],
  order: FranchiseOrderMode,
  canonOnly = false
): FranchiseEntryView[] {
  const filtered = canonOnly ? entries.filter((e) => e.isCanon) : entries;
  return filtered.slice().sort((a, b) => {
    const av = order === "chronological" ? a.chronologicalOrder : order === "release" ? a.releaseOrder : a.recommendedOrder;
    const bv = order === "chronological" ? b.chronologicalOrder : order === "release" ? b.releaseOrder : b.recommendedOrder;
    return av - bv || a.title.localeCompare(b.title);
  });
}

export function computeFranchiseProgress(
  entries: FranchiseEntryView[],
  canonOnly = false
): { completed: number; total: number; percent: number } {
  const pool = canonOnly ? entries.filter((e) => e.isCanon) : entries;
  if (pool.length === 0) return { completed: 0, total: 0, percent: 0 };
  const completed = pool.filter((e) => e.status === "completed").length;
  return {
    completed,
    total: pool.length,
    percent: Math.round((completed / pool.length) * 100),
  };
}
