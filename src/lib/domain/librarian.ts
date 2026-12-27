/**
 * Pure Domain: MLocker v5.0 AI Media Librarian — History-Aware Query Engine
 *
 * Grounds multi-turn assistant replies in Title-Unit-Event history (`repeatCount`,
 * `unitCount`, `eventCount`, latest note) and supports deterministic offline
 * fallback answers with exact Kotlin parity (`LibrarianEngine.kt`).
 *
 * Never calls external servers. Ollama remains strictly loopback-only in `/api/assistant`.
 */

export type LibrarianIntent = "rewatches" | "recap" | "why_watch" | "active" | "completed" | "general";

export interface LibrarianTurn {
  role: "user" | "assistant";
  content: string;
}

export interface LibrarianItem {
  id: string;
  title: string;
  mediaType: string;
  status: string;
  rating: number | null;
  isFavorite: boolean;
  genres: string[];
  tags: string[];
  watchedEpisodes: number;
  totalEpisodes: number | null;
  readChapters: number;
  totalChapters: number | null;
  hoursPlayed: number;
  repeatCount: number;
  unitCount: number;
  eventCount: number;
  lastNote: string | null;
}

export interface LibrarianAnswer {
  intent: LibrarianIntent;
  reply: string;
  matches: { id: string; title: string; mediaType: string; reason: string }[];
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function detectLibrarianIntent(query: string): LibrarianIntent {
  const lower = query.toLowerCase().trim();
  if (/\b(rewatch|rewatched|reread|replay|replayed|repeat|cycles?)\b/.test(lower)) {
    return "rewatches";
  }
  if (/\b(recap|summary|progress|where did i leave|left off|so far)\b/.test(lower)) {
    return "recap";
  }
  if (/\b(why should i|should i watch|should i read|should i play|sell me on|pitch)\b/.test(lower)) {
    return "why_watch";
  }
  if (/\b(currently|in progress|active|watching right now|playing right now|reading right now)\b/.test(lower)) {
    return "active";
  }
  if (/\b(finished|completed recently|what did i finish)\b/.test(lower)) {
    return "completed";
  }
  return "general";
}

function formatProgress(item: LibrarianItem): string {
  if (item.mediaType === "anime" || item.mediaType === "tv") {
    return `Ep ${item.watchedEpisodes}${item.totalEpisodes ? `/${item.totalEpisodes}` : ""}`;
  }
  if (item.mediaType === "manga" || item.mediaType === "novel" || item.mediaType === "book") {
    return `Ch ${item.readChapters}${item.totalChapters ? `/${item.totalChapters}` : ""}`;
  }
  if (item.mediaType === "game") {
    return `${item.hoursPlayed}h played`;
  }
  return item.status.replace(/_/g, " ");
}

function findMentionedItem(query: string, items: readonly LibrarianItem[]): LibrarianItem | null {
  const qNorm = norm(query);
  if (!qNorm) return null;
  let best: { item: LibrarianItem; len: number } | null = null;
  for (const item of items) {
    const tNorm = norm(item.title);
    if (tNorm.length >= 2 && qNorm.includes(tNorm)) {
      if (!best || tNorm.length > best.len) {
        best = { item, len: tNorm.length };
      }
    }
  }
  return best?.item ?? null;
}

export function formatLibrarianHistoryLine(item: LibrarianItem): string {
  const bits = [
    item.mediaType,
    item.status,
    formatProgress(item),
    item.rating != null ? `rating:${item.rating}/10` : null,
    item.repeatCount > 0 ? `repeats:${item.repeatCount}` : null,
    item.unitCount > 0 ? `units:${item.unitCount}` : null,
    item.eventCount > 0 ? `events:${item.eventCount}` : null,
    item.genres.length > 0 ? `genres:${item.genres.slice(0, 3).join("/")}` : null,
    item.lastNote ? `note:"${item.lastNote.slice(0, 120)}"` : null,
  ].filter(Boolean);
  return `- ${item.title} (${bits.join(", ")})`;
}

export function answerLibrarianQuery(query: string, items: readonly LibrarianItem[]): LibrarianAnswer {
  const intent = detectLibrarianIntent(query);

  if (intent === "rewatches") {
    const repeated = items
      .filter((i) => i.repeatCount > 0)
      .sort((a, b) => b.repeatCount - a.repeatCount || (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title));
    if (repeated.length === 0) {
      return {
        intent,
        reply: "You haven't logged any rewatches, rereads, or replays yet. Start a repeat cycle from any title's detail page.",
        matches: [],
      };
    }
    return {
      intent,
      reply: `You have repeat history on ${repeated.length} title(s), led by ${repeated[0].title} (×${repeated[0].repeatCount + 1}).`,
      matches: repeated.slice(0, 10).map((i) => ({
        id: i.id,
        title: i.title,
        mediaType: i.mediaType,
        reason: `×${i.repeatCount + 1} cycles${i.rating != null ? ` · ${i.rating}/10` : ""}`,
      })),
    };
  }

  if (intent === "recap") {
    const target = findMentionedItem(query, items);
    if (target) {
      const notePart = target.lastNote ? ` Latest note: "${target.lastNote}".` : "";
      const repeatPart = target.repeatCount > 0 ? ` Repeat cycles logged: ×${target.repeatCount + 1}.` : "";
      return {
        intent,
        reply: `${target.title}: ${formatProgress(target)} (${target.status.replace(/_/g, " ")}), ${target.eventCount} event(s) across ${target.unitCount} tracked unit(s).${repeatPart}${notePart}`,
        matches: [{ id: target.id, title: target.title, mediaType: target.mediaType, reason: formatProgress(target) }],
      };
    }
    const active = items.filter((i) => i.status === "in_progress").slice(0, 8);
    return {
      intent,
      reply: active.length
        ? `You currently have ${active.length} active title(s) in progress.`
        : "No titles are currently marked In Progress.",
      matches: active.map((i) => ({
        id: i.id,
        title: i.title,
        mediaType: i.mediaType,
        reason: `${formatProgress(i)}${i.lastNote ? ` · ${i.lastNote}` : ""}`,
      })),
    };
  }

  if (intent === "why_watch") {
    const target = findMentionedItem(query, items);
    if (target) {
      const favGenres = new Map<string, number>();
      for (const i of items) {
        if (!i.isFavorite && (i.rating ?? 0) < 8) continue;
        for (const g of i.genres) {
          const k = g.toLowerCase().trim();
          favGenres.set(k, (favGenres.get(k) ?? 0) + 1);
        }
      }
      const overlaps = target.genres.filter((g) => favGenres.has(g.toLowerCase().trim()));
      const reason = overlaps.length > 0
        ? `Matches your favourite genres: ${overlaps.slice(0, 3).join(", ")}`
        : target.genres.length > 0
          ? `Broadens your shelf with ${target.genres.slice(0, 3).join(", ")}`
          : "Queued in your personal archive";
      return {
        intent,
        reply: `Why pick ${target.title}? ${reason}. Current status: ${target.status.replace(/_/g, " ")}.`,
        matches: [{ id: target.id, title: target.title, mediaType: target.mediaType, reason }],
      };
    }
    const topPlan = items
      .filter((i) => i.status === "plan_to_consume")
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title))
      .slice(0, 5);
    return {
      intent,
      reply: topPlan.length
        ? `Start with ${topPlan[0].title} from your backlog.`
        : "Add titles to your backlog and ask \"Why should I watch <title>?\".",
      matches: topPlan.map((i) => ({ id: i.id, title: i.title, mediaType: i.mediaType, reason: i.genres.slice(0, 2).join(", ") || "Planned" })),
    };
  }

  if (intent === "active") {
    const active = items.filter((i) => i.status === "in_progress");
    return {
      intent,
      reply: active.length
        ? `Currently active: ${active.map((i) => i.title).slice(0, 5).join(", ")}.`
        : "Nothing is marked In Progress right now.",
      matches: active.slice(0, 10).map((i) => ({
        id: i.id,
        title: i.title,
        mediaType: i.mediaType,
        reason: formatProgress(i),
      })),
    };
  }

  if (intent === "completed") {
    const done = items.filter((i) => i.status === "completed");
    return {
      intent,
      reply: done.length
        ? `You've completed ${done.length} title(s) in your archive.`
        : "No completed titles recorded yet.",
      matches: done.slice(0, 10).map((i) => ({
        id: i.id,
        title: i.title,
        mediaType: i.mediaType,
        reason: i.rating != null ? `Rated ${i.rating}/10` : "Completed",
      })),
    };
  }

  return {
    intent: "general",
    reply: `Your library tracks ${items.length} title(s). Ask about rewatches, progress recaps, active titles, or "Why should I watch <title>?".`,
    matches: [],
  };
}

export function trimConversationHistory(turns: readonly LibrarianTurn[] | undefined, maxTurns = 6): LibrarianTurn[] {
  if (!Array.isArray(turns)) return [];
  return turns
    .filter((t) => (t.role === "user" || t.role === "assistant") && t.content.trim().length > 0)
    .slice(-maxTurns)
    .map((t) => ({ role: t.role, content: t.content.trim().slice(0, 600) }));
}
