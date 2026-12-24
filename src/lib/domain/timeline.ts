/**
 * Pure Domain: Universal Media Timeline (chronological entertainment diary).
 */

export type TimelineEventKind =
  | "started"
  | "completed"
  | "rewatch"
  | "rating"
  | "journal"
  | "session"
  | "milestone"
  | "review";

export interface TimelineEvent {
  id: string;
  kind: TimelineEventKind;
  at: string; // ISO
  mediaId?: string;
  mediaTitle: string;
  mediaType?: string;
  posterUrl?: string | null;
  headline: string;
  detail?: string | null;
  rating?: number | null;
  isSpoiler?: boolean;
  activeSeconds?: number;
}

export interface TimelineInput {
  media: {
    id: string;
    title: string;
    mediaType: string;
    posterUrl: string | null;
    status: string;
    rating: number | null;
    review: string | null;
    startDate: Date | string | null;
    endDate: Date | string | null;
    createdAt: Date | string;
  }[];
  ratingHistory: {
    id: string;
    userMediaId: string;
    rating: number | null;
    review: string | null;
    isRewatch: boolean;
    note: string | null;
    recordedAt: Date | string;
  }[];
  journalEntries: {
    id: string;
    userMediaId: string;
    entryType: string;
    unitLabel: string | null;
    title: string | null;
    body: string;
    isSpoiler: boolean;
    createdAt: Date | string;
  }[];
  sessions: {
    id: string;
    userMediaId: string;
    startedAt: Date | string;
    activeSeconds: number;
    status: string;
    isPrivate?: boolean;
    notes: string | null;
  }[];
}

function toIso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const parsed = d instanceof Date ? d : new Date(d);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function buildUniversalTimeline(input: TimelineInput, limit = 120): TimelineEvent[] {
  const byId = new Map(input.media.map((m) => [m.id, m]));
  const events: TimelineEvent[] = [];

  for (const m of input.media) {
    const startIso = toIso(m.startDate ?? m.createdAt);
    if (startIso) {
      events.push({
        id: `start-${m.id}`,
        kind: "started",
        at: startIso,
        mediaId: m.id,
        mediaTitle: m.title,
        mediaType: m.mediaType,
        posterUrl: m.posterUrl,
        headline: m.status === "plan_to_consume" ? `Added ${m.title}` : `Started ${m.title}`,
        rating: m.status === "completed" ? null : m.rating,
      });
    }
    if (m.status === "completed") {
      const endIso = toIso(m.endDate ?? m.createdAt);
      if (endIso) {
        events.push({
          id: `done-${m.id}`,
          kind: "completed",
          at: endIso,
          mediaId: m.id,
          mediaTitle: m.title,
          mediaType: m.mediaType,
          posterUrl: m.posterUrl,
          headline: `Completed ${m.title}`,
          rating: m.rating,
          detail: m.review ? m.review.slice(0, 180) : null,
        });
      }
    }
  }

  for (const r of input.ratingHistory) {
    const m = byId.get(r.userMediaId);
    const at = toIso(r.recordedAt);
    if (!m || !at) continue;
    events.push({
      id: `rate-${r.id}`,
      kind: r.isRewatch ? "rewatch" : "rating",
      at,
      mediaId: m.id,
      mediaTitle: m.title,
      mediaType: m.mediaType,
      posterUrl: m.posterUrl,
      headline: r.isRewatch ? `Rewatched ${m.title}` : `Rated ${m.title}`,
      rating: r.rating,
      detail: r.note ?? r.review ?? null,
    });
  }

  for (const j of input.journalEntries) {
    const m = byId.get(j.userMediaId);
    const at = toIso(j.createdAt);
    if (!m || !at) continue;
    const kind: TimelineEventKind =
      j.entryType === "milestone"
        ? "milestone"
        : j.entryType === "rewatch"
          ? "rewatch"
          : j.entryType === "review"
            ? "review"
            : "journal";
    events.push({
      id: `jrn-${j.id}`,
      kind,
      at,
      mediaId: m.id,
      mediaTitle: m.title,
      mediaType: m.mediaType,
      posterUrl: m.posterUrl,
      headline: j.title || `${j.entryType.toUpperCase()}${j.unitLabel ? ` · ${j.unitLabel}` : ""} — ${m.title}`,
      detail: j.body.slice(0, 220),
      isSpoiler: j.isSpoiler,
    });
  }

  for (const s of input.sessions) {
    if (s.isPrivate || s.status === "active" || s.status === "paused" || s.activeSeconds < 60) continue;
    const m = byId.get(s.userMediaId);
    const at = toIso(s.startedAt);
    if (!m || !at) continue;
    const mins = Math.round(s.activeSeconds / 60);
    events.push({
      id: `ses-${s.id}`,
      kind: "session",
      at,
      mediaId: m.id,
      mediaTitle: m.title,
      mediaType: m.mediaType,
      posterUrl: m.posterUrl,
      headline: `Tracked ${mins}m on ${m.title}`,
      detail: s.notes,
      activeSeconds: s.activeSeconds,
    });
  }

  return events
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

export function groupTimelineByMonth(events: TimelineEvent[]): { month: string; events: TimelineEvent[] }[] {
  const map = new Map<string, TimelineEvent[]>();
  for (const ev of events) {
    const d = new Date(ev.at);
    const key = Number.isNaN(d.getTime())
      ? "Unknown"
      : d.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    const list = map.get(key) ?? [];
    list.push(ev);
    map.set(key, list);
  }
  return [...map.entries()].map(([month, list]) => ({ month, events: list }));
}
