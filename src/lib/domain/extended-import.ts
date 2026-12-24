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
  if (/complete|finish|read|watched|played/.test(s)) return "completed";
  if (/progress|current|watching|reading|playing/.test(s)) return "in_progress";
  if (/hold|pause|backlog/.test(s)) return "on_hold";
  if (/drop|dnf|abandon/.test(s)) return "dropped";
  return "plan_to_consume";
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
      items.push(
        makeItem({
          ref: `al-${++i}`,
          mediaType: isManga ? "manga" : "anime",
          title: title.slice(0, 500),
          externalSource: "anilist",
          year: typeof media.seasonYear === "number" ? media.seasonYear : null,
          genres: Array.isArray(media.genres) ? media.genres.map(String).slice(0, 12) : [],
          status: mapStatus(String(entry.status || "")),
          rating: clamp10(normScore),
          totalEpisodes: !isManga && typeof media.episodes === "number" ? media.episodes : null,
          watchedEpisodes: !isManga && typeof entry.progress === "number" ? entry.progress : null,
          totalChapters: isManga && typeof media.chapters === "number" ? media.chapters : null,
          readChapters: isManga && typeof entry.progress === "number" ? entry.progress : null,
          review: typeof entry.notes === "string" && entry.notes.trim() ? entry.notes.trim().slice(0, 10000) : null,
        })
      );
    }
  }
  return wrap("anilist", items);
}

export function parseTraktJson(text: string) {
  const data = JSON.parse(text);
  const rows: Record<string, unknown>[] = Array.isArray(data) ? data : [];
  const items: RawImportItem[] = [];
  rows.forEach((row, idx) => {
    const movie = row.movie as Record<string, unknown> | undefined;
    const show = row.show as Record<string, unknown> | undefined;
    const target = movie ?? show;
    const title = target ? String(target.title || "").trim() : "";
    if (!title) return;
    items.push(
      makeItem({
        ref: `trakt-${idx + 1}`,
        mediaType: movie ? "movie" : "tv",
        title: title.slice(0, 500),
        externalSource: "trakt",
        year: typeof target?.year === "number" ? target.year : null,
        status: row.listed_at && !row.last_watched_at && !row.watched_at ? "plan_to_consume" : "completed",
        rating: clamp10(typeof row.rating === "number" ? row.rating : null),
        endDate: toIsoDate(String(row.last_watched_at || row.watched_at || "")),
      })
    );
  });
  return wrap("trakt", items);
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
      return makeItem({
        ref: `sg-${i + 1}`,
        mediaType: "novel",
        title: title.slice(0, 500),
        externalSource: "storygraph",
        overview: r["Authors"] ? `By ${r["Authors"]}` : null,
        status: mapStatus(r["Read Status"]),
        rating: clamp10(Number.parseFloat(r["Star Rating"] || "0") * 2),
        review: r["Review"] ? r["Review"].slice(0, 10000) : null,
        endDate: toIsoDate(r["Last Date Read"]),
        tags: (r["Moods"] || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10),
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
      items.push(
        makeItem({
          ref: `steam-${i + 1}`,
          mediaType: "game",
          title: title.slice(0, 500),
          externalSource: "steam",
          status: hours && hours > 0 ? "in_progress" : "plan_to_consume",
          hoursPlayed: hours,
        })
      );
    });
  } else {
    csvRecords(text).forEach((r, i) => {
      const title = (r["Name"] || r["Game"] || r["name"] || "").trim();
      if (!title) return;
      const hrs = Number.parseFloat(r["Hours"] || r["playtime_hours"] || "0");
      items.push(
        makeItem({
          ref: `steam-${i + 1}`,
          mediaType: "game",
          title: title.slice(0, 500),
          externalSource: "steam",
          status: hrs > 0 ? "in_progress" : "plan_to_consume",
          hoursPlayed: Number.isFinite(hrs) && hrs > 0 ? hrs : null,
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
    if (fn.includes("trakt") || /"last_watched_at"|"listed_at"/.test(head)) return "trakt";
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
