/**
 * Pure Domain: Optional Achievements, Profile Levels & Monthly Challenges.
 * Completely opt-in (disabled until user enables it in Settings).
 */

import { genreKey } from "./recommendations";

export interface AchievementStatsInput {
  items: { mediaType: string; status: string; genres: string[]; rating: number | null; createdAt: Date | string; endDate?: Date | string | null }[];
  sessions: { activeSeconds: number; startedAt: Date | string; isPrivate?: boolean; status: string }[];
  completedFranchises: number;
  now?: Date;
}

export interface AchievementState {
  id: string;
  name: string;
  description: string;
  current: number;
  target: number;
  unlocked: boolean;
  percent: number;
}

export interface GamificationSummary {
  level: number;
  xp: number;
  nextLevelXp: number;
  achievements: AchievementState[];
  unlockedCount: number;
  monthlyChallenge: {
    label: string;
    current: number;
    target: number;
    percent: number;
  };
}

export function evaluateAchievements(input: AchievementStatsInput): GamificationSummary {
  const now = input.now ?? new Date();
  const completed = input.items.filter((i) => i.status === "completed");
  const booksCompleted = completed.filter((i) => i.mediaType === "novel").length;
  const moviesCompleted = completed.filter((i) => i.mediaType === "movie").length;
  const uniqueGenres = new Set<string>();
  for (const i of input.items) {
    for (const g of i.genres) {
      const k = genreKey(g);
      if (k) uniqueGenres.add(k);
    }
  }

  // Track non-private sealed sessions
  const validSessions = input.sessions.filter(
    (s) => !s.isPrivate && s.status !== "active" && s.status !== "paused" && s.activeSeconds > 0
  );
  const weekTotals = new Map<string, number>();
  const activeMonths = new Set<string>();
  const curMonth = now.toISOString().slice(0, 7);
  let monthCompletions = 0;

  for (const i of completed) {
    const end = new Date(i.endDate ?? i.createdAt);
    if (!Number.isNaN(end.getTime()) && end.toISOString().slice(0, 7) === curMonth) {
      monthCompletions++;
    }
  }

  for (const s of validSessions) {
    const d = new Date(s.startedAt);
    if (Number.isNaN(d.getTime())) continue;
    activeMonths.add(d.toISOString().slice(0, 7));
    const weekNum = Math.floor(d.getTime() / (7 * 86400000));
    weekTotals.set(String(weekNum), (weekTotals.get(String(weekNum)) ?? 0) + s.activeSeconds);
  }
  const bestWeekHours = Math.round((Math.max(0, ...weekTotals.values()) / 3600) * 10) / 10;

  const make = (id: string, name: string, description: string, current: number, target: number): AchievementState => ({
    id,
    name,
    description,
    current: Math.min(current, target),
    target,
    unlocked: current >= target,
    percent: Math.min(100, Math.round((current / Math.max(1, target)) * 100)),
  });

  const achievements: AchievementState[] = [
    make("first_chapter", "First Chapter", "Complete your first book or novel.", booksCompleted, 1),
    make("film_buff", "Film Buff", "Watch 100 movies.", moviesCompleted, 100),
    make("marathoner", "Marathoner", "Track 10 observed hours in one week.", Math.floor(bestWeekHours), 10),
    make("completionist", "Completionist", "Complete 100 titles across all mediums.", completed.length, 100),
    make("world_traveller", "World Traveller", "Explore 10 distinct genres.", uniqueGenres.size, 10),
    make("franchise_master", "Franchise Master", "Complete an entire mapped franchise.", input.completedFranchises, 1),
    make("time_traveller", "Time Traveller", "Record activity across 12 separate months.", activeMonths.size, 12),
    make("the_archivist", "The Archivist", "Build a 500-title personal library.", input.items.length, 500),
  ];

  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const xp = completed.length * 50 + input.items.length * 10 + unlockedCount * 200;
  const level = Math.max(1, Math.floor(Math.sqrt(xp / 100)) + 1);
  const nextLevelXp = level * level * 100;

  return {
    level,
    xp,
    nextLevelXp,
    achievements,
    unlockedCount,
    monthlyChallenge: {
      label: `Complete 5 titles in ${now.toLocaleString("en-US", { month: "long", timeZone: "UTC" })}`,
      current: monthCompletions,
      target: 5,
      percent: Math.min(100, Math.round((monthCompletions / 5) * 100)),
    },
  };
}
