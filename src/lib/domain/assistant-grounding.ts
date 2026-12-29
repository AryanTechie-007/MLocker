/**
 * Pure Domain: Grounded Prompt & Match Builder for Local Ollama Assistant.
 *
 * Pre-computes exact library totals, recency ordering (effective activity date),
 * active titles, recently completed titles, and explicit rewatch lists so small
 * local CPU models (e.g. qwen2.5:1.5b, llama3.2) answer accurately without guessing,
 * losing context, or parroting earlier conversation turns.
 *
 * Zero Next.js / Electron / Prisma imports.
 */

import type { LibrarianItem, LibrarianTurn } from "./librarian";

export interface GroundedLibrarianItem extends LibrarianItem {
  /** Optional cover poster URL for visual graph & UI cards. */
  posterUrl?: string | null;
  /** Latest real consumption activity (MediaEvent / ActivitySession / UserMedia.lastActivityAt). */
  lastActivityAt: string | null;
  /** Completion date (UserMedia.endDate). */
  endDate: string | null;
  /** Fallback row update timestamp (UserMedia.updatedAt). */
  updatedAt: string;
}

export type AssistantQueryKind =
  | "rewatches"
  | "last_completed"
  | "last_activity"
  | "active"
  | "general";

export interface AssistantMatch {
  id: string;
  title: string;
  mediaType: string;
  reason: string;
}

function parseMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function formatDateDay(ms: number): string {
  if (ms <= 0) return "unknown";
  return new Date(ms).toISOString().slice(0, 10);
}

function formatProgressShort(item: LibrarianItem): string {
  if (item.mediaType === "anime" || item.mediaType === "tv") {
    return `Ep ${item.watchedEpisodes}${item.totalEpisodes ? `/${item.totalEpisodes}` : ""}`;
  }
  if (item.mediaType === "manga" || item.mediaType === "novel" || item.mediaType === "book") {
    return `Ch ${item.readChapters}${item.totalChapters ? `/${item.totalChapters}` : ""}`;
  }
  if (item.mediaType === "game") {
    return `${item.hoursPlayed}h`;
  }
  return item.status.replace(/_/g, " ");
}

/**
 * Prefers genuine activity timestamps (MediaEvent / ActivitySession / lastActivityAt)
 * and falls back to updatedAt only when no activity timestamp exists.
 */
export function getEffectiveActivityMs(item: GroundedLibrarianItem): number {
  const activity = parseMs(item.lastActivityAt);
  if (activity > 0) return activity;
  const ended = parseMs(item.endDate);
  if (ended > 0) return ended;
  return parseMs(item.updatedAt);
}

export function getEffectiveCompletedMs(item: GroundedLibrarianItem): number {
  const ended = parseMs(item.endDate);
  if (ended > 0) return ended;
  return getEffectiveActivityMs(item);
}

export function detectAssistantQueryKind(query: string): AssistantQueryKind {
  const lower = query.toLowerCase().trim();
  if (/\b(rewatch|rewatched|reread|replay|replayed|repeat|cycles?)\b/.test(lower)) {
    return "rewatches";
  }
  if (
    /\b(finish|finished|completed)\b.*\b(last|latest|recent|recently)\b/.test(lower) ||
    /\b(last|latest|recent|recently)\b.*\b(finish|finished|completed)\b/.test(lower)
  ) {
    return "last_completed";
  }
  if (
    /\b(last|latest|most recent|recently)\b.*\b(watch|watched|saw|seen|read|play|played|activity|active|title|thing|show|movie|film|anime|manga|game|book|novel|episode|chapter)\b/.test(lower) ||
    /\b(watch|watched|saw|seen|read|play|played|activity|active|title|thing|show|movie|film|anime|manga|game|book|novel|episode|chapter)\b.*\b(last|latest|most recent|recently)\b/.test(lower) ||
    /\bwhat (?:was|is) the (?:last|latest|most recent)\b/.test(lower) ||
    /\bwhat did i (?:last|just) (?:watch|see|read|play)\b/.test(lower)
  ) {
    return "last_activity";
  }
  if (/\b(currently|in progress|active|continue|watching right now|playing right now|reading right now)\b/.test(lower)) {
    return "active";
  }
  return "general";
}

function detectRequestedMediaType(query: string): string | null {
  const lower = query.toLowerCase();
  if (/\b(movie|movies|film|films)\b/.test(lower)) return "movie";
  if (/\b(tv|show|shows|series)\b/.test(lower)) return "tv";
  if (/\banime\b/.test(lower)) return "anime";
  if (/\bmanga\b/.test(lower)) return "manga";
  if (/\b(game|games|gaming|played|play)\b/.test(lower)) return "game";
  if (/\b(book|books|novel|novels)\b/.test(lower)) return "novel";
  return null;
}

function formatCompactLine(item: GroundedLibrarianItem, dateMs: number, includeNote = false): string {
  const parts = [
    item.mediaType,
    item.status.replace(/_/g, " "),
    formatProgressShort(item),
    dateMs > 0 ? `date:${formatDateDay(dateMs)}` : null,
    item.rating != null ? `rating:${item.rating}/10` : null,
    item.repeatCount > 0 ? `repeats:${item.repeatCount}` : null,
    includeNote && item.lastNote ? `note:"${item.lastNote.slice(0, 80)}"` : null,
  ].filter(Boolean);
  return `- ${item.title} (${parts.join(", ")})`;
}

export function buildOllamaSystemPrompt(): string {
  return [
    "You are MLocker's private local AI Media Librarian.",
    "Answer concisely in 1-3 plain sentences using ONLY the Library Facts provided in the prompt.",
    "Rules:",
    "1. Never invent titles, dates, ratings, counts, or rewatches.",
    "2. Never repeat a previous assistant answer unless it directly answers the NEW Question.",
    "3. Only claim a title was rewatched, reread, or replayed if it appears under REWATCHED / REPEATED. If that section says NONE, say plainly that no rewatches, rereads, or replays are logged yet.",
    "4. For last/latest/recent questions, use MOST RECENTLY ACTIVE (or MOST RECENTLY COMPLETED for finished titles), respecting the exact media type and dates shown.",
    "5. Do not dump raw parenthesized metadata blocks when a natural sentence is clearer.",
  ].join("\n");
}

function sortByRecentActivity(items: readonly GroundedLibrarianItem[]): GroundedLibrarianItem[] {
  return items
    .slice()
    .sort((a, b) => {
      const diff = getEffectiveActivityMs(b) - getEffectiveActivityMs(a);
      if (diff !== 0) return diff;
      return a.title.localeCompare(b.title);
    });
}

function sortByRecentCompleted(items: readonly GroundedLibrarianItem[]): GroundedLibrarianItem[] {
  return items
    .filter((i) => i.status === "completed")
    .sort((a, b) => {
      const diff = getEffectiveCompletedMs(b) - getEffectiveCompletedMs(a);
      if (diff !== 0) return diff;
      return a.title.localeCompare(b.title);
    });
}

function filterByOptionalType(
  items: readonly GroundedLibrarianItem[],
  requestedType: string | null
): GroundedLibrarianItem[] {
  if (!requestedType) return items.slice();
  const filtered = items.filter((i) => {
    const canonical = i.mediaType === "book" ? "novel" : i.mediaType;
    return canonical === requestedType;
  });
  return filtered.length > 0 ? filtered : items.slice();
}

export function buildOllamaPrompt(args: {
  query: string;
  allItems: readonly GroundedLibrarianItem[];
  relevantItems: readonly GroundedLibrarianItem[];
  history: readonly LibrarianTurn[];
  graphFacts?: readonly string[];
}): string {
  const { query, allItems, relevantItems, history, graphFacts } = args;
  const kind = detectAssistantQueryKind(query);
  const requestedType = detectRequestedMediaType(query);

  const counts = {
    in_progress: 0,
    completed: 0,
    plan_to_consume: 0,
    on_hold: 0,
    dropped: 0,
    repeated: 0,
  };
  for (const item of allItems) {
    if (item.status === "in_progress") counts.in_progress += 1;
    else if (item.status === "completed") counts.completed += 1;
    else if (item.status === "plan_to_consume") counts.plan_to_consume += 1;
    else if (item.status === "on_hold") counts.on_hold += 1;
    else if (item.status === "dropped") counts.dropped += 1;
    if (item.repeatCount > 0) counts.repeated += 1;
  }

  const recentActive = sortByRecentActivity(
    allItems.filter((i) => i.status !== "plan_to_consume")
  );
  const activeOnly = sortByRecentActivity(
    allItems.filter((i) => i.status === "in_progress")
  );
  const recentCompleted = sortByRecentCompleted(allItems);
  const repeated = allItems
    .filter((i) => i.repeatCount > 0)
    .sort((a, b) => b.repeatCount - a.repeatCount || getEffectiveActivityMs(b) - getEffectiveActivityMs(a));

  const recentActiveScoped = filterByOptionalType(recentActive, requestedType).slice(0, 10);
  const recentCompletedScoped = filterByOptionalType(recentCompleted, requestedType).slice(0, 8);
  const activeScoped = activeOnly.slice(0, 12);
  const repeatedScoped = repeated.slice(0, 15);
  const relevantScoped = relevantItems.slice(0, 20);

  const sections: string[] = [
    `LIBRARY TOTALS: ${allItems.length} total (${counts.in_progress} in progress, ${counts.completed} completed, ${counts.plan_to_consume} plan to consume, ${counts.on_hold} on hold, ${counts.dropped} dropped, ${counts.repeated} rewatched/repeated).`,
  ];

  if (kind === "rewatches") {
    sections.push(
      "",
      "REWATCHED / REPEATED (repeatCount > 0):",
      repeatedScoped.length > 0
        ? repeatedScoped.map((i) => formatCompactLine(i, getEffectiveActivityMs(i))).join("\n")
        : "NONE (0 titles have rewatches, rereads, or replays logged)."
    );
  } else if (kind === "last_activity") {
    const top = recentActiveScoped[0];
    sections.push(
      "",
      "MOST RECENTLY ACTIVE (newest first, excludes backlog):",
      top
        ? `#1 MOST RECENT: ${formatCompactLine(top, getEffectiveActivityMs(top)).slice(2)}`
        : "NONE.",
      ...recentActiveScoped
        .slice(1)
        .map((i, idx) => `#${idx + 2}: ${formatCompactLine(i, getEffectiveActivityMs(i)).slice(2)}`)
    );
  } else if (kind === "last_completed") {
    const top = recentCompletedScoped[0];
    sections.push(
      "",
      "MOST RECENTLY COMPLETED (newest first):",
      top
        ? `#1 MOST RECENTLY COMPLETED: ${formatCompactLine(top, getEffectiveCompletedMs(top)).slice(2)}`
        : "NONE.",
      ...recentCompletedScoped
        .slice(1)
        .map((i, idx) => `#${idx + 2}: ${formatCompactLine(i, getEffectiveCompletedMs(i)).slice(2)}`)
    );
  } else if (kind === "active") {
    sections.push(
      "",
      "CURRENTLY IN PROGRESS (newest first):",
      activeScoped.length > 0
        ? activeScoped.map((i) => formatCompactLine(i, getEffectiveActivityMs(i))).join("\n")
        : "NONE."
    );
  } else {
    sections.push(
      "",
      "REWATCHED / REPEATED (repeatCount > 0):",
      repeatedScoped.length > 0
        ? repeatedScoped.slice(0, 8).map((i) => formatCompactLine(i, getEffectiveActivityMs(i))).join("\n")
        : "NONE (0 titles).",
      "",
      "MOST RECENTLY ACTIVE (newest first, excludes backlog):",
      recentActiveScoped.length > 0
        ? recentActiveScoped.slice(0, 6).map((i) => formatCompactLine(i, getEffectiveActivityMs(i))).join("\n")
        : "NONE.",
      "",
      graphFacts && graphFacts.length > 0
        ? "GRAPH SUBGRAPH (titles + 1-hop collections, franchises, journal notes, sessions, releases):"
        : "RELEVANT TITLES:",
      graphFacts && graphFacts.length > 0
        ? graphFacts.join("\n")
        : relevantScoped.length > 0
          ? relevantScoped.map((i) => formatCompactLine(i, getEffectiveActivityMs(i), true)).join("\n")
          : "NONE."
    );
  }

  const recentTurns = kind === "general" ? history.slice(-4) : [];
  if (recentTurns.length > 0) {
    sections.push(
      "",
      "PREVIOUS CONVERSATION (context only — answer the NEW Question using the Library Facts above):",
      recentTurns
        .map((t) => `${t.role === "user" ? "User" : "Librarian"}: ${t.content.slice(0, 240)}`)
        .join("\n")
    );
  }

  const hint =
    kind === "rewatches"
      ? "Answer strictly from REWATCHED / REPEATED above. Do not list titles that are not in that section."
      : kind === "last_completed"
        ? "Answer using the top item(s) in MOST RECENTLY COMPLETED above."
        : kind === "last_activity"
          ? "Answer using the top item(s) in MOST RECENTLY ACTIVE above, noting the date and media type."
          : kind === "active"
            ? "Answer using CURRENTLY IN PROGRESS above."
            : "Answer using the Library Facts above.";

  sections.push("", `NEW Question: ${query}`, `Instruction: ${hint}`);
  return sections.join("\n");
}

/**
 * Selects grounded Referenced Titles matching the user's question intent so
 * recency/rewatch questions never show unrelated backlog items.
 */
export function selectGroundedMatches(
  query: string,
  allItems: readonly GroundedLibrarianItem[],
  fallbackMatches: readonly AssistantMatch[]
): AssistantMatch[] {
  const kind = detectAssistantQueryKind(query);
  const requestedType = detectRequestedMediaType(query);

  if (kind === "last_activity") {
    const pool = filterByOptionalType(
      sortByRecentActivity(allItems.filter((i) => i.status !== "plan_to_consume")),
      requestedType
    );
    return pool.slice(0, 6).map((i) => ({
      id: i.id,
      title: i.title,
      mediaType: i.mediaType,
      reason: `${formatProgressShort(i)} · ${formatDateDay(getEffectiveActivityMs(i))}`,
    }));
  }

  if (kind === "last_completed") {
    const pool = filterByOptionalType(sortByRecentCompleted(allItems), requestedType);
    return pool.slice(0, 6).map((i) => ({
      id: i.id,
      title: i.title,
      mediaType: i.mediaType,
      reason: `Completed · ${formatDateDay(getEffectiveCompletedMs(i))}`,
    }));
  }

  if (kind === "rewatches") {
    const repeated = allItems
      .filter((i) => i.repeatCount > 0)
      .sort((a, b) => b.repeatCount - a.repeatCount || getEffectiveActivityMs(b) - getEffectiveActivityMs(a));
    return repeated.slice(0, 10).map((i) => ({
      id: i.id,
      title: i.title,
      mediaType: i.mediaType,
      reason: `×${i.repeatCount + 1} cycles${i.rating != null ? ` · ${i.rating}/10` : ""}`,
    }));
  }

  if (kind === "active") {
    return sortByRecentActivity(allItems.filter((i) => i.status === "in_progress"))
      .slice(0, 10)
      .map((i) => ({
        id: i.id,
        title: i.title,
        mediaType: i.mediaType,
        reason: `${formatProgressShort(i)} · ${formatDateDay(getEffectiveActivityMs(i))}`,
      }));
  }

  return fallbackMatches.slice();
}
