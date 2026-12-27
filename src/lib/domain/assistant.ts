/**
 * Pure Domain: Local-Only MLocker Assistant.
 *
 * Works 100% offline with zero AI / zero network via deterministic natural-language
 * query rules. Also provides a loopback-only Ollama request helper when the user
 * explicitly enables Local AI in Settings.
 */

import { estimateItemHours, parseMoodTimeQuery, runDiscoveryMode, type DiscoveryItem } from "./discovery";
import { normalizeTitle } from "./cover-fallback";
import { genreKey } from "./recommendations";

export interface AssistantAnswer {
  mode: "local_rules" | "local_ollama";
  reply: string;
  matches: { id: string; title: string; mediaType: string; reason: string }[];
  suggestedCollection?: { name: string; ids: string[] } | null;
}

export function findDuplicateCandidates(items: Pick<DiscoveryItem, "id" | "title" | "mediaType">[]): { a: string; b: string; title: string; mediaType: string }[] {
  const seen = new Map<string, { id: string; title: string; mediaType: string }>();
  const dupes: { a: string; b: string; title: string; mediaType: string }[] = [];
  for (const item of items) {
    const key = `${item.mediaType}|${normalizeTitle(item.title)}`;
    const existing = seen.get(key);
    if (existing) {
      dupes.push({ a: existing.id, b: item.id, title: item.title, mediaType: item.mediaType });
    } else {
      seen.set(key, item);
    }
  }
  return dupes;
}

const ASSISTANT_STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "what", "should", "have", "from",
  "into", "your", "about", "some", "more", "like", "than", "then", "them", "they",
  "would", "could", "will", "just", "give", "show", "find", "list", "please",
  "can", "you", "want", "need", "my", "me", "in", "on", "of", "to", "is", "are",
  "or", "be", "at", "an", "a", "do", "it",
]);

function extractQueryTerms(query: string): string[] {
  return [...new Set(
    query
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !ASSISTANT_STOP_WORDS.has(t))
  )];
}

function detectMediaTypeHints(lower: string): Set<string> {
  const hints = new Set<string>();
  if (/\b(movie|movies|film|films|cinema)\b/.test(lower)) hints.add("movie");
  if (/\b(tv|show|shows|series|episode|episodes)\b/.test(lower)) hints.add("tv");
  if (/\banime\b/.test(lower)) hints.add("anime");
  if (/\bmanga\b/.test(lower)) hints.add("manga");
  if (/\b(game|games|gaming|play|played|playtime)\b/.test(lower)) hints.add("game");
  if (/\b(book|books|novel|novels|reading|read)\b/.test(lower)) hints.add("novel");
  return hints;
}

function detectStatusHints(lower: string): Set<string> {
  const hints = new Set<string>();
  if (/\b(watching|reading|playing|continue|progress|current|left off)\b/.test(lower)) {
    hints.add("in_progress");
  }
  if (/\b(backlog|plan|planned|unstarted|next|start|tonight|watch)\b/.test(lower)) {
    hints.add("plan_to_consume");
  }
  if (/\b(completed|finished|done|rewatch|reread|replay)\b/.test(lower)) {
    hints.add("completed");
  }
  if (/\b(hold|paused|on hold)\b/.test(lower)) hints.add("on_hold");
  if (/\bdropped\b/.test(lower)) hints.add("dropped");
  return hints;
}

/**
 * Selects the most relevant library entries for a local Ollama prompt instead
 * of blindly slicing the first N rows. Deterministic and pure.
 */
export function selectRelevantAssistantContext(
  query: string,
  items: DiscoveryItem[],
  limit = 80
): DiscoveryItem[] {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  if (items.length <= safeLimit) {
    return items.slice().sort((a, b) => a.title.localeCompare(b.title));
  }

  const lower = query.toLowerCase();
  const terms = extractQueryTerms(query);
  const typeHints = detectMediaTypeHints(lower);
  const statusHints = detectStatusHints(lower);
  const parsed = parseMoodTimeQuery(query);
  const wantShort = Boolean(parsed.maxMinutes) || /\b(short|quick|tonight|under)\b/.test(lower);
  const wantFavorites = /\b(favorite|favourite|best|top|highest|rated)\b/.test(lower);

  const scored = items.map((item) => {
    let score = 0;
    const titleNorm = normalizeTitle(item.title);
    const titleLower = item.title.toLowerCase();
    const genresLower = item.genres.map((g) => g.toLowerCase());
    const tagsLower = item.tags.map((t) => t.toLowerCase());
    const overviewLower = (item.overview ?? "").toLowerCase();

    for (const term of terms) {
      if (titleLower === term || (term.length >= 4 && titleNorm === term)) {
        score += 24;
      } else if (titleLower.includes(term)) {
        score += 12;
      }
      if (genresLower.some((g) => g.includes(term))) {
        score += 8;
      }
      if (tagsLower.some((t) => t.includes(term))) {
        score += 5;
      }
      if (overviewLower.includes(term)) {
        score += 2;
      }
    }

    const canonicalType = item.mediaType === "book" ? "novel" : item.mediaType;
    if (typeHints.has(canonicalType)) score += 6;
    if (statusHints.has(item.status)) score += 5;

    if (wantShort) {
      const estHours = estimateItemHours(item);
      if (parsed.maxMinutes && estHours * 60 <= parsed.maxMinutes) {
        score += 6;
      } else if (estHours > 0 && estHours <= 4) {
        score += 4;
      }
    }

    if (wantFavorites) {
      if (item.isFavorite) score += 5;
      if (typeof item.rating === "number") score += item.rating * 0.4;
    }

    // Gentle baseline signal so broad queries still favor active, loved, recent items.
    if (item.status === "in_progress") score += 2;
    if (item.isFavorite) score += 1.5;
    if (typeof item.rating === "number") score += item.rating * 0.15;

    const updatedMs = new Date(item.updatedAt).getTime();
    return { item, score, updatedMs: Number.isFinite(updatedMs) ? updatedMs : 0 };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.updatedMs !== a.updatedMs) return b.updatedMs - a.updatedMs;
    return a.item.title.localeCompare(b.item.title);
  });

  return scored.slice(0, safeLimit).map((s) => s.item);
}

export function formatAssistantContextLine(item: DiscoveryItem): string {
  const progress =
    item.mediaType === "anime" || item.mediaType === "tv"
      ? `ep:${item.watchedEpisodes ?? 0}/${item.totalEpisodes ?? "?"}`
      : item.mediaType === "manga" || item.mediaType === "novel" || item.mediaType === "book"
        ? `ch:${item.readChapters ?? 0}/${item.totalChapters ?? "?"}`
        : item.mediaType === "game"
          ? `hrs:${item.hoursPlayed ?? 0}`
          : "";
  const parts = [
    item.mediaType,
    item.status,
    `rating:${item.rating ?? "n/a"}`,
    ...(progress ? [progress] : []),
    ...(item.isFavorite ? ["fav"] : []),
    ...(item.genres.length ? [`genres:${item.genres.slice(0, 3).join("/")}`] : []),
    ...(item.tags.length ? [`tags:${item.tags.slice(0, 3).join("/")}`] : []),
  ];
  return `- ${item.title} (${parts.join(", ")})`;
}

export function answerLibraryQuery(query: string, items: DiscoveryItem[]): AssistantAnswer {
  const q = query.trim();
  const lower = q.toLowerCase();

  // Duplicate check
  if (/duplicate|same title|clean up/.test(lower)) {
    const dupes = findDuplicateCandidates(items);
    if (dupes.length === 0) {
      return {
        mode: "local_rules",
        reply: "Your library looks clean — no duplicate titles detected inside the same category.",
        matches: [],
      };
    }
    return {
      mode: "local_rules",
      reply: `Found ${dupes.length} potential duplicate pair(s) sharing the same normalized title and category.`,
      matches: dupes.slice(0, 10).map((d) => ({
        id: d.a,
        title: d.title,
        mediaType: d.mediaType,
        reason: "Possible duplicate entry",
      })),
    };
  }

  // Genre trend check
  if (/what genres|enjoying recently|taste|favourite genre|favorite genre/.test(lower)) {
    const recent = items
      .slice()
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 25);
    const counts = new Map<string, number>();
    for (const item of recent) {
      for (const g of item.genres) {
        const k = genreKey(g);
        if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const summary = top.map(([g, c]) => `${g} (${c})`).join(", ");
    return {
      mode: "local_rules",
      reply: summary
        ? `Across your recent activity, your top genres are: ${summary}.`
        : "Add genres or more titles to reveal your recent genre trends.",
      matches: [],
    };
  }

  // Progress / "where did I leave off"
  const leaveOffMatch = lower.match(/(?:left|leave)\s+off\s+(?:in|on)?\s*(.+)|(?:progress|where am i)\s+(?:in|on)?\s*(.+)/);
  if (leaveOffMatch) {
    const rawTarget = (leaveOffMatch[1] ?? leaveOffMatch[2] ?? "").replace(/[?!.]+$/, "");
    const needle = normalizeTitle(rawTarget);
    const found = items.find((i) => normalizeTitle(i.title).includes(needle) || needle.includes(normalizeTitle(i.title)));
    if (found) {
      const progress =
        found.mediaType === "anime" || found.mediaType === "tv"
          ? `Episode ${found.watchedEpisodes ?? 0}${found.totalEpisodes ? ` of ${found.totalEpisodes}` : ""}`
          : found.mediaType === "manga" || found.mediaType === "novel"
            ? `Chapter ${found.readChapters ?? 0}${found.totalChapters ? ` of ${found.totalChapters}` : ""}`
            : found.mediaType === "game"
              ? `${found.hoursPlayed ?? 0} hours played`
              : `Status: ${found.status.replace(/_/g, " ")}`;
      return {
        mode: "local_rules",
        reply: `You're on ${progress} in ${found.title} (${found.status.replace(/_/g, " ")}).`,
        matches: [{ id: found.id, title: found.title, mediaType: found.mediaType, reason: progress }],
      };
    }
  }

  // "under N episodes"
  const epMatch = lower.match(/under\s+(\d+)\s*episodes?/);
  if (epMatch) {
    const maxEp = Number(epMatch[1]);
    const wantBacklog = /backlog|unstarted|plan/.test(lower);
    const hits = items.filter(
      (i) =>
        (i.mediaType === "anime" || i.mediaType === "tv" || !lower.includes("anime")) &&
        (!lower.includes("anime") || i.mediaType === "anime") &&
        typeof i.totalEpisodes === "number" &&
        i.totalEpisodes > 0 &&
        i.totalEpisodes <= maxEp &&
        (!wantBacklog || i.status === "plan_to_consume")
    );
    return {
      mode: "local_rules",
      reply: hits.length
        ? `Found ${hits.length} title(s) under ${maxEp} episodes.`
        : `No matching titles found under ${maxEp} episodes.`,
      matches: hits.slice(0, 10).map((i) => ({
        id: i.id,
        title: i.title,
        mediaType: i.mediaType,
        reason: `${i.totalEpisodes} episodes`,
      })),
    };
  }

  // Suggest collection from highest-rated genre
  if (/create a collection|collection of/.test(lower)) {
    const parsed = parseMoodTimeQuery(q);
    const targetGenre = parsed.moodKeywords[0];
    const pool = items
      .filter((i) => (i.rating ?? 0) >= 8)
      .filter((i) => !targetGenre || i.genres.some((g) => g.toLowerCase().includes(targetGenre)))
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
      .slice(0, 20);
    return {
      mode: "local_rules",
      reply: pool.length
        ? `I assembled ${pool.length} highest-rated match(es) you can save as a collection.`
        : "No highly rated matches found yet for that collection prompt.",
      matches: pool.slice(0, 8).map((i) => ({
        id: i.id,
        title: i.title,
        mediaType: i.mediaType,
        reason: `Rated ${i.rating}/10`,
      })),
      suggestedCollection: pool.length
        ? { name: targetGenre ? `Top ${targetGenre}` : "Highest Rated Picks", ids: pool.map((i) => i.id) }
        : null,
    };
  }

  // Default: mood/time discovery recommendation
  const parsed = parseMoodTimeQuery(q);
  const picks = runDiscoveryMode(
    items,
    parsed.maxMinutes ? "short_and_worth_it" : "finish_backlog",
    { query: q, maxMinutes: parsed.maxMinutes, limit: 6 }
  );
  if (picks.length > 0) {
    return {
      mode: "local_rules",
      reply: `Top local picks from your library${parsed.maxMinutes ? ` (under ~${Math.round(parsed.maxMinutes / 60 * 10) / 10}h)` : ""}:`,
      matches: picks
        .filter((p): p is typeof p & { id: string } => Boolean(p.id))
        .map((p) => ({
          id: p.id,
          title: p.title,
          mediaType: p.mediaType,
          reason: `${p.reason} · ~${estimateItemHours(items.find((i) => i.id === p.id) ?? { mediaType: p.mediaType, totalEpisodes: null, watchedEpisodes: 0, totalChapters: null, readChapters: 0, hoursPlayed: 0 })}h`,
        })),
    };
  }

  return {
    mode: "local_rules",
    reply: "Try asking: \"What should I watch tonight?\", \"Which anime in my backlog are under 12 episodes?\", \"What genres have I been enjoying recently?\", or \"Check for duplicates\".",
    matches: [],
  };
}
