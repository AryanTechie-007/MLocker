export type MediaType = "movie" | "tv" | "anime" | "manga" | "game" | "novel";

export type MediaStatus =
  | "plan_to_consume"
  | "in_progress"
  | "completed"
  | "on_hold"
  | "dropped";

export type ExternalSource =
  | "tmdb"
  | "steam"
  | "crunchyroll"
  | "kitsu"
  | "anilist"
  | "jikan"
  | "itunes"
  | "tvmaze"
  | "openlibrary"
  | "wikipedia"
  | "manual";

export interface WatchProvider {
  name: string;
  logoUrl?: string;
  url?: string;
  type?: "stream" | "rent" | "buy";
}

export interface MediaSearchResult {
  externalId: string;
  externalSource: ExternalSource;
  mediaType: MediaType;
  title: string;
  posterUrl: string | null;
  year: number | null;
  genres: string[];
  overview: string;
  externalRating: number | null;
  totalEpisodes?: number;
  totalChapters?: number;
  watchProviders?: WatchProvider[];
  /** Author for books; lets editions of the same book from different sources merge. */
  creator?: string | null;
  /** 0–1 notability hint from the source's own ranking (used to order equal matches). */
  popularity?: number;
}

export interface MediaSourceItem {
  id: string;
  userMediaId: string;
  name: string;
  url: string;
  normalizedDomain: string;
  sourceType: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserMediaItem {
  id: string;
  userId: string;
  mediaType: MediaType;
  externalId: string | null;
  externalSource: ExternalSource | string | null;
  title: string;
  posterUrl: string | null;
  year: number | null;
  genres: string | null;
  overview: string | null;
  status: MediaStatus;
  rating: number | null;
  review: string | null;
  isFavorite: boolean;
  totalEpisodes: number | null;
  watchedEpisodes: number | null;
  totalChapters: number | null;
  readChapters: number | null;
  hoursPlayed: number | null;
  repeatCount?: number;
  lastActivityAt?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  tags?: string | null;
  createdAt: string;
  updatedAt: string;
  sources?: MediaSourceItem[];
  collectionItems?: {
    id: string;
    collectionId: string;
    collection?: Collection;
  }[];
}

export interface CollectionItem {
  id: string;
  collectionId: string;
  userMediaId: string;
  order: number;
  createdAt: string;
  userMedia: UserMediaItem;
}

export interface Collection {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  coverUrl: string | null;
  createdAt: string;
  updatedAt: string;
  items?: CollectionItem[];
}

export interface StatsResponse {
  totalTracked: number;
  favoriteCount: number;
  averageRating: string;
  totalHoursPlayed: number;
  totalEpisodesWatched: number;
  totalChaptersRead: number;
  mediaTypeCounts: Record<MediaType, number>;
  statusCounts: Record<MediaStatus, number>;
  statusByType: Record<MediaType, Record<MediaStatus, number>>;
  mediaTypeChartData: { type: string; name: string; count: number }[];
  ratingChartData: { score: string; count: number }[];
  topGenres: { name: string; count: number }[];
  topRated: UserMediaItem[];
}

export interface ActivitySessionItem {
  id: string;
  userId: string;
  userMediaId: string;
  sourceId: string | null;
  startedAt: string;
  endedAt: string | null;
  lastHeartbeatAt: string | null;
  activeSeconds: number;
  lastSequenceNumber: number;
  sourceType: string;
  isManual: boolean;
  status: string;
  closeReason: string | null;
  notes: string | null;
  progressStart: number | null;
  progressEnd: number | null;
  createdAt: string;
  updatedAt: string;
  source?: MediaSourceItem | null;
}

export interface MediaProviderRefItem {
  id: string;
  userId: string;
  userMediaId: string;
  provider: string;
  externalId: string;
  url: string | null;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediaUnitItem {
  id: string;
  userId: string;
  userMediaId: string;
  unitKey: string;
  kind: "season" | "episode" | "volume" | "chapter" | "part" | "milestone" | "movie";
  number: number;
  parentUnitId: string | null;
  name: string | null;
  releaseDate: string | null;
  durationMinutes: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface MediaEventItem {
  id: string;
  userId: string;
  userMediaId: string;
  unitId: string | null;
  type: "completed" | "progressed" | "rated" | "started" | "restarted" | "dropped" | "uncompleted" | "note";
  cycle: number;
  rating: number | null;
  progressValue: number | null;
  note: string | null;
  occurredAt: string;
  originDeviceId: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface TitleHistoryResponse {
  providerRefs: MediaProviderRefItem[];
  units: MediaUnitItem[];
  events: MediaEventItem[];
  summary: {
    trackableUnitCount: number;
    completedUniqueCount: number;
    totalCompletionEvents: number;
    repeatCount: number;
    latestCycle: number;
    lastActivityAtMs: number | null;
    completionPercent: number;
    averageUnitRating: number | null;
    unitRatings: Record<string, number>;
  };
}
