/**
 * Extended Universal Import Parsers (100% local-only conversion to MLocker's
 * validated import document format).
 *
 * Adds: AniList (JSON), Trakt (JSON), Steam (CSV/JSON), StoryGraph (CSV),
 * Hardcover (CSV), Backloggd (CSV), Simkl (JSON), Netflix Viewing History (CSV),
 * Kindle My Clippings (.txt), and generic CSV/JSON exports.
 */

import { EXPORT_FORMAT, EXPORT_VERSION } from "./data-export";
import { csvRecords, ExternalImportError, toIsoDate, type RawImportItem } from "./external-import";

export type ExtendedImportFormat =
  | "anilist"
  | "trakt"
  | "steam"
  | "storygraph"
  | "hardcover"
  | "backloggd"
  | "simkl"
  | "netflix"
  | "kindle"
  | "generic_csv"
  | "generic_json";

function makeItem(
  over: Omit<Partial<RawImportItem>, "mediaType"> & Pick<RawImportItem, "ref" | "title" | "externalSource"> & { mediaType: string }
): RawImportItem {
  const validType = (["movie", "tv", "anime", "manga", "game", "novel"].includes(over.mediaType)
    ? over.mediaType
    : "movie") as RawImportItem["mediaType"];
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
    mediaType: validType,
  };
}

function wrap(format: ExtendedImportFormat, items: RawImportItem[]) {
  if (items.length === 0) throw new ExternalImportError("No titles were found in this file.");
  return {
    format,
    docs: {
      manifest: { format: EXPORT_FORMAT, version: EXPORT_VERSION },
      library: { items: items.slice(0, 20000) },
      collections: { collections: [] },
    },
  };
}

function clamp10(n: number | null | undefined): number | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  return Math.min(10, Math.round(n * 10) / 10);
}

function mapStatus(raw: string | undefined): string {
  const s = (raw ?? "").toLowerCase().trim();
  if (/complete|finish|read|watched|played/.test(s) && !/currently/.test(s)) return "completed";
  if (/progress|current|watching|reading|playing/.test(s)) return "in_progress";
  if (/hold|pause|backlog/.test(s)) return "on_hold";
  if (/drop|dnf|abandon/.test(s)) return "dropped";
  return "plan_to_consume";
}

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function fuzzyAniListDate(obj: unknown): string | null {
  if (!obj || typeof obj !== "object") return null;
  const d = obj as Record<string, unknown>;
  const y = Number(d.year);
  if (!Number.isFinite(y) || y < 1800 || y > 2200) return null;
  const m = Number(d.month);
  const day = Number(d.day);
  const mm = Number.isFinite(m) && m >= 1 && m <= 12 ? String(Math.floor(m)).padStart(2, "0") : "01";
  const dd = Number.isFinite(day) && day >= 1 && day <= 31 ? String(Math.floor(day)).padStart(2, "0") : "01";
  return `${Math.floor(y)}-${mm}-${dd}T00:00:00.000Z`;
}

function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (/^https:\/\//i.test(t) || /^http:\/\//i.test(t)) return t.slice(0, 1000);
  return null;
}

export function parseAniListJson(text: string) {
  const data = JSON.parse(text) as Record<string, unknown>;
  const lists = (data.MediaListCollection as { lists?: { entries?: Record<string, unknown>[] }[] } | undefined)?.lists
    ?? (Array.isArray(data.lists) ? (data.lists as { entries?: Record<string, unknown>[] }[]) : []);
  const items: RawImportItem[] = [];
  let i = 0;
  for (const list of lists) {
    for (const entry of list.entries ?? []) {
      const media = (entry.media ?? {}) as Record<string, unknown>;
      const titleObj = (media.title ?? {}) as Record<string, unknown>;
      const title = String(titleObj.english || titleObj.romaji || titleObj.native || "").trim();
      if (!title) continue;
      const isManga = String(media.type || "").toUpperCase() === "MANGA";
      const score = Number(entry.score ?? 0);
      const normScore = score > 10 ? score / 10 : score;
      const anilistId = Number(media.id);
      const repeat = Number(entry.repeat ?? 0);
      const coverObj = (media.coverImage ?? {}) as Record<string, unknown>;
      const posterUrl = safeHttpsUrl(coverObj.large ?? coverObj.medium);
      const rawDesc = typeof media.description === "string" ? stripHtmlTags(media.description).slice(0, 10000) : "";
      const sources = Number.isFinite(anilistId) && anilistId > 0
        ? [
            {
              name: "AniList",
              url: `https://anilist.co/${isManga ? "manga" : "anime"}/${Math.floor(anilistId)}`,
              sourceType: "web" as const,
            },
          ]
        : [];
      const tags: string[] = [];
      if (Number.isFinite(repeat) && repeat > 0) tags.push(isManga ? "reread" : "rewatch");

      items.push(
        makeItem({
          ref: `al-${++i}`,
          mediaType: isManga ? "manga" : "anime",
          title: title.slice(0, 500),
          externalSource: "anilist",
          posterUrl,
          overview: rawDesc || null,
          year: typeof media.seasonYear === "number" ? media.seasonYear : null,
          genres: Array.isArray(media.genres) ? media.genres.map(String).slice(0, 12) : [],
          status: mapStatus(String(entry.status || "")),
          rating: clamp10(normScore),
          totalEpisodes: !isManga && typeof media.episodes === "number" ? media.episodes : null,
          watchedEpisodes: !isManga && typeof entry.progress === "number" ? entry.progress : null,
          totalChapters: isManga && typeof media.chapters === "number" ? media.chapters : null,
          readChapters: isManga && typeof entry.progress === "number" ? entry.progress : null,
          startDate: fuzzyAniListDate(entry.startedAt),
          endDate: fuzzyAniListDate(entry.completedAt),
          review: typeof entry.notes === "string" && entry.notes.trim() ? entry.notes.trim().slice(0, 10000) : null,
          tags,
          sources,
        })
      );
    }
  }
  return wrap("anilist", items);
}

export function parseTraktJson(text: string) {
  const data: unknown = JSON.parse(text);
  const rows: Record<string, unknown>[] = [];
  if (Array.isArray(data)) {
    for (const r of data) {
      if (r && typeof r === "object") rows.push(r as Record<string, unknown>);
    }
  } else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    for (const key of ["watched_movies", "watched_shows", "movies", "shows", "ratings", "watchlist", "history"]) {
      const bucket = obj[key];
      if (!Array.isArray(bucket)) continue;
      for (const r of bucket) {
        if (!r || typeof r !== "object") continue;
        const rec = r as Record<string, unknown>;
        rows.push(key === "watchlist" && !rec.listed_at ? { ...rec, listed_at: "1970-01-01T00:00:00Z" } : rec);
      }
    }
  }

  const byKey = new Map<string, RawImportItem>();
  let idx = 0;
  for (const row of rows) {
    const movie = row.movie as Record<string, unknown> | undefined;
    const show = row.show as Record<string, unknown> | undefined;
    const target = movie ?? show;
    const title = target ? String(target.title || "").trim() : "";
    if (!title) continue;
    const mediaType = movie ? "movie" : "tv";
    const year = typeof target?.year === "number" ? target.year : null;
    const key = `${mediaType}|${title.toLowerCase()}|${year ?? ""}`;
    const ids = (target?.ids ?? {}) as Record<string, unknown>;
    const slug = typeof ids.slug === "string" && ids.slug.trim() ? ids.slug.trim() : null;
    const traktUrl = slug
      ? `https://trakt.tv/${movie ? "movies" : "shows"}/${encodeURIComponent(slug)}`
      : null;
    const rating = clamp10(typeof row.rating === "number" ? row.rating : null);
    const endDate = toIsoDate(String(row.last_watched_at || row.watched_at || ""));
    const isWatchlistOnly = Boolean(row.listed_at && !row.last_watched_at && !row.watched_at && !rating);

    const existing = byKey.get(key);
    if (existing) {
      if (rating !== null && existing.rating === null) existing.rating = rating;
      if (endDate && !existing.endDate) existing.endDate = endDate;
      if (!isWatchlistOnly && existing.status === "plan_to_consume") existing.status = "completed";
      if (traktUrl && existing.sources.length === 0) {
        existing.sources.push({ name: "Trakt", url: traktUrl, sourceType: "web" as const });
      }
      continue;
    }

    idx += 1;
    byKey.set(
      key,
      makeItem({
        ref: `trakt-${idx}`,
        mediaType,
        title: title.slice(0, 500),
        externalSource: "trakt",
        year,
        status: isWatchlistOnly ? "plan_to_consume" : "completed",
        rating,
        endDate,
        sources: traktUrl ? [{ name: "Trakt", url: traktUrl, sourceType: "web" as const }] : [],
      })
    );
  }
  return wrap("trakt", [...byKey.values()]);
}

export function parseSimklJson(text: string) {
  const data = JSON.parse(text) as Record<string, unknown>;
  const items: RawImportItem[] = [];
  let idx = 0;
  for (const [bucket, type] of [["movies", "movie"], ["shows", "tv"], ["anime", "anime"]] as const) {
    const arr = Array.isArray(data[bucket]) ? (data[bucket] as Record<string, unknown>[]) : [];
    for (const row of arr) {
      const target = (row.movie ?? row.show ?? row.anime ?? row) as Record<string, unknown>;
      const title = String(target.title || "").trim();
      if (!title) continue;
      items.push(
        makeItem({
          ref: `simkl-${++idx}`,
          mediaType: type,
          title: title.slice(0, 500),
          externalSource: "simkl",
          year: typeof target.year === "number" ? target.year : null,
          status: mapStatus(String(row.status || "")),
          rating: clamp10(typeof row.user_rating === "number" ? row.user_rating : null),
        })
      );
    }
  }
  return wrap("simkl", items);
}

export function parseStoryGraphCsv(text: string) {
  const recs = csvRecords(text);
  const items = recs
    .map((r, i) => {
      const title = (r["Title"] || "").trim();
      if (!title) return null;
      const readCount = Number.parseInt(r["Read Count"] || "0", 10);
      const tags = (r["Moods"] || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 9);
      if (Number.isFinite(readCount) && readCount > 1 && !tags.some((t) => t.toLowerCase() === "reread")) {
        tags.push("reread");
      }
      const rawDate = (r["Last Date Read"] || r["Dates Read"] || "").split("-").pop()?.trim() || "";
      const isbn = (r["ISBN/UID"] || "").trim();
      const sources = isbn && /^[a-z0-9-]{8,40}$/i.test(isbn)
        ? [{ name: "StoryGraph", url: `https://app.thestorygraph.com/books/${encodeURIComponent(isbn)}`, sourceType: "web" as const }]
        : [];
      return makeItem({
        ref: `sg-${i + 1}`,
        mediaType: "novel",
        title: title.slice(0, 500),
        externalSource: "storygraph",
        overview: r["Authors"] ? `By ${r["Authors"]}` : null,
        status: mapStatus(r["Read Status"]),
        rating: clamp10(Number.parseFloat(r["Star Rating"] || "0") * 2),
        review: r["Review"] ? r["Review"].slice(0, 10000) : null,
        endDate: toIsoDate(rawDate),
        tags,
        sources,
      });
    })
    .filter((x): x is RawImportItem => x !== null);
  return wrap("storygraph", items);
}

export function parseHardcoverCsv(text: string) {
  const recs = csvRecords(text);
  const items = recs
    .map((r, i) => {
      const title = (r["title"] || r["Title"] || "").trim();
      if (!title) return null;
      const ratingRaw = Number.parseFloat(r["rating"] || r["Rating"] || "0");
      return makeItem({
        ref: `hc-${i + 1}`,
        mediaType: "novel",
        title: title.slice(0, 500),
        externalSource: "hardcover",
        status: mapStatus(r["status"] || r["Status"]),
        rating: clamp10(ratingRaw <= 5 ? ratingRaw * 2 : ratingRaw),
        review: (r["review"] || r["Review"] || "").slice(0, 10000) || null,
      });
    })
    .filter((x): x is RawImportItem => x !== null);
  return wrap("hardcover", items);
}

export function parseBackloggdCsv(text: string) {
  const recs = csvRecords(text);
  const items = recs
    .map((r, i) => {
      const title = (r["Name"] || r["Title"] || r["Game"] || "").trim();
      if (!title) return null;
      const ratingRaw = Number.parseFloat(r["Rating"] || "0");
      return makeItem({
        ref: `bl-${i + 1}`,
        mediaType: "game",
        title: title.slice(0, 500),
        externalSource: "backloggd",
        status: mapStatus(r["Status"] || r["Played"]),
        rating: clamp10(ratingRaw <= 5 ? ratingRaw * 2 : ratingRaw),
        review: (r["Review"] || "").slice(0, 10000) || null,
      });
    })
    .filter((x): x is RawImportItem => x !== null);
  return wrap("backloggd", items);
}

export function parseSteamExport(text: string) {
  const trimmed = text.trim();
  const items: RawImportItem[] = [];
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    const games: Record<string, unknown>[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as Record<string, unknown>).games)
        ? ((parsed as Record<string, unknown>).games as Record<string, unknown>[])
        : Array.isArray(((parsed as Record<string, unknown>).response as Record<string, unknown> | undefined)?.games)
          ? ((((parsed as Record<string, unknown>).response as Record<string, unknown>).games) as Record<string, unknown>[])
          : [];
    games.forEach((g, i) => {
      const title = String(g.name || g.title || "").trim();
      if (!title) return;
      const mins = Number(g.playtime_forever ?? g.minutes ?? 0);
      const hours = Number.isFinite(mins) && mins > 0 ? Math.round((mins / 60) * 10) / 10 : null;
      const appId = Number(g.appid ?? g.app_id ?? 0);
      const sources = Number.isFinite(appId) && appId > 0
        ? [{ name: "Steam", url: `https://store.steampowered.com/app/${Math.floor(appId)}`, sourceType: "web" as const }]
        : [];
      items.push(
        makeItem({
          ref: `steam-${i + 1}`,
          mediaType: "game",
          title: title.slice(0, 500),
          externalSource: "steam",
          status: hours && hours > 0 ? "in_progress" : "plan_to_consume",
          hoursPlayed: hours,
          sources,
        })
      );
    });
  } else {
    csvRecords(text).forEach((r, i) => {
      const title = (r["Name"] || r["Game"] || r["name"] || "").trim();
      if (!title) return;
      const hrs = Number.parseFloat(r["Hours"] || r["Hours Played"] || r["playtime_hours"] || r["Playtime"] || "0");
      const appId = Number.parseInt(r["AppID"] || r["appid"] || "0", 10);
      const sources = Number.isFinite(appId) && appId > 0
        ? [{ name: "Steam", url: `https://store.steampowered.com/app/${appId}`, sourceType: "web" as const }]
        : [];
      items.push(
        makeItem({
          ref: `steam-${i + 1}`,
          mediaType: "game",
          title: title.slice(0, 500),
          externalSource: "steam",
          status: hrs > 0 ? "in_progress" : "plan_to_consume",
          hoursPlayed: Number.isFinite(hrs) && hrs > 0 ? hrs : null,
          sources,
        })
      );
    });
  }
  return wrap("steam", items);
}

export function parseNetflixCsv(text: string) {
  const recs = csvRecords(text);
  const seen = new Set<string>();
  const items: RawImportItem[] = [];
  recs.forEach((r, i) => {
    const raw = (r["Title"] || "").trim();
    if (!raw) return;
    const parts = raw.split(":");
    const isSeries = parts.length >= 2 && /season|episode|part|chapter/i.test(raw);
    const title = isSeries ? parts[0].trim() : raw;
    const key = `${isSeries ? "tv" : "movie"}|${title.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(
      makeItem({
        ref: `nf-${i + 1}`,
        mediaType: isSeries ? "tv" : "movie",
        title: title.slice(0, 500),
        externalSource: "netflix",
        status: "completed",
        endDate: toIsoDate(r["Date"]),
      })
    );
  });
  return wrap("netflix", items);
}

export function parseKindleClippings(text: string) {
  const blocks = text.split("==========");
  const seen = new Map<string, string[]>();
  for (const block of blocks) {
    const lines = block.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    const bookTitle = lines[0].replace(/\([^)]*\)\s*$/, "").trim();
    if (!bookTitle) continue;
    const noteBody = lines.slice(2).join(" ").trim();
    const list = seen.get(bookTitle) ?? [];
    if (noteBody && list.length < 5) list.push(noteBody);
    seen.set(bookTitle, list);
  }
  const items = [...seen.entries()].map(([title, notes], i) =>
    makeItem({
      ref: `kd-${i + 1}`,
      mediaType: "novel",
      title: title.slice(0, 500),
      externalSource: "kindle",
      status: "completed",
      review: notes.length ? notes.join("\n\n").slice(0, 10000) : null,
      tags: ["kindle"],
    })
  );
  return wrap("kindle", items);
}

export function parseGenericImport(text: string, fileName = "") {
  const trimmed = text.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const data = JSON.parse(trimmed);
    const arr: Record<string, unknown>[] = Array.isArray(data)
      ? data
      : Array.isArray((data as Record<string, unknown>).items)
        ? ((data as Record<string, unknown>).items as Record<string, unknown>[])
        : [];
    const items = arr
      .map((r, i) => {
        const title = String(r.title || r.Title || r.name || r.Name || "").trim();
        if (!title) return null;
        return makeItem({
          ref: `gen-${i + 1}`,
          mediaType: String(r.mediaType || r.type || r.category || "movie").toLowerCase(),
          title: title.slice(0, 500),
          externalSource: "generic",
          status: mapStatus(String(r.status || "")),
          rating: clamp10(Number(r.rating ?? 0)),
          year: Number.isFinite(Number(r.year)) && Number(r.year) >= 1800 ? Number(r.year) : null,
        });
      })
      .filter((x): x is RawImportItem => x !== null);
    return wrap("generic_json", items);
  }

  const recs = csvRecords(text);
  const items = recs
    .map((r, i) => {
      const title = (r["title"] || r["Title"] || r["name"] || r["Name"] || "").trim();
      if (!title) return null;
      return makeItem({
        ref: `gencsv-${i + 1}`,
        mediaType: (r["mediaType"] || r["type"] || r["category"] || (/game/i.test(fileName) ? "game" : "movie")).toLowerCase(),
        title: title.slice(0, 500),
        externalSource: "generic",
        status: mapStatus(r["status"] || r["Status"]),
        rating: clamp10(Number.parseFloat(r["rating"] || r["Rating"] || "0")),
      });
    })
    .filter((x): x is RawImportItem => x !== null);
  return wrap("generic_csv", items);
}

export function detectExtendedFormat(text: string, fileName = ""): ExtendedImportFormat | null {
  const fn = fileName.toLowerCase();
  const head = text.slice(0, 4000);
  if (head.includes("==========") && /Your Highlight|Your Note|Your Bookmark/i.test(head)) return "kindle";
  if (fn.endsWith(".json") || head.trimStart().startsWith("{") || head.trimStart().startsWith("[")) {
    if (/"MediaListCollection"/.test(head) || fn.includes("anilist")) return "anilist";
    if (fn.includes("trakt") || /"last_watched_at"|"listed_at"|"watched_movies"|"watched_shows"/.test(head)) return "trakt";
    if (fn.includes("simkl") || /"user_rating"/.test(head)) return "simkl";
    if (fn.includes("steam") || /"playtime_forever"/.test(head)) return "steam";
    return "generic_json";
  }
  const firstLine = head.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  if (/Read Status/.test(firstLine) && /Star Rating/.test(firstLine)) return "storygraph";
  if (fn.includes("hardcover")) return "hardcover";
  if (fn.includes("backloggd") || (/Backlog/.test(firstLine) && /Game/.test(firstLine))) return "backloggd";
  if (fn.includes("netflix") || (firstLine.trim() === "Title,Date")) return "netflix";
  if (fn.includes("steam") || /playtime_hours/i.test(firstLine)) return "steam";
  if (/,/.test(firstLine) && /title|name/i.test(firstLine)) return "generic_csv";
  return null;
}

export function parseExtendedImport(format: ExtendedImportFormat, text: string, fileName = "") {
  switch (format) {
    case "anilist": return parseAniListJson(text);
    case "trakt": return parseTraktJson(text);
    case "simkl": return parseSimklJson(text);
    case "storygraph": return parseStoryGraphCsv(text);
    case "hardcover": return parseHardcoverCsv(text);
    case "backloggd": return parseBackloggdCsv(text);
    case "steam": return parseSteamExport(text);
    case "netflix": return parseNetflixCsv(text);
    case "kindle": return parseKindleClippings(text);
    case "generic_json":
    case "generic_csv":
      return parseGenericImport(text, fileName);
  }
}
