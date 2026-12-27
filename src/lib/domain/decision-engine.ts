/**
 * Pure Domain: MLocker v4.1 Decision Engine.
 *
 * Powers the unified "What Next?" experience with recommendation feedback
 * (not_interested, watched_elsewhere, want_shorter, not_in_mood, more_like_this),
 * mood presets, available-time budgets, and transparent explanation tags.
 *
 * ZERO Next.js, Electron, or Prisma imports. Mirrored 1:1 in Kotlin at
 * android/app/src/main/java/com/medialocker/app/core/domain/DecisionEngine.kt.
 */

import { z } from "zod";
import { normalizeTitle } from "./cover-fallback";

export const DECISION_FEEDBACK_KINDS = [
  "not_interested",
  "watched_elsewhere",
  "want_shorter",
  "not_in_mood",
  "more_like_this",
] as const;

export type DecisionFeedbackKind = (typeof DECISION_FEEDBACK_KINDS)[number];

export const DEFAULT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const RecommendationFeedbackSchema = z.object({
  key: z.string().trim().min(1).max(200),
  title: z.string().trim().max(200).default(""),
  mediaType: z.string().trim().max(32).default(""),
  kind: z.enum(DECISION_FEEDBACK_KINDS),
  genres: z.array(z.string().trim().max(60)).max(20).default([]),
  updatedAtMs: z.number().int(),
  snoozeUntilMs: z.number().int().nullable().default(null),
});

export type RecommendationFeedbackEntry = z.infer<typeof RecommendationFeedbackSchema>;

export interface MoodPreset {
  id: string;
  label: string;
  keywords: string[];
}

export const MOOD_PRESETS: readonly MoodPreset[] = [
  { id: "cozy", label: "Cozy", keywords: ["slice of life", "comedy", "romance", "cozy", "family", "heartwarming"] },
  { id: "adrenaline", label: "Adrenaline", keywords: ["action", "thriller", "sports", "shooter", "fighting", "racing"] },
  { id: "cerebral", label: "Cerebral", keywords: ["mystery", "psychological", "sci-fi", "science fiction", "detective", "crime"] },
  { id: "epic", label: "Epic", keywords: ["fantasy", "adventure", "rpg", "war", "saga", "mythology"] },
  { id: "dark", label: "Dark", keywords: ["horror", "noir", "survival", "dark fantasy", "supernatural", "dystopian"] },
  { id: "uplifting", label: "Uplifting", keywords: ["music", "coming of age", "comedy", "sports", "adventure", "inspiring"] },
  { id: "atmospheric", label: "Atmospheric", keywords: ["cyberpunk", "noir", "sci-fi", "science fiction", "mystery", "ambient", "moody"] },
  { id: "quick_win", label: "Quick Win", keywords: ["short", "anthology", "movie", "novella"] },
];

export interface TimeBudgetPreset {
  id: string;
  label: string;
  maxMinutes: number | null;
}

export const TIME_BUDGET_PRESETS: readonly TimeBudgetPreset[] = [
  { id: "any", label: "Any length", maxMinutes: null },
  { id: "30m", label: "≤ 30m", maxMinutes: 30 },
  { id: "1h", label: "≤ 1h", maxMinutes: 60 },
  { id: "2h", label: "≤ 2h", maxMinutes: 120 },
  { id: "4h", label: "≤ 4h", maxMinutes: 240 },
  { id: "12h", label: "≤ 12h", maxMinutes: 720 },
];

export interface DecisionCandidate {
  id?: string | null;
  title: string;
  mediaType: string;
  genres: string[];
  estimatedHours: number;
  rating?: number | null;
  baseScore?: number;
}

export interface RankedDecisionItem<T extends DecisionCandidate> {
  item: T;
  score: number;
  reasons: string[];
  liked: boolean;
}

export interface DecisionFeedbackSummary {
  hiddenCount: number;
  snoozedCount: number;
  likedCount: number;
  preferShorter: boolean;
}

export function buildFeedbackKey(item: { id?: string | null; title: string; mediaType?: string }): string {
  if (item.id && item.id.trim().length > 0) return `id:${item.id.trim()}`;
  const normType = (item.mediaType ?? "any").trim().toLowerCase() || "any";
  return `title:${normType}:${normalizeTitle(item.title)}`;
}

export function upsertDecisionFeedback(
  existing: readonly RecommendationFeedbackEntry[],
  entry: RecommendationFeedbackEntry
): RecommendationFeedbackEntry[] {
  const filtered = existing.filter((e) => e.key !== entry.key);
  return [...filtered, entry].slice(-500);
}

export function summarizeDecisionFeedback(
  feedback: readonly RecommendationFeedbackEntry[],
  nowMs: number
): DecisionFeedbackSummary {
  let hiddenCount = 0;
  let snoozedCount = 0;
  let likedCount = 0;
  let preferShorter = false;

  for (const fb of feedback) {
    if (fb.kind === "not_interested" || fb.kind === "watched_elsewhere") {
      hiddenCount += 1;
    } else if (fb.kind === "not_in_mood") {
      if (fb.snoozeUntilMs !== null && fb.snoozeUntilMs > nowMs) snoozedCount += 1;
    } else if (fb.kind === "more_like_this") {
      likedCount += 1;
    } else if (fb.kind === "want_shorter") {
      preferShorter = true;
    }
  }

  return { hiddenCount, snoozedCount, likedCount, preferShorter };
}

export function applyDecisionRanking<T extends DecisionCandidate>(
  candidates: readonly T[],
  options: {
    feedback: readonly RecommendationFeedbackEntry[];
    mood?: string | null;
    maxMinutes?: number | null;
    nowMs: number;
  }
): RankedDecisionItem<T>[] {
  const { feedback, mood, maxMinutes, nowMs } = options;

  const byKey = new Map<string, RecommendationFeedbackEntry>();
  const likedGenreWeights = new Map<string, number>();
  const dislikedGenreWeights = new Map<string, number>();
  let preferShorter = false;

  for (const fb of feedback) {
    byKey.set(fb.key, fb);
    if (fb.kind === "want_shorter") {
      preferShorter = true;
    } else if (fb.kind === "more_like_this") {
      for (const g of fb.genres) {
        const k = g.trim().toLowerCase();
        if (k) likedGenreWeights.set(k, (likedGenreWeights.get(k) ?? 0) + 1);
      }
    } else if (fb.kind === "not_interested") {
      for (const g of fb.genres) {
        const k = g.trim().toLowerCase();
        if (k) dislikedGenreWeights.set(k, (dislikedGenreWeights.get(k) ?? 0) + 1);
      }
    }
  }

  const moodPreset = mood
    ? MOOD_PRESETS.find((m) => m.id === mood.trim().toLowerCase())
    : undefined;

  const ranked: RankedDecisionItem<T>[] = [];

  for (const item of candidates) {
    const idKey = item.id ? buildFeedbackKey({ id: item.id, title: item.title, mediaType: item.mediaType }) : null;
    const titleKey = buildFeedbackKey({ id: null, title: item.title, mediaType: item.mediaType });
    const fb = (idKey ? byKey.get(idKey) : undefined) ?? byKey.get(titleKey);

    if (fb) {
      if (fb.kind === "not_interested" || fb.kind === "watched_elsewhere") continue;
      if (fb.kind === "not_in_mood" && fb.snoozeUntilMs !== null && fb.snoozeUntilMs > nowMs) continue;
    }

    const estMinutes = Math.max(0, item.estimatedHours * 60);
    if (maxMinutes !== null && maxMinutes !== undefined && maxMinutes > 0 && estMinutes > maxMinutes) {
      continue;
    }

    let score = item.baseScore ?? 0;
    const reasons: string[] = [];
    const lowerGenres = item.genres.map((g) => g.trim().toLowerCase()).filter(Boolean);

    if (moodPreset) {
      let moodHits = 0;
      for (const kw of moodPreset.keywords) {
        if (lowerGenres.some((g) => g.includes(kw))) moodHits += 1;
      }
      if (moodPreset.id === "quick_win" && estMinutes > 0 && estMinutes <= 180) {
        score += 18;
        reasons.push("Quick finish");
      } else if (moodHits > 0) {
        score += moodHits * 10;
        reasons.push(`Matches ${moodPreset.label} mood`);
      }
    }

    let likedHits = 0;
    let dislikedHits = 0;
    for (const g of lowerGenres) {
      likedHits += likedGenreWeights.get(g) ?? 0;
      dislikedHits += dislikedGenreWeights.get(g) ?? 0;
    }
    if (likedHits > 0) {
      score += Math.min(30, likedHits * 10);
      reasons.push("Similar to your likes");
    }
    if (dislikedHits > 0) {
      score -= Math.min(20, dislikedHits * 6);
    }

    if (preferShorter) {
      if (estMinutes > 0 && estMinutes <= 180) {
        score += 14;
        reasons.push("Short commitment");
      } else if (estMinutes >= 600) {
        score -= 10;
      }
    }

    if (maxMinutes !== null && maxMinutes !== undefined && maxMinutes > 0 && estMinutes > 0) {
      reasons.push(`Fits within ${maxMinutes >= 60 ? `${Math.round((maxMinutes / 60) * 10) / 10}h` : `${maxMinutes}m`}`);
    }

    if (typeof item.rating === "number" && item.rating > 0) {
      score += item.rating * 1.5;
    }

    ranked.push({
      item,
      score: Math.round(score * 10) / 10,
      reasons,
      liked: fb?.kind === "more_like_this",
    });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.title.localeCompare(b.item.title);
  });

  return ranked;
}
