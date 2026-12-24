/**
 * Pure Domain: Backlog Intelligence (hours estimate, pace forecast, priority
 * ranking, mood/keyword matching, abandoned recovery, and decisive pick).
 */

import { estimateItemHours, parseMoodTimeQuery, type DiscoveryItem } from "./discovery";
import { genreKey, itemWeight } from "./recommendations";

export interface BacklogEntry {
  id: string;
  title: string;
  mediaType: string;
  posterUrl: string | null;
  status: string;
  estimatedHours: number;
  ageDays: number;
  priorityScore: number;
  matchScore?: number;
  reason: string;
}

export interface BacklogOverview {
  unstartedCount: number;
  onHoldCount: number;
  abandonedCount: number;
  estimatedTotalHours: number;
  monthlyPaceHours: number;
  estimatedMonthsToClear: number | null;
  oldestTitle: { id: string; title: string; ageDays: number; mediaType: string } | null;
  smartQueue: BacklogEntry[];
  abandonedRecovery: BacklogEntry[];
  suggestedNext: BacklogEntry | null;
  activeQuery?: string;
  matchedCount?: number;
}

function scoreMoodMatch(
  item: DiscoveryItem,
  phrase: string,
  rawTokens: string[],
  keywords: string[]
): { score: number; matched: string[] } {
  if (rawTokens.length === 0 && keywords.length === 0) return { score: 0, matched: [] };

  const titleL = item.title.toLowerCase();
  const genresL = item.genres.map((g) => g.toLowerCase()).join(" ");
  const tagsL = item.tags.map((t) => t.toLowerCase()).join(" ");
  const overviewL = (item.overview ?? "").toLowerCase();
  const combined = `${titleL} ${genresL} ${tagsL} ${overviewL}`;

  let score = 0;
  const matched = new Set<string>();

  // Strong boost for exact multi-word phrase match (e.g. "survival horror")
  if (phrase.length >= 4 && rawTokens.length >= 2 && combined.includes(phrase)) {
    score += 25;
    matched.add(phrase);
  }

  // Raw user tokens carry higher weight than expanded synonyms
  for (const tok of rawTokens) {
    if (genresL.includes(tok)) {
      score += 12;
      matched.add(tok);
    } else if (titleL.includes(tok)) {
      score += 10;
      matched.add(tok);
    } else if (tagsL.includes(tok) || overviewL.includes(tok)) {
      score += 6;
      matched.add(tok);
    }
  }

  const rawSet = new Set(rawTokens);
  for (const kw of keywords) {
    if (rawSet.has(kw)) continue;
    if (genresL.includes(kw)) {
      score += 7;
      matched.add(kw);
    } else if (titleL.includes(kw)) {
      score += 5;
      matched.add(kw);
    } else if (tagsL.includes(kw) || overviewL.includes(kw)) {
      score += 3;
      matched.add(kw);
    }
  }

  return { score, matched: [...matched] };
}

export function buildBacklogOverview(
  items: DiscoveryItem[],
  recent90DayTrackedSeconds: number,
  options: { now?: Date; maxMinutes?: number | null; mood?: string } = {}
): BacklogOverview {
  const nowMs = (options.now ?? new Date()).getTime();
  const monthlyPaceHours = Math.max(
    0,
    Math.round(((recent90DayTrackedSeconds / 3600) / 3) * 10) / 10
  );

  const taste = new Map<string, number>();
  for (const item of items) {
    const w = itemWeight(item);
    for (const g of item.genres) {
      const k = genreKey(g);
      if (k) taste.set(k, (taste.get(k) ?? 0) + w);
    }
  }

  const unstarted = items.filter((i) => i.status === "plan_to_consume");
  const onHold = items.filter((i) => i.status === "on_hold");
  const abandoned = items.filter((i) => i.status === "dropped");

  const parsed = parseMoodTimeQuery(options.mood ?? "");
  const hasMoodQuery = parsed.rawTokens.length > 0 || parsed.moodKeywords.length > 0;
  const maxHours =
    (options.maxMinutes ?? parsed.maxMinutes) != null
      ? (options.maxMinutes ?? parsed.maxMinutes)! / 60
      : null;

  const toEntry = (item: DiscoveryItem): { entry: BacklogEntry; matchScore: number } => {
    const estimatedHours = estimateItemHours(item);
    const hasKnownLength =
      item.mediaType === "movie" ||
      (item.mediaType === "tv" || item.mediaType === "anime"
        ? typeof item.totalEpisodes === "number" && item.totalEpisodes > 0
        : item.mediaType === "manga" || item.mediaType === "novel"
          ? typeof item.totalChapters === "number" && item.totalChapters > 0
          : false);

    const createdMs = new Date(item.createdAt).getTime();
    const ageDays = Number.isFinite(createdMs) ? Math.max(0, Math.round((nowMs - createdMs) / 86400000)) : 0;
    const tasteBoost = item.genres.reduce((s, g) => s + Math.max(0, taste.get(genreKey(g) ?? "") ?? 0), 0);
    // Only award quick-win boost when length is actually known (prevents unknown TV shows from beating games)
    const quickWin = hasKnownLength ? (estimatedHours <= 5 ? 3 : estimatedHours <= 12 ? 1.5 : 0) : 0;
    const ageBoost = Math.min(3, ageDays / 120);
    const holdBoost = item.status === "on_hold" ? 2.5 : 0;
    const moodRes = hasMoodQuery
      ? scoreMoodMatch(item, parsed.phrase, parsed.rawTokens, parsed.moodKeywords)
      : { score: 0, matched: [] };

    const priorityScore = Math.round(
      (tasteBoost + quickWin + ageBoost + holdBoost + (item.isFavorite ? 4 : 0) + moodRes.score * 2) * 10
    ) / 10;

    const reason =
      moodRes.score > 0
        ? `Matches ${moodRes.matched.slice(0, 3).map((m) => `"${m}"`).join(", ")} · ~${estimatedHours}h`
        : item.status === "on_hold"
          ? `Paused · ~${estimatedHours}h left`
          : tasteBoost >= 4
            ? `High taste match · ~${estimatedHours}h`
            : quickWin >= 3
              ? `Quick win · ~${estimatedHours}h`
              : `Saved ${ageDays}d ago · ~${estimatedHours}h`;

    return {
      matchScore: moodRes.score,
      entry: {
        id: item.id,
        title: item.title,
        mediaType: item.mediaType,
        posterUrl: item.posterUrl,
        status: item.status,
        estimatedHours,
        ageDays,
        priorityScore,
        ...(hasMoodQuery ? { matchScore: moodRes.score } : {}),
        reason,
      },
    };
  };

  const queuePairs = [...unstarted, ...onHold].map(toEntry);
  const estimatedTotalHours = Math.round(queuePairs.reduce((s, e) => s + e.entry.estimatedHours, 0) * 10) / 10;

  const estimatedMonthsToClear =
    monthlyPaceHours > 0 ? Math.round((estimatedTotalHours / monthlyPaceHours) * 10) / 10 : null;

  const oldest = queuePairs.map((p) => p.entry).sort((a, b) => b.ageDays - a.ageDays)[0];

  const sortedAll = queuePairs
    .slice()
    .sort((a, b) =>
      b.matchScore - a.matchScore ||
      b.entry.priorityScore - a.entry.priorityScore ||
      a.entry.estimatedHours - b.entry.estimatedHours
    );

  // Filter by time/medium/mood for the queue & decisive pick
  let filtered = sortedAll;
  if (maxHours !== null) {
    const within = filtered.filter((p) => p.entry.estimatedHours <= maxHours + 0.5);
    if (within.length > 0) filtered = within;
  }
  if (parsed.mediaTypeHint) {
    const byType = filtered.filter((p) => p.entry.mediaType === parsed.mediaTypeHint);
    if (byType.length > 0) filtered = byType;
  }

  let matchedCount: number | undefined;
  let suggestedNext: BacklogEntry | null;
  let smartQueue: BacklogEntry[];

  if (hasMoodQuery) {
    const matchedOnly = filtered.filter((p) => p.matchScore > 0);
    matchedCount = matchedOnly.length;
    smartQueue = matchedOnly.map((p) => p.entry).slice(0, 50);
    suggestedNext = matchedOnly[0]?.entry ?? null;
  } else {
    smartQueue = filtered.map((p) => p.entry).slice(0, 50);
    suggestedNext = smartQueue[0] ?? null;
  }

  const abandonedRecovery = abandoned
    .map(toEntry)
    .sort((a, b) => b.entry.priorityScore - a.entry.priorityScore)
    .map((p) => p.entry)
    .slice(0, 8);

  return {
    unstartedCount: unstarted.length,
    onHoldCount: onHold.length,
    abandonedCount: abandoned.length,
    estimatedTotalHours,
    monthlyPaceHours,
    estimatedMonthsToClear,
    oldestTitle: oldest
      ? { id: oldest.id, title: oldest.title, ageDays: oldest.ageDays, mediaType: oldest.mediaType }
      : null,
    smartQueue,
    abandonedRecovery,
    suggestedNext,
    ...(hasMoodQuery ? { activeQuery: options.mood?.trim() ?? "", matchedCount } : {}),
  };
}
