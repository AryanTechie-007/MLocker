import type { MediaType, UserMediaItem, WatchProvider } from "@/lib/types";

export const CATEGORY_LABELS: Record<MediaType, string> = {
  movie: "Movie",
  tv: "TV Show",
  anime: "Anime",
  manga: "Manga",
  game: "Game",
  novel: "Book",
};

export const CATEGORY_PLURAL_LABELS: Record<MediaType | "all", string> = {
  all: "All",
  movie: "Movies",
  tv: "TV Shows",
  anime: "Anime",
  manga: "Manga",
  game: "Games",
  novel: "Books",
};

export const STATUS_LABELS: Record<string, string> = {
  plan_to_consume: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
  on_hold: "On Hold",
  dropped: "Dropped",
};

export function normalizeMediaType(type: string | undefined | null): MediaType {
  if (!type || type === "book") return "novel";
  if (
    type === "movie" ||
    type === "tv" ||
    type === "anime" ||
    type === "manga" ||
    type === "game" ||
    type === "novel"
  ) {
    return type;
  }
  return "movie";
}

export function getMediaTypeLabel(type: string | undefined | null): string {
  const normalized = normalizeMediaType(type);
  return CATEGORY_LABELS[normalized];
}

export function getStatusLabel(status: string | undefined | null, mediaType?: string): string {
  if (mediaType === "movie" && status === "completed") {
    return "Watched";
  }
  return STATUS_LABELS[status || "plan_to_consume"] || "Planned";
}

export interface ProgressInfo {
  text: string;
  percent: number | null;
  hasProgress: boolean;
}

/**
 * Computes human-readable progress text and completion percentage (when bounded)
 * strictly from stored database fields.
 */
export function getMediaProgress(item: UserMediaItem): ProgressInfo {
  const type = normalizeMediaType(item.mediaType);

  if (type === "game") {
    if (item.hoursPlayed !== null && item.hoursPlayed !== undefined && item.hoursPlayed > 0) {
      return {
        text: `${item.hoursPlayed}h`,
        percent: null,
        hasProgress: true,
      };
    }
    return { text: "", percent: null, hasProgress: false };
  }

  if (type === "anime" || type === "tv") {
    const watched = item.watchedEpisodes ?? 0;
    const total = item.totalEpisodes ?? null;
    if (total && total > 0) {
      const percent = Math.min(100, Math.max(0, Math.round((watched / total) * 100)));
      return {
        text: `Ep ${watched}/${total}`,
        percent,
        hasProgress: true,
      };
    }
    if (watched > 0) {
      return {
        text: `Ep ${watched}`,
        percent: null,
        hasProgress: true,
      };
    }
    return { text: "", percent: null, hasProgress: false };
  }

  if (type === "manga") {
    const read = item.readChapters ?? 0;
    const total = item.totalChapters ?? null;
    if (total && total > 0) {
      const percent = Math.min(100, Math.max(0, Math.round((read / total) * 100)));
      return {
        text: `Ch. ${read}/${total}`,
        percent,
        hasProgress: true,
      };
    }
    if (read > 0) {
      return {
        text: `Ch. ${read}`,
        percent: null,
        hasProgress: true,
      };
    }
    return { text: "", percent: null, hasProgress: false };
  }

  // Books/Novels: no chapters section — progress is completion
  if (type === "novel") {
    if (item.status === "completed") {
      return { text: "Finished", percent: 100, hasProgress: false };
    }
    return { text: "", percent: null, hasProgress: false };
  }

  // Movies: progress is binary completion
  if (item.status === "completed") {
    return { text: "Watched", percent: 100, hasProgress: false };
  }
  return { text: "", percent: null, hasProgress: false };
}

/**
 * Produces one concise, truthful metadata line for MediaCard.
 * Never fabricates missing episode/chapter counts or ratings.
 */
export function formatMediaCardMeta(item: UserMediaItem): string {
  const type = normalizeMediaType(item.mediaType);
  const progress = getMediaProgress(item);
  const parts: string[] = [];

  if (type === "movie") {
    if (item.year) parts.push(String(item.year));
    parts.push(getStatusLabel(item.status, type));
  } else if (type === "game") {
    parts.push(getStatusLabel(item.status, type));
    if (progress.text) parts.push(progress.text);
  } else {
    if (progress.text) {
      parts.push(progress.text);
    } else {
      if (item.year) parts.push(String(item.year));
      parts.push(getStatusLabel(item.status, type));
    }
  }

  if (item.rating !== null && item.rating !== undefined && item.rating > 0) {
    parts.push(`★ ${item.rating}`);
  }

  return parts.join(" · ");
}

/**
 * Computes the quick-increment payload (+1 Ep / +1 Ch / +1h) when supported for a media item.
 * Returns null for movies (which do not use numeric unit steppers).
 */
export function getQuickIncrementSpec(item: UserMediaItem): {
  label: string;
  title: string;
  patch: Partial<UserMediaItem>;
  message: string;
} | null {
  const type = normalizeMediaType(item.mediaType);

  if (type === "anime" || type === "tv") {
    const nextEp = (item.watchedEpisodes || 0) + 1;
    const completed = Boolean(item.totalEpisodes && nextEp >= item.totalEpisodes);
    return {
      label: "+1 Ep",
      title: `Increment watched episodes to ${nextEp}`,
      patch: {
        watchedEpisodes: nextEp,
        ...(completed ? { status: "completed" } : {}),
      },
      message: completed
        ? `Completed ${item.title}`
        : `Ep ${nextEp}${item.totalEpisodes ? `/${item.totalEpisodes}` : ""} logged for ${item.title}`,
    };
  }

  if (type === "manga") {
    const nextCh = (item.readChapters || 0) + 1;
    const completed = Boolean(item.totalChapters && nextCh >= item.totalChapters);
    return {
      label: "+1 Ch",
      title: `Increment read chapters to ${nextCh}`,
      patch: {
        readChapters: nextCh,
        ...(completed ? { status: "completed" } : {}),
      },
      message: completed
        ? `Completed ${item.title}`
        : `Ch. ${nextCh}${item.totalChapters ? `/${item.totalChapters}` : ""} logged for ${item.title}`,
    };
  }

  if (type === "game") {
    const nextHours = Math.round(((item.hoursPlayed || 0) + 1) * 10) / 10;
    return {
      label: "+1h",
      title: `Add 1 hour played (to ${nextHours}h)`,
      patch: { hoursPlayed: nextHours },
      message: `Logged +1h for ${item.title} (${nextHours}h total)`,
    };
  }

  return null;
}

/**
 * Extracts only actually stored provider tags from an item.
 * Never fabricates or assumes providers (e.g. Crunchyroll/Steam) when none are saved.
 */
export function extractStoredProviders(item: Pick<UserMediaItem, "tags">): WatchProvider[] {
  if (!item.tags) return [];

  try {
    const parsed = JSON.parse(item.tags);
    if (Array.isArray(parsed)) {
      return parsed
        .map((entry) =>
          typeof entry === "string" ? { name: entry.trim() } : entry
        )
        .filter((p): p is WatchProvider => Boolean(p && typeof p.name === "string" && p.name.trim()));
    }
  } catch {
    return item.tags
      .split(",")
      .map((s) => ({ name: s.trim() }))
      .filter((p) => Boolean(p.name));
  }

  return [];
}

/**
 * Parses JSON or comma-separated genre string into clean string array.
 */
export function parseGenres(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((g) => String(g).trim()).filter(Boolean);
    }
  } catch {
    return raw
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean);
  }
  return [];
}
