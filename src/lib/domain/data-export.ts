/**
 * MLocker Data Export Format (v1) — pure domain module.
 *
 * Defines the portable JSON documents stored inside an export .zip, validates
 * untrusted import input record-by-record, and provides the matching keys used
 * to merge an import into an existing library without creating duplicates.
 *
 * ZERO Next.js / Electron / Prisma imports.
 */

import { z } from "zod";
import {
  MEDIA_TYPES,
  MEDIA_STATUSES,
  MediaTypeEnum,
  MediaStatusEnum,
  SourceTypeEnum,
} from "./validation";
import { SESSION_STATUSES, SESSION_SOURCE_TYPES, SESSION_CLOSE_REASONS } from "./session-engine";
import { isValidSourceUrl } from "./source-domain";

export const EXPORT_FORMAT = "mlocker-export";
export const EXPORT_VERSION = 1;

/** Files inside the archive. Only these names are ever read on import. */
export const ARCHIVE_FILES = {
  manifest: "manifest.json",
  library: "library.json",
  collections: "collections.json",
  sessions: "sessions.json",
  preferences: "preferences.json",
  history: "history.json",
  libraryCsv: "library.csv",
  readme: "README.txt",
} as const;

/** Upper bounds that keep a hostile or corrupt file from exhausting memory or the database. */
export const IMPORT_LIMITS = {
  maxMediaItems: 20000,
  maxSourcesPerItem: 50,
  maxCollections: 2000,
  maxItemsPerCollection: 20000,
  maxSessions: 200000,
  maxHistoryRecords: 200000,
  maxReportedProblems: 25,
} as const;

// ---------------------------------------------------------------------------
// Shapes written by export (and accepted by import)
// ---------------------------------------------------------------------------

export interface ExportSource {
  ref: string;
  name: string;
  url: string;
  sourceType: string;
}

export interface ExportMediaItem {
  ref: string;
  mediaType: (typeof MEDIA_TYPES)[number];
  title: string;
  externalId: string | null;
  externalSource: string | null;
  posterUrl: string | null;
  year: number | null;
  genres: string[];
  overview: string | null;
  status: (typeof MEDIA_STATUSES)[number];
  rating: number | null;
  review: string | null;
  isFavorite: boolean;
  totalEpisodes: number | null;
  watchedEpisodes: number | null;
  totalChapters: number | null;
  readChapters: number | null;
  hoursPlayed: number | null;
  startDate: string | null;
  endDate: string | null;
  tags: string[];
  createdAt: string | null;
  updatedAt: string | null;
  sources: ExportSource[];
}

export interface ExportCollection {
  name: string;
  description: string | null;
  coverUrl: string | null;
  createdAt: string | null;
  items: { mediaRef: string; order: number }[];
}

export interface ExportSession {
  mediaRef: string;
  sourceRef: string | null;
  startedAt: string;
  endedAt: string | null;
  activeSeconds: number;
  sourceType: string;
  isManual: boolean;
  status: string;
  closeReason: string | null;
  notes: string | null;
  progressStart: number | null;
  progressEnd: number | null;
}

export interface ExportManifest {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  appVersion: string | null;
  counts: {
    mediaItems: number;
    sources: number;
    collections: number;
    sessions: number;
  };
}

// ---------------------------------------------------------------------------
// Conversions between database rows and the export shape
// ---------------------------------------------------------------------------

/** Parses the JSON-array-in-a-string columns (genres, tags), tolerating legacy comma lists. */
export function parseStringList(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed.map((v) => String(v).trim()).filter(Boolean);
    }
  } catch {
    // fall through to comma-separated parsing
  }
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

export function serializeStringList(values: string[]): string | null {
  return values.length > 0 ? JSON.stringify(values) : null;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface MediaRowForExport {
  id: string;
  mediaType: string;
  title: string;
  externalId: string | null;
  externalSource: string | null;
  posterUrl: string | null;
  year: number | null;
  genres: string | null;
  overview: string | null;
  status: string;
  rating: number | null;
  review: string | null;
  isFavorite: boolean;
  totalEpisodes: number | null;
  watchedEpisodes: number | null;
  totalChapters: number | null;
  readChapters: number | null;
  hoursPlayed: number | null;
  startDate: Date | null;
  endDate: Date | null;
  tags: string | null;
  createdAt: Date;
  updatedAt: Date;
  sources: { id: string; name: string; url: string; sourceType: string }[];
}

export function mediaRowToExport(row: MediaRowForExport): ExportMediaItem {
  return {
    ref: row.id,
    mediaType: (MEDIA_TYPES as readonly string[]).includes(row.mediaType)
      ? (row.mediaType as ExportMediaItem["mediaType"])
      : "movie",
    title: row.title,
    externalId: row.externalId,
    externalSource: row.externalSource,
    posterUrl: row.posterUrl,
    year: row.year,
    genres: parseStringList(row.genres),
    overview: row.overview,
    status: (MEDIA_STATUSES as readonly string[]).includes(row.status)
      ? (row.status as ExportMediaItem["status"])
      : "plan_to_consume",
    rating: row.rating,
    review: row.review,
    isFavorite: row.isFavorite,
    totalEpisodes: row.totalEpisodes,
    watchedEpisodes: row.watchedEpisodes,
    totalChapters: row.totalChapters,
    readChapters: row.readChapters,
    hoursPlayed: row.hoursPlayed,
    startDate: toIso(row.startDate),
    endDate: toIso(row.endDate),
    tags: parseStringList(row.tags),
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
    sources: row.sources.map((s) => ({
      ref: s.id,
      name: s.name,
      url: s.url,
      sourceType: s.sourceType,
    })),
  };
}

// ---------------------------------------------------------------------------
// Human-readable CSV (for viewing a backup without the app)
// ---------------------------------------------------------------------------

const CSV_COLUMNS = [
  "Title",
  "Type",
  "Status",
  "Rating (0-10)",
  "Favorite",
  "Year",
  "Episodes watched",
  "Total episodes",
  "Chapters read",
  "Total chapters",
  "Hours played",
  "Started",
  "Finished",
  "Genres",
  "Tags",
  "Links",
  "Review",
] as const;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Neutralise spreadsheet formula injection (=, +, -, @, tab, CR at the start of a cell).
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildLibraryCsv(items: ExportMediaItem[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const item of items) {
    lines.push(
      [
        item.title,
        item.mediaType,
        item.status,
        item.rating,
        item.isFavorite ? "yes" : "",
        item.year,
        item.watchedEpisodes,
        item.totalEpisodes,
        item.readChapters,
        item.totalChapters,
        item.hoursPlayed,
        item.startDate?.slice(0, 10) ?? "",
        item.endDate?.slice(0, 10) ?? "",
        item.genres.join("; "),
        item.tags.join("; "),
        item.sources.map((s) => s.url).join(" "),
        item.review,
      ]
        .map(csvCell)
        .join(",")
    );
  }
  // BOM so Excel opens UTF-8 titles (e.g. Japanese) correctly.
  return "﻿" + lines.join("\r\n") + "\r\n";
}

export function buildReadme(manifest: ExportManifest): string {
  return [
    "MLocker library export",
    "======================",
    "",
    `Exported: ${manifest.exportedAt}`,
    `Items: ${manifest.counts.mediaItems}   Links: ${manifest.counts.sources}   Collections: ${manifest.counts.collections}   Sessions: ${manifest.counts.sessions}`,
    "",
    "To restore: open MLocker, go to Settings > Your data > Import, and choose this .zip file.",
    "Importing adds anything missing to the account you are signed in to; it never deletes or",
    "overwrites items you already have, so importing the same file twice is safe.",
    "",
    "Files:",
    "  library.csv       Your library as a spreadsheet (opens in Excel, Numbers, Google Sheets).",
    "  library.json      Full library data, including links.",
    "  collections.json  Your collections.",
    "  sessions.json     Recorded activity sessions.",
    "  preferences.json  Tracking preferences.",
    "  manifest.json     Format information.",
    "",
    "This file contains your personal library data. It is not encrypted; store it somewhere private.",
    "",
  ].join("\r\n");
}

// ---------------------------------------------------------------------------
// Import validation (untrusted input)
// ---------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined || v === null || v.trim() === "" ? null : v));

const optionalInt = (min: number, max: number) =>
  z.number().int().min(min).max(max).nullish().transform((v) => v ?? null);

const optionalDate = z
  .string()
  .max(64)
  .nullish()
  .transform((v) => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  });

/** Lenient: an unsafe poster URL is dropped, not a reason to reject the item. */
const lenientPosterUrl = z
  .string()
  .max(2000)
  .nullish()
  .transform((v) => (v && isValidSourceUrl(v) ? v.trim() : null));

const stringList = z
  .union([z.array(z.union([z.string(), z.number()])), z.string()])
  .nullish()
  .transform((v): string[] => {
    if (v === null || v === undefined) return [];
    const list = Array.isArray(v) ? v.map(String) : parseStringList(v);
    return list
      .map((s) => s.trim().slice(0, 100))
      .filter(Boolean)
      .slice(0, 100);
  });

export const ImportSourceSchema = z.object({
  ref: z.string().max(128).nullish(),
  name: z.string().trim().min(1).max(100),
  url: z.string().trim().max(2000).refine(isValidSourceUrl, "Only http(s) links are allowed"),
  sourceType: z
    .string()
    .nullish()
    .transform((v) => {
      const parsed = SourceTypeEnum.safeParse(v);
      return parsed.success ? parsed.data : "web";
    }),
});

export const ImportMediaItemSchema = z.object({
  ref: z.string().trim().min(1).max(128),
  mediaType: MediaTypeEnum,
  title: z.string().trim().min(1).max(500),
  externalId: z
    .union([z.string().trim().max(255), z.number().transform(String)])
    .nullish()
    .transform((v) => (v ? v : null)),
  externalSource: optionalText(100),
  posterUrl: lenientPosterUrl,
  year: optionalInt(1800, 2200),
  genres: stringList,
  overview: optionalText(10000),
  status: MediaStatusEnum.catch("plan_to_consume"),
  rating: z.number().min(0).max(10).nullish().transform((v) => v ?? null),
  review: optionalText(10000),
  isFavorite: z.boolean().nullish().transform((v) => v ?? false),
  totalEpisodes: optionalInt(0, 100000),
  watchedEpisodes: optionalInt(0, 100000),
  totalChapters: optionalInt(0, 100000),
  readChapters: optionalInt(0, 100000),
  hoursPlayed: z.number().min(0).max(100000).nullish().transform((v) => v ?? null),
  startDate: optionalDate,
  endDate: optionalDate,
  tags: stringList,
  createdAt: optionalDate,
  sources: z.array(z.unknown()).max(IMPORT_LIMITS.maxSourcesPerItem).nullish().transform((v) => v ?? []),
});

export const ImportCollectionSchema = z.object({
  name: z.string().trim().min(1).max(150),
  description: optionalText(1000),
  coverUrl: lenientPosterUrl,
  items: z
    .array(
      z.object({
        mediaRef: z.string().trim().min(1).max(128),
        order: z.number().int().min(0).max(1000000).nullish().transform((v) => v ?? 0),
      })
    )
    .max(IMPORT_LIMITS.maxItemsPerCollection)
    .nullish()
    .transform((v) => v ?? []),
});

const TERMINAL_SESSION_STATUSES = ["completed", "recovered", "abandoned"] as const;

export const ImportSessionSchema = z
  .object({
    mediaRef: z.string().trim().min(1).max(128),
    sourceRef: z.string().max(128).nullish().transform((v) => v ?? null),
    startedAt: z.string().max(64).transform((v, ctx) => {
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) {
        ctx.addIssue({ code: "custom", message: "Invalid startedAt" });
        return z.NEVER;
      }
      return d;
    }),
    endedAt: optionalDate,
    activeSeconds: z.number().int().min(0).max(86400),
    sourceType: z.enum(SESSION_SOURCE_TYPES).catch("web"),
    isManual: z.boolean().nullish().transform((v) => v ?? false),
    status: z.enum(SESSION_STATUSES).catch("recovered"),
    closeReason: z.enum(SESSION_CLOSE_REASONS).nullish().catch(null).transform((v) => v ?? null),
    notes: optionalText(2000),
    progressStart: optionalInt(0, 1000000),
    progressEnd: optionalInt(0, 1000000),
  })
  .transform((s) => {
    // Imported sessions are history: never import one as still running.
    const isTerminal = (TERMINAL_SESSION_STATUSES as readonly string[]).includes(s.status);
    return {
      ...s,
      status: isTerminal ? s.status : ("recovered" as const),
      closeReason: isTerminal ? s.closeReason : ("crash_recovery" as const),
      endedAt: s.endedAt ?? s.startedAt,
    };
  });

export const ImportManifestSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.number().int().min(1),
});

export type ImportMediaItem = z.infer<typeof ImportMediaItemSchema>;
export type ImportSource = z.infer<typeof ImportSourceSchema>;
export type ImportCollection = z.infer<typeof ImportCollectionSchema>;
export type ImportSession = z.infer<typeof ImportSessionSchema>;

export interface ParsedHistoryDoc {
  providerRefs: {
    mediaRef: string;
    provider: string;
    externalId: string;
    url: string | null;
    isPrimary: boolean;
  }[];
  units: {
    ref: string;
    mediaRef: string;
    unitKey: string;
    kind: string;
    number: number;
    parentUnitRef: string | null;
    name: string | null;
    durationMinutes: number | null;
  }[];
  events: {
    mediaRef: string;
    unitRef: string | null;
    type: string;
    cycle: number;
    rating: number | null;
    progressValue: number | null;
    note: string | null;
    occurredAt: Date;
    originDeviceId: string;
  }[];
}

export interface ParsedImport {
  items: (ImportMediaItem & { validSources: ImportSource[] })[];
  collections: ImportCollection[];
  sessions: ImportSession[];
  trackingPreferences: unknown;
  history?: ParsedHistoryDoc;
  problems: string[];
  skippedRecords: number;
}

export class ImportFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportFormatError";
  }
}

function readArray(doc: unknown, key: string, max: number, label: string): unknown[] {
  if (doc === undefined) return [];
  if (!doc || typeof doc !== "object") {
    throw new ImportFormatError(`${label} is not a valid JSON object.`);
  }
  const value = (doc as Record<string, unknown>)[key];
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ImportFormatError(`${label} is malformed (expected a list of ${key}).`);
  }
  if (value.length > max) {
    throw new ImportFormatError(`${label} has too many entries (${value.length}; limit ${max}).`);
  }
  return value;
}

/**
 * Validates the JSON documents of an export archive. Individual bad records are
 * skipped and reported; a wrong format or a structurally broken file throws.
 */
export function parseImportDocuments(docs: {
  manifest: unknown;
  library: unknown;
  collections?: unknown;
  sessions?: unknown;
  preferences?: unknown;
  history?: unknown;
}): ParsedImport {
  const manifest = ImportManifestSchema.safeParse(docs.manifest);
  if (!manifest.success) {
    throw new ImportFormatError("This is not an MLocker export file (manifest.json is missing or invalid).");
  }
  if (manifest.data.version > EXPORT_VERSION) {
    throw new ImportFormatError(
      `This export was made by a newer version of MLocker (format v${manifest.data.version}). Update the app and try again.`
    );
  }

  const problems: string[] = [];
  let skippedRecords = 0;
  const report = (message: string) => {
    skippedRecords += 1;
    if (problems.length < IMPORT_LIMITS.maxReportedProblems) problems.push(message);
  };

  const rawItems = readArray(docs.library, "items", IMPORT_LIMITS.maxMediaItems, "library.json");
  const items: ParsedImport["items"] = [];
  const seenRefs = new Set<string>();
  rawItems.forEach((raw, index) => {
    const parsed = ImportMediaItemSchema.safeParse(raw);
    if (!parsed.success) {
      const title =
        raw && typeof raw === "object" && typeof (raw as { title?: unknown }).title === "string"
          ? `"${(raw as { title: string }).title.slice(0, 60)}"`
          : `#${index + 1}`;
      report(`Library item ${title} skipped: ${parsed.error.issues[0]?.message ?? "invalid"}`);
      return;
    }
    if (seenRefs.has(parsed.data.ref)) {
      report(`Library item "${parsed.data.title}" skipped: duplicate entry in file`);
      return;
    }
    seenRefs.add(parsed.data.ref);

    const validSources: ImportSource[] = [];
    for (const rawSource of parsed.data.sources) {
      const source = ImportSourceSchema.safeParse(rawSource);
      if (source.success) {
        validSources.push(source.data);
      } else {
        report(`A link on "${parsed.data.title}" was skipped: ${source.error.issues[0]?.message ?? "invalid"}`);
      }
    }
    items.push({ ...parsed.data, validSources });
  });

  const rawCollections = readArray(
    docs.collections,
    "collections",
    IMPORT_LIMITS.maxCollections,
    "collections.json"
  );
  const collections: ImportCollection[] = [];
  for (const raw of rawCollections) {
    const parsed = ImportCollectionSchema.safeParse(raw);
    if (parsed.success) collections.push(parsed.data);
    else report(`A collection was skipped: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  }

  const rawSessions = readArray(docs.sessions, "sessions", IMPORT_LIMITS.maxSessions, "sessions.json");
  const sessions: ImportSession[] = [];
  for (const raw of rawSessions) {
    const parsed = ImportSessionSchema.safeParse(raw);
    if (parsed.success) sessions.push(parsed.data);
    else report(`A session was skipped: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  }

  const trackingPreferences =
    docs.preferences && typeof docs.preferences === "object"
      ? (docs.preferences as Record<string, unknown>).trackingPreferences
      : undefined;

  let history: ParsedHistoryDoc | undefined;
  if (docs.history && typeof docs.history === "object") {
    const h = docs.history as Record<string, unknown>;
    const rawRefs = Array.isArray(h.providerRefs) ? h.providerRefs.slice(0, IMPORT_LIMITS.maxHistoryRecords) : [];
    const rawUnits = Array.isArray(h.units) ? h.units.slice(0, IMPORT_LIMITS.maxHistoryRecords) : [];
    const rawEvents = Array.isArray(h.events) ? h.events.slice(0, IMPORT_LIMITS.maxHistoryRecords) : [];
    const providerRefs = rawRefs
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
      .filter((r) => typeof r.mediaRef === "string" && typeof r.provider === "string" && typeof r.externalId === "string")
      .map((r) => ({
        mediaRef: String(r.mediaRef),
        provider: String(r.provider).trim().toLowerCase().slice(0, 64),
        externalId: String(r.externalId).trim().slice(0, 200),
        url: typeof r.url === "string" && isValidSourceUrl(r.url) ? r.url : null,
        isPrimary: Boolean(r.isPrimary),
      }));
    const units = rawUnits
      .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === "object"))
      .filter((u) => typeof u.ref === "string" && typeof u.mediaRef === "string" && typeof u.unitKey === "string" && typeof u.kind === "string" && typeof u.number === "number")
      .map((u) => ({
        ref: String(u.ref),
        mediaRef: String(u.mediaRef),
        unitKey: String(u.unitKey).slice(0, 200),
        kind: String(u.kind).slice(0, 32),
        number: Math.max(0, Math.round(Number(u.number))),
        parentUnitRef: typeof u.parentUnitRef === "string" ? u.parentUnitRef : null,
        name: typeof u.name === "string" ? u.name.slice(0, 300) : null,
        durationMinutes: typeof u.durationMinutes === "number" && Number.isFinite(u.durationMinutes) ? Math.max(0, Math.round(u.durationMinutes)) : null,
      }));
    const events = rawEvents
      .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
      .filter((e) => typeof e.mediaRef === "string" && typeof e.type === "string" && typeof e.occurredAt === "string")
      .map((e) => {
        const d = new Date(String(e.occurredAt));
        return Number.isNaN(d.getTime())
          ? null
          : {
              mediaRef: String(e.mediaRef),
              unitRef: typeof e.unitRef === "string" ? e.unitRef : null,
              type: String(e.type).slice(0, 32),
              cycle: typeof e.cycle === "number" && Number.isFinite(e.cycle) ? Math.max(1, Math.round(e.cycle)) : 1,
              rating: typeof e.rating === "number" && Number.isFinite(e.rating) ? Math.max(0, Math.min(10, e.rating)) : null,
              progressValue: typeof e.progressValue === "number" && Number.isFinite(e.progressValue) ? Math.max(0, e.progressValue) : null,
              note: typeof e.note === "string" ? e.note.slice(0, 4000) : null,
              occurredAt: d,
              originDeviceId: typeof e.originDeviceId === "string" ? e.originDeviceId.slice(0, 128) : "import",
            };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);
    history = { providerRefs, units, events };
  }

  return { items, collections, sessions, trackingPreferences, history, problems, skippedRecords };
}

// ---------------------------------------------------------------------------
// Matching keys (used to avoid duplicates when merging)
// ---------------------------------------------------------------------------

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Identity of a library item for de-duplication. Mirrors the database's
 * unique (userId, mediaType, externalId) constraint; items without an
 * external ID fall back to type + normalised title + year.
 */
export function mediaMatchKey(item: {
  mediaType: string;
  externalId: string | null;
  title: string;
  year: number | null;
}): string {
  if (item.externalId) {
    return `${item.mediaType}|ext|${item.externalId}`;
  }
  return `${item.mediaType}|title|${normalizeTitle(item.title)}|${item.year ?? ""}`;
}

export function sessionFingerprint(
  userMediaId: string,
  startedAt: Date,
  activeSeconds: number
): string {
  return `${userMediaId}|${startedAt.toISOString()}|${activeSeconds}`;
}

export function normalizeCollectionName(name: string): string {
  return name.trim().toLowerCase();
}

export function normalizeSourceUrl(url: string): string {
  return url.trim();
}
