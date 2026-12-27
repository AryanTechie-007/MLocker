/**
 * Converts exports from other services into MLocker's own import documents,
 * so they go through the same validation, preview and merge as an MLocker
 * backup (nothing existing is ever modified).
 *
 * Supported:
 * - Letterboxd: the account export .zip (watched, watchlist, ratings, diary,
 *   reviews, likes, lists) or any single CSV from it.
 * - Goodreads: goodreads_library_export.csv.
 * - MyAnimeList: the anime or manga list export (.xml, or the .xml.gz MAL
 *   gives you).
 *
 * Other services' ids are never stored as externalId (a MAL anime id can
 * collide with a Kitsu id); they become a link on the title instead.
 */

import { EXPORT_FORMAT, EXPORT_VERSION, normalizeTitle } from "./data-export";

export type ExternalFormat = "letterboxd" | "goodreads" | "myanimelist";

export class ExternalImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExternalImportError";
  }
}

export const EXTERNAL_LIMITS = {
  maxRows: 20000,
  maxLists: 500,
} as const;

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, BOM, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (rows.length > EXTERNAL_LIMITS.maxRows + 50) {
        throw new ExternalImportError(`The file has more than ${EXTERNAL_LIMITS.maxRows} rows.`);
      }
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Rows as objects keyed by the header row; blank lines are dropped. */
export function csvRecords(text: string): Record<string, string>[] {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const rec: Record<string, string> = {};
    header.forEach((h, i) => {
      rec[h] = (r[i] ?? "").trim();
    });
    return rec;
  });
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

interface RawSource {
  name: string;
  url: string;
  sourceType: "web";
}

/** Shape accepted by ImportMediaItemSchema. */
export interface RawImportItem {
  ref: string;
  mediaType: "movie" | "tv" | "anime" | "manga" | "game" | "novel";
  title: string;
  externalId: null;
  externalSource: string;
  posterUrl: string | null;
  year: number | null;
  genres: string[];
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
  startDate: string | null;
  endDate: string | null;
  tags: string[];
  createdAt: string | null;
  sources: RawSource[];
}

export interface RawImportCollection {
  name: string;
  description: string | null;
  items: { mediaRef: string; order: number }[];
}

export interface ExternalImportResult {
  format: ExternalFormat;
  docs: {
    manifest: { format: string; version: number };
    library: { items: RawImportItem[] };
    collections: { collections: RawImportCollection[] };
  };
}

function baseItem(over: Partial<RawImportItem> & Pick<RawImportItem, "ref" | "mediaType" | "title" | "externalSource">): RawImportItem {
  return {
    externalId: null,
    posterUrl: null,
    year: null,
    genres: [],
    overview: null,
    status: "plan_to_consume",
    rating: null,
    review: null,
    isFavorite: false,
    totalEpisodes: null,
    watchedEpisodes: null,
    totalChapters: null,
    readChapters: null,
    hoursPlayed: null,
    startDate: null,
    endDate: null,
    tags: [],
    createdAt: null,
    sources: [],
    ...over,
  };
}

function toInt(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number.parseInt(value.replace(/[^\d-]/g, ""), 10);
  return Number.isFinite(n) ? n : null;
}

function toYear(value: string | undefined): number | null {
  const n = toInt(value);
  return n !== null && n >= 1800 && n <= 2200 ? n : null;
}

/** "2024-03-05", "2024/03/05" -> ISO date; MAL's "0000-00-00" and junk -> null. */
export function toIsoDate(value: string | undefined): string | null {
  const m = (value || "").trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1800 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return new Date(Date.UTC(y, mo - 1, d)).toISOString();
}

function httpsUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

function clampRating(n: number | null): number | null {
  if (n === null || !Number.isFinite(n) || n <= 0) return null;
  return Math.min(10, Math.round(n * 10) / 10);
}

function docsFor(format: ExternalFormat, items: RawImportItem[], collections: RawImportCollection[] = []): ExternalImportResult {
  if (items.length === 0) {
    throw new ExternalImportError("No titles were found in this file.");
  }
  return {
    format,
    docs: {
      manifest: { format: EXPORT_FORMAT, version: EXPORT_VERSION },
      library: { items: items.slice(0, EXTERNAL_LIMITS.maxRows) },
      collections: { collections },
    },
  };
}

// ---------------------------------------------------------------------------
// Letterboxd
// ---------------------------------------------------------------------------

const LETTERBOXD_FILES = ["watched.csv", "watchlist.csv", "ratings.csv", "diary.csv", "reviews.csv", "films.csv"];

function filmKey(name: string, year: string | undefined): string {
  return `${normalizeTitle(name)}|${toYear(year) ?? ""}`;
}

/**
 * @param files CSV texts keyed by their path inside the export (e.g.
 *   "watched.csv", "likes/films.csv", "lists/my-list.csv").
 */
export function parseLetterboxd(files: Record<string, string>): ExternalImportResult {
  const byKey = new Map<string, RawImportItem>();
  let counter = 0;

  const get = (rec: Record<string, string>): RawImportItem | null => {
    const name = rec["Name"];
    if (!name) return null;
    const key = filmKey(name, rec["Year"]);
    let item = byKey.get(key);
    if (!item) {
      item = baseItem({
        ref: `lb-${++counter}`,
        mediaType: "movie",
        title: name.slice(0, 500),
        externalSource: "letterboxd",
        year: toYear(rec["Year"]),
      });
      byKey.set(key, item);
    }
    return item;
  };
  const addLink = (item: RawImportItem, uri: string | undefined) => {
    const url = httpsUrl(uri);
    if (url && !item.sources.some((s) => s.url === url) && item.sources.length < 3) {
      item.sources.push({ name: "Letterboxd", url, sourceType: "web" });
    }
  };
  const latest = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
  const earliest = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);

  const path = (name: string) =>
    Object.keys(files).find((p) => p.toLowerCase().replace(/\\/g, "/").split("/").pop() === name && !p.toLowerCase().includes("lists/") && (name !== "films.csv" || p.toLowerCase().includes("likes/")));
  const records = (name: string) => {
    const p = path(name);
    return p ? csvRecords(files[p]) : [];
  };

  // Watchlist first, so a film that is also watched ends up "completed".
  for (const rec of records("watchlist.csv")) {
    const item = get(rec);
    if (!item) continue;
    item.createdAt = earliest(item.createdAt, toIsoDate(rec["Date"]));
    addLink(item, rec["Letterboxd URI"]);
  }
  for (const rec of records("watched.csv")) {
    const item = get(rec);
    if (!item) continue;
    item.status = "completed";
    item.createdAt = earliest(item.createdAt, toIsoDate(rec["Date"]));
    addLink(item, rec["Letterboxd URI"]);
  }
  for (const rec of records("ratings.csv")) {
    const item = get(rec);
    if (!item) continue;
    item.status = "completed";
    item.rating = clampRating(Number.parseFloat(rec["Rating"]) * 2);
    addLink(item, rec["Letterboxd URI"]);
  }
  for (const rec of [...records("diary.csv"), ...records("reviews.csv")]) {
    const item = get(rec);
    if (!item) continue;
    item.status = "completed";
    const watched = toIsoDate(rec["Watched Date"]) ?? toIsoDate(rec["Date"]);
    item.endDate = latest(item.endDate, watched);
    item.startDate = earliest(item.startDate, watched);
    if (rec["Rating"] && item.rating === null) item.rating = clampRating(Number.parseFloat(rec["Rating"]) * 2);
    if (rec["Review"]) item.review = rec["Review"].slice(0, 10000);
    if (rec["Tags"]) {
      for (const tag of rec["Tags"].split(",").map((t) => t.trim()).filter(Boolean)) {
        if (!item.tags.includes(tag)) item.tags.push(tag);
      }
    }
  }
  for (const rec of records("films.csv")) {
    const item = get(rec);
    if (!item) continue;
    item.isFavorite = true;
    addLink(item, rec["Letterboxd URI"]);
  }

  // A single CSV that isn't one of the known names (e.g. a renamed watched.csv).
  if (byKey.size === 0) {
    for (const [p, text] of Object.entries(files)) {
      if (p.toLowerCase().includes("lists/")) continue;
      for (const rec of csvRecords(text)) {
        const item = get(rec);
        if (!item) continue;
        if (rec["Rating"]) item.rating = clampRating(Number.parseFloat(rec["Rating"]) * 2);
        item.status = /watchlist/i.test(p) ? "plan_to_consume" : "completed";
        addLink(item, rec["Letterboxd URI"]);
      }
    }
  }

  // Lists -> collections
  const collections: RawImportCollection[] = [];
  for (const [p, text] of Object.entries(files)) {
    if (!p.toLowerCase().replace(/\\/g, "/").includes("lists/")) continue;
    if (collections.length >= EXTERNAL_LIMITS.maxLists) break;
    const list = parseLetterboxdList(text);
    if (!list) continue;
    const members: { mediaRef: string; order: number }[] = [];
    list.films.forEach((film, i) => {
      const item = get({ Name: film.name, Year: film.year });
      if (!item) return;
      addLink(item, film.url);
      if (!members.some((m) => m.mediaRef === item.ref)) members.push({ mediaRef: item.ref, order: i });
    });
    if (members.length > 0) {
      collections.push({ name: list.name.slice(0, 150), description: list.description?.slice(0, 1000) ?? null, items: members });
    }
  }

  return docsFor("letterboxd", [...byKey.values()], collections);
}

/** Letterboxd list CSV: a header block (list name) then a block of films. */
export function parseLetterboxdList(
  text: string
): { name: string; description: string | null; films: { name: string; year: string; url: string }[] } | null {
  const rows = parseCsv(text);
  let name = "";
  let description: string | null = null;
  let filmHeader = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].map((c) => c.trim());
    if (r[0] === "Date" && r[1] === "Name" && rows[i + 1]) {
      const meta = rows[i + 1];
      const descIndex = r.indexOf("Description");
      name = (meta[1] || "").trim();
      description = descIndex >= 0 ? (meta[descIndex] || "").trim() || null : null;
    }
    if (r[0] === "Position" && r[1] === "Name") {
      filmHeader = i;
      break;
    }
  }
  if (!name || filmHeader < 0) return null;
  const header = rows[filmHeader].map((h) => h.trim());
  const idx = (h: string) => header.indexOf(h);
  const films = rows
    .slice(filmHeader + 1)
    .filter((r) => (r[idx("Name")] || "").trim())
    .map((r) => ({ name: r[idx("Name")].trim(), year: (r[idx("Year")] || "").trim(), url: (r[idx("URL")] || "").trim() }));
  return { name, description, films };
}

// ---------------------------------------------------------------------------
// Goodreads
// ---------------------------------------------------------------------------

const GOODREADS_SHELF: Record<string, string> = {
  read: "completed",
  "currently-reading": "in_progress",
  "to-read": "plan_to_consume",
  "did-not-finish": "dropped",
  dnf: "dropped",
  abandoned: "dropped",
  "on-hold": "on_hold",
  paused: "on_hold",
};

/** "The Hunger Games (The Hunger Games, #1)" -> title + series tag. */
export function splitSeries(title: string): { title: string; series: string | null } {
  const m = title.match(/^(.*?)\s*\(([^()]*#\s*[\d.]+[^()]*)\)\s*$/);
  if (!m || !m[1].trim()) return { title: title.trim(), series: null };
  return { title: m[1].trim(), series: m[2].replace(/\s*,\s*#/, " #").trim() };
}

export function parseGoodreads(text: string): ExternalImportResult {
  const recs = csvRecords(text);
  if (recs.length > 0 && !("Exclusive Shelf" in recs[0]) && !("Book Id" in recs[0])) {
    throw new ExternalImportError("This doesn't look like a Goodreads library export.");
  }
  const items: RawImportItem[] = [];
  recs.forEach((rec, i) => {
    const raw = rec["Title"];
    if (!raw) return;
    const { title, series } = splitSeries(raw);
    const shelf = (rec["Exclusive Shelf"] || "").toLowerCase();
    const shelves = (rec["Bookshelves"] || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && s !== shelf);
    const author = rec["Author"];
    const bookId = toInt(rec["Book Id"]);
    const item = baseItem({
      ref: `gr-${i + 1}`,
      mediaType: "novel",
      title: title.slice(0, 500),
      externalSource: "goodreads",
      year: toYear(rec["Original Publication Year"]) ?? toYear(rec["Year Published"]),
      overview: author ? `By ${author}` : null,
      status: GOODREADS_SHELF[shelf] ?? "plan_to_consume",
      rating: clampRating((toInt(rec["My Rating"]) ?? 0) * 2),
      review: rec["My Review"] ? rec["My Review"].replace(/<br\s*\/?>/gi, "\n").slice(0, 10000) : null,
      endDate: toIsoDate(rec["Date Read"]),
      createdAt: toIsoDate(rec["Date Added"]),
      tags: [...(series ? [series] : []), ...shelves].slice(0, 20),
      sources: bookId ? [{ name: "Goodreads", url: `https://www.goodreads.com/book/show/${bookId}`, sourceType: "web" }] : [],
    });
    items.push(item);
  });
  return docsFor("goodreads", items);
}

// ---------------------------------------------------------------------------
// MyAnimeList
// ---------------------------------------------------------------------------

function decodeXml(value: string): string {
  const cdata = value.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  if (cdata) return cdata[1].trim();
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .trim();
}

/** Flat child elements of each <tag>...</tag> block. Enough for MAL's export, which has no nesting. */
function xmlEntries(xml: string, tag: string): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  const block = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g");
  const field = /<([a-z_]+)>([\s\S]*?)<\/\1>/g;
  let m: RegExpExecArray | null;
  while ((m = block.exec(xml)) !== null) {
    const rec: Record<string, string> = {};
    let f: RegExpExecArray | null;
    field.lastIndex = 0;
    while ((f = field.exec(m[1])) !== null) rec[f[1]] = decodeXml(f[2]);
    out.push(rec);
    if (out.length > EXTERNAL_LIMITS.maxRows) {
      throw new ExternalImportError(`The file has more than ${EXTERNAL_LIMITS.maxRows} entries.`);
    }
  }
  return out;
}

const MAL_STATUS: Record<string, string> = {
  watching: "in_progress",
  reading: "in_progress",
  completed: "completed",
  "on-hold": "on_hold",
  dropped: "dropped",
  "plan to watch": "plan_to_consume",
  "plan to read": "plan_to_consume",
  "1": "in_progress",
  "2": "completed",
  "3": "on_hold",
  "4": "dropped",
  "6": "plan_to_consume",
};

export function parseMyAnimeList(xml: string): ExternalImportResult {
  if (!/<myanimelist[\s>]/.test(xml)) {
    throw new ExternalImportError("This doesn't look like a MyAnimeList export.");
  }
  // Refuse DTDs outright: no entity expansion tricks.
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new ExternalImportError("This XML file contains a DOCTYPE, which isn't allowed.");
  }
  const items: RawImportItem[] = [];
  const positive = (v: string | undefined) => {
    const n = toInt(v);
    return n !== null && n > 0 ? n : null;
  };
  const tags = (v: string | undefined) => (v || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 20);

  xmlEntries(xml, "anime").forEach((rec, i) => {
    const title = rec["series_title"];
    if (!title) return;
    const id = toInt(rec["series_animedb_id"]);
    items.push(
      baseItem({
        ref: `mal-a-${i + 1}`,
        mediaType: "anime",
        title: title.slice(0, 500),
        externalSource: "myanimelist",
        status: MAL_STATUS[(rec["my_status"] || "").toLowerCase()] ?? "plan_to_consume",
        rating: clampRating(toInt(rec["my_score"])),
        totalEpisodes: positive(rec["series_episodes"]),
        watchedEpisodes: toInt(rec["my_watched_episodes"]),
        startDate: toIsoDate(rec["my_start_date"]),
        endDate: toIsoDate(rec["my_finish_date"]),
        review: rec["my_comments"] ? rec["my_comments"].slice(0, 10000) : null,
        tags: tags(rec["my_tags"]),
        sources: id ? [{ name: "MyAnimeList", url: `https://myanimelist.net/anime/${id}`, sourceType: "web" }] : [],
      })
    );
  });
  xmlEntries(xml, "manga").forEach((rec, i) => {
    const title = rec["manga_title"];
    if (!title) return;
    const id = toInt(rec["manga_mangadb_id"]);
    items.push(
      baseItem({
        ref: `mal-m-${i + 1}`,
        mediaType: "manga",
        title: title.slice(0, 500),
        externalSource: "myanimelist",
        status: MAL_STATUS[(rec["my_status"] || "").toLowerCase()] ?? "plan_to_consume",
        rating: clampRating(toInt(rec["my_score"])),
        totalChapters: positive(rec["manga_chapters"]),
        readChapters: toInt(rec["my_read_chapters"]),
        startDate: toIsoDate(rec["my_start_date"]),
        endDate: toIsoDate(rec["my_finish_date"]),
        review: rec["my_comments"] ? rec["my_comments"].slice(0, 10000) : null,
        tags: tags(rec["my_tags"]),
        sources: id ? [{ name: "MyAnimeList", url: `https://myanimelist.net/manga/${id}`, sourceType: "web" }] : [],
      })
    );
  });
  return docsFor("myanimelist", items);
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

/** Which parser a text file belongs to, from its content (and file name as a hint). */
export function detectTextFormat(text: string, fileName = ""): ExternalFormat | null {
  const head = text.slice(0, 4000);
  if (/<myanimelist[\s>]/.test(head)) return "myanimelist";
  const firstLine = head.replace(/^﻿/, "").split(/\r?\n/, 1)[0] ?? "";
  if (/\bExclusive Shelf\b/.test(firstLine) || (/\bBook Id\b/.test(firstLine) && /\bTitle\b/.test(firstLine))) {
    return "goodreads";
  }
  if (/Letterboxd URI/.test(firstLine) || /^Letterboxd list export/.test(firstLine)) return "letterboxd";
  if (/letterboxd/i.test(fileName) && /\bName\b/.test(firstLine) && /\bYear\b/.test(firstLine)) return "letterboxd";
  return null;
}

/** Paths inside a Letterboxd export .zip worth reading. */
export function isLetterboxdZipEntry(path: string): boolean {
  const p = path.toLowerCase().replace(/\\/g, "/");
  if (!p.endsWith(".csv") || p.startsWith("__macosx/")) return false;
  const base = p.split("/").pop() ?? "";
  return LETTERBOXD_FILES.includes(base) || p.includes("lists/");
}
