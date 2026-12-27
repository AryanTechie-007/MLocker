import { z } from "zod";
import {
  SOURCE_TYPES,
  type SourceType,
  isValidSourceUrl,
} from "./source-domain";

/**
 * Pure Domain Validation Schemas
 * Zero framework / Next.js / Electron imports.
 * Enforces strict typing, numeric bounds, URL protocols, and enum validation.
 */

export const MEDIA_TYPES = [
  "movie",
  "tv",
  "anime",
  "manga",
  "game",
  "novel",
] as const;

export const MEDIA_STATUSES = [
  "plan_to_consume",
  "in_progress",
  "completed",
  "on_hold",
  "dropped",
] as const;

export const CanonicalMediaTypeEnum = z.enum(MEDIA_TYPES);

/**
 * Validates media categories and normalizes the API-boundary alias "book" to canonical "novel".
 */
export const MediaTypeEnum = z
  .enum([...MEDIA_TYPES, "book"] as const)
  .transform((val) => (val === "book" ? "novel" : val) as (typeof MEDIA_TYPES)[number]);

export const MediaStatusEnum = z.enum(MEDIA_STATUSES);

export const SafeIdSchema = z
  .string()
  .trim()
  .min(1, "ID cannot be empty")
  .max(128, "ID exceeds maximum length");

export const SafeUrlSchema = z
  .string()
  .trim()
  .url("Invalid URL format")
  .max(2000, "URL exceeds maximum length")
  .refine(
    (url) => url.startsWith("http://") || url.startsWith("https://"),
    { message: "Only http:// and https:// URLs are permitted" }
  );

export const OptionalSafeUrlSchema = z
  .union([SafeUrlSchema, z.literal("")])
  .optional()
  .nullable();

export const UsernameSchema = z
  .string()
  .trim()
  .min(3, "Username must be at least 3 characters")
  .max(32, "Username must be under 32 characters")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9]$/, "Username can only use letters (A–Z, a–z), numbers, dots, underscores, and hyphens (no spaces or @)");

export const OptionalUsernameSchema = z
  .union([UsernameSchema, z.literal(""), z.null()])
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

// Registration (username-only in UI; email stays optional for backward compatibility)
export const RegisterUserSchema = z
  .object({
    name: z.string().trim().max(100, "Name must be under 100 characters").optional().nullable(),
    username: OptionalUsernameSchema,
    email: z.string().trim().email("Valid email required").max(255).optional().nullable(),
    password: z.string().min(6, "Password must be at least 6 characters").max(128),
  })
  .refine((data) => Boolean(data.username || data.email), {
    message: "Username is required",
    path: ["username"],
  });

export const UpdateUsernameSchema = z.object({
  username: OptionalUsernameSchema,
});

export const UpdateAccountSchema = z
  .object({
    username: OptionalUsernameSchema,
    currentPassword: z.string().min(1, "Current password is required").max(128).optional(),
    newPassword: z.string().min(6, "New password must be at least 6 characters").max(128).optional(),
  })
  .refine((d) => !d.newPassword || Boolean(d.currentPassword), {
    message: "Current password is required to set a new password",
    path: ["currentPassword"],
  });

// Media creation
export const CreateMediaSchema = z.object({
  mediaType: MediaTypeEnum,
  title: z.string().trim().min(1, "Title is required").max(500),
  externalId: z.union([z.string().trim().max(255), z.number().transform(String)]).optional().nullable(),
  externalSource: z.string().trim().max(100).optional().nullable(),
  posterUrl: OptionalSafeUrlSchema,
  year: z.coerce.number().int().min(1800).max(2200).optional().nullable(),
  genres: z.union([z.array(z.string().trim().max(100)), z.string()]).optional().nullable(),
  overview: z.string().max(10000).optional().nullable(),
  status: MediaStatusEnum.optional().default("plan_to_consume"),
  rating: z.coerce.number().min(0, "Rating cannot be negative").max(10, "Rating cannot exceed 10").optional().nullable(),
  review: z.string().max(10000).optional().nullable(),
  isFavorite: z.boolean().optional().default(false),
  totalEpisodes: z.coerce.number().int().min(0).max(100000).optional().nullable(),
  watchedEpisodes: z.coerce.number().int().min(0).max(100000).optional().default(0),
  totalChapters: z.coerce.number().int().min(0).max(100000).optional().nullable(),
  readChapters: z.coerce.number().int().min(0).max(100000).optional().default(0),
  hoursPlayed: z.coerce.number().min(0).max(100000).optional().default(0),
  tags: z.union([z.array(z.string().trim().max(100)), z.string()]).optional().nullable(),
});

// Media updates (PATCH)
export const UpdateMediaSchema = z.object({
  status: MediaStatusEnum.optional(),
  rating: z.coerce.number().min(0, "Rating cannot be negative").max(10, "Rating cannot exceed 10").optional().nullable(),
  review: z.string().max(10000).optional().nullable(),
  isFavorite: z.boolean().optional(),
  totalEpisodes: z.coerce.number().int().min(0).max(100000).optional().nullable(),
  watchedEpisodes: z.coerce.number().int().min(0).max(100000).optional(),
  totalChapters: z.coerce.number().int().min(0).max(100000).optional().nullable(),
  readChapters: z.coerce.number().int().min(0).max(100000).optional(),
  hoursPlayed: z.coerce.number().min(0).max(100000).optional(),
  tags: z.union([z.array(z.string().trim().max(100)), z.string()]).optional().nullable(),
  startDate: z.coerce.date().optional().nullable(),
  endDate: z.coerce.date().optional().nullable(),
  structuredRatings: z.union([z.record(z.string().max(40), z.number().min(0).max(10)), z.string()]).optional().nullable(),
  formatTag: z.string().trim().max(40).optional().nullable(),
  isRewatch: z.boolean().optional(),
  ratingNote: z.string().trim().max(500).optional().nullable(),
});

// Media query parameters (GET /api/media)
export const MediaQuerySchema = z.object({
  type: z.union([MediaTypeEnum, z.literal("all")]).optional(),
  status: z.union([MediaStatusEnum, z.literal("all")]).optional(),
  favorite: z.enum(["true", "false"]).optional(),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(100000).optional(),
  includeTotal: z.enum(["true", "false"]).optional(),
  sortBy: z.enum(["updatedAt", "createdAt", "rating", "year", "title"]).optional().default("updatedAt"),
  sortOrder: z.enum(["asc", "desc"]).optional().default("desc"),
  includeSources: z.enum(["true", "false"]).optional(),
});

// Collections
export const CreateCollectionSchema = z.object({
  name: z.string().trim().min(1, "Collection name is required").max(150),
  description: z.string().trim().max(1000).optional().nullable(),
  coverUrl: OptionalSafeUrlSchema,
});

export const UpdateCollectionSchema = z.object({
  name: z.string().trim().min(1, "Collection name cannot be empty").max(150).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  coverUrl: OptionalSafeUrlSchema,
});

export const CollectionItemActionSchema = z.object({
  userMediaId: SafeIdSchema,
  action: z.enum(["add", "remove"]).optional().default("add"),
});

// External search query
export const SearchQuerySchema = z.object({
  q: z.string().trim().min(1, "Search query is required").max(200),
  type: z.union([MediaTypeEnum, z.literal("all")]).optional().default("all"),
});

// Electron IPC External URL validation
export const ExternalUrlSchema = z
  .string()
  .trim()
  .url("Invalid URL format")
  .refine(
    (url) => url.startsWith("http://") || url.startsWith("https://"),
    { message: "Only http:// and https:// URLs are allowed" }
  );

// ---------------------------------------------------------------------------
// External Media Sources (Milestone 4)
// ---------------------------------------------------------------------------

export { SOURCE_TYPES, type SourceType };

export const SourceTypeEnum = z.enum(SOURCE_TYPES);

export const SourceUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required")
  .max(2000, "URL exceeds maximum length")
  .refine(isValidSourceUrl, {
    message: "Only valid http:// and https:// URLs are permitted",
  });

export const CreateMediaSourceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Source name is required")
    .max(100, "Source name cannot exceed 100 characters"),
  url: SourceUrlSchema,
  sourceType: SourceTypeEnum.optional().default("web"),
});

export const ExtensionLinkSourceSchema = z.object({
  userMediaId: SafeIdSchema,
  url: SourceUrlSchema,
  name: z
    .string()
    .trim()
    .min(1, "Source name cannot be empty")
    .max(100, "Source name cannot exceed 100 characters")
    .optional(),
});

export const UpdateMediaSourceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Source name cannot be empty")
    .max(100, "Source name cannot exceed 100 characters")
    .optional(),
  url: SourceUrlSchema.optional(),
  sourceType: SourceTypeEnum.optional(),
});

export type CreateMediaSourceInput = z.infer<typeof CreateMediaSourceSchema>;
export type UpdateMediaSourceInput = z.infer<typeof UpdateMediaSourceSchema>;

// ---------------------------------------------------------------------------
// Activity Sessions & Tracking (Milestone 5)
// ---------------------------------------------------------------------------

import {
  SESSION_STATUSES,
  SESSION_CLOSE_REASONS,
  SESSION_EVENT_TYPES,
  SESSION_SOURCE_TYPES,
  type SessionStatus,
  type SessionCloseReason,
  type SessionEventType,
  type SessionSourceType,
} from "./session-engine";

export {
  SESSION_STATUSES,
  SESSION_CLOSE_REASONS,
  SESSION_EVENT_TYPES,
  SESSION_SOURCE_TYPES,
  type SessionStatus,
  type SessionCloseReason,
  type SessionEventType,
  type SessionSourceType,
};

export const SessionStatusEnum = z.enum(SESSION_STATUSES);
export const SessionCloseReasonEnum = z.enum(SESSION_CLOSE_REASONS);
export const SessionEventTypeEnum = z.enum(SESSION_EVENT_TYPES);
export const SessionSourceTypeEnum = z.enum(SESSION_SOURCE_TYPES);

export const HeartbeatPayloadSchema = z.object({
  sessionId: SafeIdSchema,
  userMediaId: SafeIdSchema,
  sequenceNumber: z.number().int().min(1, "Sequence number must be at least 1"),
  clientNonce: z
    .string()
    .trim()
    .min(1, "Client nonce is required")
    .max(128, "Client nonce exceeds maximum length"),
  timestamp: z.string().datetime({ message: "Invalid ISO timestamp format" }),
  durationSeconds: z.number().int().min(0).max(60).default(15),
  isFocused: z.boolean().default(true),
  eventType: SessionEventTypeEnum.default("HEARTBEAT"),
});

export const CreateSessionSchema = z.object({
  userMediaId: SafeIdSchema,
  sourceId: SafeIdSchema.nullable().optional(),
  sourceType: SessionSourceTypeEnum.optional().default("web"),
  supersededSessionId: SafeIdSchema.nullable().optional(),
});

export const OfflineSessionSyncSchema = z
  .object({
    clientSessionId: SafeIdSchema,
    userMediaId: SafeIdSchema,
    sourceId: SafeIdSchema.nullable().optional(),
    startedAt: z
      .string()
      .datetime({ message: "Invalid startedAt ISO datetime" }),
    endedAt: z
      .string()
      .datetime({ message: "Invalid endedAt ISO datetime" }),
    activeSeconds: z
      .number()
      .int()
      .min(0, "Active seconds cannot be negative")
      .max(43200, "Active seconds cannot exceed 12 hours"),
    status: z.enum(["active", "paused", "completed"]).default("completed"),
    closeReason: z
      .enum(["user_stop", "inactivity_timeout", "max_duration"])
      .nullable()
      .optional(),
  })
  .refine(
    (data) =>
      new Date(data.endedAt).getTime() >= new Date(data.startedAt).getTime(),
    {
      message: "endedAt must be greater than or equal to startedAt",
      path: ["endedAt"],
    }
  )
  .refine(
    (data) =>
      new Date(data.endedAt).getTime() <= Date.now() + 5 * 60 * 1000,
    {
      message: "endedAt cannot be in the future",
      path: ["endedAt"],
    }
  )
  .refine(
    (data) => {
      const start = new Date(data.startedAt).getTime();
      const end = new Date(data.endedAt).getTime();
      const wallClockSeconds = Math.floor((end - start) / 1000);
      return data.activeSeconds <= wallClockSeconds + 5;
    },
    {
      message:
        "activeSeconds cannot exceed wall clock duration between startedAt and endedAt",
      path: ["activeSeconds"],
    }
  )
  .refine(
    (data) => data.status !== "completed" || data.activeSeconds >= 1,
    {
      message: "Completed offline sessions must have at least 1 active second",
      path: ["activeSeconds"],
    }
  );

export const CreateManualSessionSchema = z
  .object({
    userMediaId: SafeIdSchema,
    sourceType: z.literal("manual").default("manual"),
    startedAt: z
      .string()
      .datetime({ message: "Invalid startedAt ISO datetime" }),
    endedAt: z
      .string()
      .datetime({ message: "Invalid endedAt ISO datetime" }),
    activeSeconds: z
      .number()
      .int()
      .min(1, "Active seconds must be at least 1")
      .max(86400, "Active seconds cannot exceed 24 hours"),
    notes: z
      .string()
      .trim()
      .max(2000, "Notes cannot exceed 2000 characters")
      .nullable()
      .optional(),
    progressStart: z.number().int().min(0).nullable().optional(),
    progressEnd: z.number().int().min(0).nullable().optional(),
  })
  .refine(
    (data) => {
      const start = new Date(data.startedAt).getTime();
      const end = new Date(data.endedAt).getTime();
      return end >= start;
    },
    {
      message: "endedAt must be greater than or equal to startedAt",
      path: ["endedAt"],
    }
  )
  .refine(
    (data) => {
      const end = new Date(data.endedAt).getTime();
      // Allow up to 5 minutes clock skew into future
      const nowBuffer = Date.now() + 5 * 60 * 1000;
      return end <= nowBuffer;
    },
    {
      message: "endedAt cannot be in the future",
      path: ["endedAt"],
    }
  )
  .refine(
    (data) => {
      const start = new Date(data.startedAt).getTime();
      const end = new Date(data.endedAt).getTime();
      const wallClockSeconds = Math.floor((end - start) / 1000);
      return data.activeSeconds <= wallClockSeconds;
    },
    {
      message:
        "activeSeconds cannot exceed wall clock duration between startedAt and endedAt",
      path: ["activeSeconds"],
    }
  );

export const UpdateSessionSchema = z.object({
  notes: z
    .string()
    .trim()
    .max(2000, "Notes cannot exceed 2000 characters")
    .nullable()
    .optional(),
  rating: z.number().min(0).max(10).nullable().optional(),
  progressEnd: z.number().int().min(0).nullable().optional(),
  activeSeconds: z.number().int().min(0).max(86400).optional(),
  isPrivate: z.boolean().optional(),
});

export const SessionQuerySchema = z.object({
  userMediaId: SafeIdSchema.optional(),
  status: SessionStatusEnum.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const TrackingPreferencesSchema = z.object({
  enabled: z.boolean().default(true),
  autoAccumulateGameHours: z.boolean().default(false),
});

export const TrackingToggleSchema = z.object({
  enabled: z.boolean().optional(),
  autoAccumulateGameHours: z.boolean().optional(),
});

export type HeartbeatPayload = z.infer<typeof HeartbeatPayloadSchema>;
export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;
export type OfflineSessionSyncInput = z.infer<typeof OfflineSessionSyncSchema>;
export type CreateManualSessionInput = z.infer<
  typeof CreateManualSessionSchema
>;
export type UpdateSessionInput = z.infer<typeof UpdateSessionSchema>;
export type SessionQueryInput = z.infer<typeof SessionQuerySchema>;
export type TrackingPreferencesInput = z.infer<
  typeof TrackingPreferencesSchema
>;
export type TrackingToggleInput = z.infer<typeof TrackingToggleSchema>;

// ─── Bulk library actions ────────────────────────────────────────────────
export const MAX_BULK_ITEMS = 500;

const BulkIdsSchema = z
  .array(SafeIdSchema)
  .min(1, "Select at least one title")
  .max(MAX_BULK_ITEMS, `At most ${MAX_BULK_ITEMS} titles at a time`)
  .transform((ids) => Array.from(new Set(ids)));

export const BulkMediaActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setStatus"), ids: BulkIdsSchema, status: MediaStatusEnum }),
  z.object({ action: z.literal("setFavorite"), ids: BulkIdsSchema, isFavorite: z.boolean() }),
  z.object({ action: z.literal("addToCollection"), ids: BulkIdsSchema, collectionId: SafeIdSchema }),
  z.object({
    action: z.literal("addTags"),
    ids: BulkIdsSchema,
    tags: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
  }),
  z.object({
    action: z.literal("removeTags"),
    ids: BulkIdsSchema,
    tags: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
  }),
  z.object({ action: z.literal("delete"), ids: BulkIdsSchema }),
]);

export type BulkMediaAction = z.infer<typeof BulkMediaActionSchema>;

// ---------------------------------------------------------------------------
// Paired devices (browser extension)
// ---------------------------------------------------------------------------

export const DeviceNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(60, "Name is too long")
  .regex(/^[^\u0000-\u001f<>]*$/, "Name contains unsupported characters");

export const DEVICE_KINDS = ["extension", "mobile"] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export const CreateDeviceSchema = z
  .object({ name: DeviceNameSchema.optional(), kind: z.enum(DEVICE_KINDS).optional() })
  .nullish()
  .transform((v) => {
    const kind: DeviceKind = v?.kind ?? "extension";
    const defaultName = kind === "mobile" ? "Android device" : "Browser extension";
    return { kind, name: v?.name ?? defaultName };
  });

export const PairDeviceSchema = z.object({
  code: z.string().trim().min(1, "Pairing code is required").max(20),
  name: DeviceNameSchema.optional().default("Browser extension"),
  platform: z.string().trim().min(1).max(32).optional(),
});
