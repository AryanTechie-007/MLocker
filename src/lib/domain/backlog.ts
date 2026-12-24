/**
 * Pure Domain: Backlog Intelligence (hours estimate, pace forecast, priority
 * ranking, abandoned recovery, and decisive "What should I consume now?" pick).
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

  // Genre preference map from completed / rated titles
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

  const toEntry = (item: DiscoveryItem): BacklogEntry => {
    const estimatedHours = estimateItemHours(item);
    const createdMs = new Date(item.createdAt).getTime();
    const ageDays = Number.isFinite(createdMs) ? Math.max(0, Math.round((nowMs - createdMs) / 86400000)) : 0;
    const tasteBoost = item.genres.reduce((s, g) => s + Math.max(0, taste.get(genreKey(g) ?? "") ?? 0), 0);
    const quickWin = estimatedHours <= 5 ? 3 : estimatedHours <= 12 ? 1.5 : 0;
    const ageBoost = Math.min(3, ageDays / 120);
    const holdBoost = item.status === "on_hold" ? 2.5 : 0;
    const priorityScore = Math.round((tasteBoost + quickWin + ageBoost + holdBoost + (item.isFavorite ? 4 : 0)) * 10) / 10;

    const reason =
      item.status === "on_hold"
        ? `Paused · ~${estimatedHours}h left`
        : tasteBoost >= 4
          ? `High taste match · ~${estimatedHours}h`
          : quickWin >= 3
            ? `Quick win · ~${estimatedHours}h`
            : `Saved ${ageDays}d ago · ~${estimatedHours}h`;

    return {
      id: item.id,
      title: item.title,
      mediaType: item.mediaType,
      posterUrl: item.posterUrl,
      status: item.status,
      estimatedHours,
      ageDays,
      priorityScore,
      reason,
    };
  };

  const queueCandidates = [...unstarted, ...onHold].map(toEntry);
  const estimatedTotalHours = Math.round(queueCandidates.reduce((s, e) => s + e.estimatedHours, 0) * 10) / 10;

  const estimatedMonthsToClear =
    monthlyPaceHours > 0 ? Math.round((estimatedTotalHours / monthlyPaceHours) * 10) / 10 : null;

  const oldest = queueCandidates.slice().sort((a, b) => b.ageDays - a.ageDays)[0];
  const smartQueue = queueCandidates
    .slice()
    .sort((a, b) => b.priorityScore - a.priorityScore || a.estimatedHours - b.estimatedHours);

  const abandonedRecovery = abandoned
    .map(toEntry)
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, 8);

  // Apply optional mood / time constraint for "What should I consume now?"
  const parsed = parseMoodTimeQuery(options.mood ?? "");
  const maxHours = (options.maxMinutes ?? parsed.maxMinutes) ? ((options.maxMinutes ?? parsed.maxMinutes)! / 60) : null;
  let pickerPool = smartQueue;
  if (maxHours !== null) {
    const fitting = pickerPool.filter((e) => e.estimatedHours <= maxHours + 0.5);
    if (fitting.length > 0) pickerPool = fitting;
  }
  if (parsed.mediaTypeHint) {
    const byType = pickerPool.filter((e) => e.mediaType === parsed.mediaTypeHint);
    if (byType.length > 0) pickerPool = byType;
  }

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
    smartQueue: smartQueue.slice(0, 50),
    abandonedRecovery,
    suggestedNext: pickerPool[0] ?? null,
  };
}
