import { describe, it, expect } from "vitest";
import { zipSync, strToU8, gzipSync } from "fflate";
import {
  parseCsv,
  csvRecords,
  parseLetterboxd,
  parseLetterboxdList,
  parseGoodreads,
  parseMyAnimeList,
  splitSeries,
  detectTextFormat,
  toIsoDate,
  ExternalImportError,
} from "@/lib/domain/external-import";
import { readImportFile } from "@/lib/import-file";

const LB_WATCHED = "Date,Name,Year,Letterboxd URI\n2024-01-02,Dune,2021,https://boxd.it/aaa\n2024-02-03,\"Crouching Tiger, Hidden Dragon\",2000,https://boxd.it/bbb\n";
const LB_WATCHLIST = "Date,Name,Year,Letterboxd URI\n2023-05-01,Dune,2021,https://boxd.it/aaa\n2023-06-01,Past Lives,2023,https://boxd.it/ccc\n";
const LB_RATINGS = "Date,Name,Year,Letterboxd URI,Rating\n2024-01-02,Dune,2021,https://boxd.it/aaa,4.5\n";
const LB_DIARY =
  "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-01-03,Dune,2021,https://boxd.it/d1,4.5,,\"imax, sci-fi\",2024-01-02\n";
const LB_REVIEWS =
  "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2024-01-03,Dune,2021,https://boxd.it/r1,4.5,,\"Big, loud,\nand \"\"great\"\"\",,2024-01-02\n";
const LB_LIKES = "Date,Name,Year,Letterboxd URI\n2024-01-05,Dune,2021,https://boxd.it/aaa\n";
const LB_LIST =
  "Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-01-01,Desert films,,https://boxd.it/list,Sand everywhere\n\nPosition,Name,Year,URL,Description\n1,Dune,2021,https://boxd.it/aaa,\n2,Lawrence of Arabia,1962,https://boxd.it/lll,\n";

const GOODREADS =
  "Book Id,Title,Author,My Rating,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Exclusive Shelf,My Review\n" +
  "2767052,\"The Hunger Games (The Hunger Games, #1)\",Suzanne Collins,5,2010,2008,2020/03/04,2019/01/02,\"favorites, read\",read,Loved it<br/>a lot\n" +
  "1,Dune,Frank Herbert,0,2005,1965,,2022/02/02,,to-read,\n" +
  "2,Abandoned Book,Someone,2,2001,,,2022/02/02,,did-not-finish,\n";

const MAL = `<?xml version="1.0" encoding="UTF-8" ?>
<myanimelist>
  <myinfo><user_export_type>1</user_export_type></myinfo>
  <anime>
    <series_animedb_id>52991</series_animedb_id>
    <series_title><![CDATA[Sousou no Frieren]]></series_title>
    <series_episodes>28</series_episodes>
    <my_watched_episodes>12</my_watched_episodes>
    <my_start_date>2023-10-01</my_start_date>
    <my_finish_date>0000-00-00</my_finish_date>
    <my_score>9</my_score>
    <my_status>Watching</my_status>
    <my_comments><![CDATA[]]></my_comments>
    <my_tags><![CDATA[cozy, elves]]></my_tags>
  </anime>
  <anime>
    <series_animedb_id>1</series_animedb_id>
    <series_title>Cowboy Bebop &amp; Friends</series_title>
    <series_episodes>0</series_episodes>
    <my_score>0</my_score>
    <my_status>6</my_status>
  </anime>
  <manga>
    <manga_mangadb_id>2</manga_mangadb_id>
    <manga_title><![CDATA[Berserk]]></manga_title>
    <manga_chapters>0</manga_chapters>
    <my_read_chapters>100</my_read_chapters>
    <my_score>10</my_score>
    <my_status>On-Hold</my_status>
  </manga>
</myanimelist>`;

describe("CSV parsing", () => {
  it("handles quotes, embedded commas, newlines, CRLF and a BOM", () => {
    const rows = parseCsv('\uFEFFa,b\r\n"x, y","line1\nline2"\r\n"say ""hi""",\n');
    expect(rows).toEqual([
      ["a", "b"],
      ["x, y", "line1\nline2"],
      ['say "hi"', ""],
    ]);
  });

  it("maps rows to header names", () => {
    expect(csvRecords("Name,Year\nDune,2021\n")).toEqual([{ Name: "Dune", Year: "2021" }]);
  });
});

describe("Letterboxd", () => {
  const result = parseLetterboxd({
    "watched.csv": LB_WATCHED,
    "watchlist.csv": LB_WATCHLIST,
    "ratings.csv": LB_RATINGS,
    "diary.csv": LB_DIARY,
    "reviews.csv": LB_REVIEWS,
    "likes/films.csv": LB_LIKES,
    "lists/desert-films.csv": LB_LIST,
  });
  const items = result.docs.library.items;
  const dune = items.find((i) => i.title === "Dune")!;

  it("merges every file into one entry per film", () => {
    expect(result.format).toBe("letterboxd");
    expect(items.filter((i) => i.title === "Dune")).toHaveLength(1);
    expect(items.map((i) => i.title).sort()).toEqual(
      ["Crouching Tiger, Hidden Dragon", "Dune", "Lawrence of Arabia", "Past Lives"].sort()
    );
  });

  it("carries status, rating, dates, review, tags and favourites", () => {
    expect(dune).toMatchObject({
      mediaType: "movie",
      status: "completed",
      rating: 9,
      year: 2021,
      isFavorite: true,
      externalId: null,
      posterUrl: null,
      externalSource: "letterboxd",
      review: 'Big, loud,\nand "great"',
      tags: ["imax", "sci-fi"],
      endDate: "2024-01-02T00:00:00.000Z",
      createdAt: "2023-05-01T00:00:00.000Z",
    });
    expect(dune.sources[0]).toEqual({ name: "Letterboxd", url: "https://boxd.it/aaa", sourceType: "web" });
    expect(items.find((i) => i.title === "Past Lives")!.status).toBe("plan_to_consume");
  });

  it("turns lists into collections in list order", () => {
    const [list] = result.docs.collections.collections;
    expect(list.name).toBe("Desert films");
    expect(list.description).toBe("Sand everywhere");
    const titles = list.items.map((m) => items.find((i) => i.ref === m.mediaRef)!.title);
    expect(titles).toEqual(["Dune", "Lawrence of Arabia"]);
  });

  it("parses a list header block", () => {
    expect(parseLetterboxdList(LB_LIST)?.films).toHaveLength(2);
    expect(parseLetterboxdList("Name,Year\nDune,2021")).toBeNull();
  });

  it("refuses a file with no films", () => {
    expect(() => parseLetterboxd({ "watched.csv": "Date,Name,Year\n" })).toThrow(ExternalImportError);
  });
});

describe("Goodreads", () => {
  const items = parseGoodreads(GOODREADS).docs.library.items;

  it("maps shelves, ratings, years, series and links", () => {
    expect(items[0]).toMatchObject({
      mediaType: "novel",
      title: "The Hunger Games",
      year: 2008,
      status: "completed",
      rating: 10,
      overview: "By Suzanne Collins",
      review: "Loved it\na lot",
      endDate: "2020-03-04T00:00:00.000Z",
      tags: ["The Hunger Games #1", "favorites"],
    });
    expect(items[0].sources[0].url).toBe("https://www.goodreads.com/book/show/2767052");
    expect(items[1]).toMatchObject({ title: "Dune", year: 1965, status: "plan_to_consume", rating: null });
    expect(items[2].status).toBe("dropped");
  });

  it("splits series suffixes only when they look like one", () => {
    expect(splitSeries("Dune (Dune Chronicles, #1)")).toEqual({ title: "Dune", series: "Dune Chronicles #1" });
    expect(splitSeries("Lolita (Penguin Classics)")).toEqual({ title: "Lolita (Penguin Classics)", series: null });
  });

  it("refuses a CSV that isn't a Goodreads export", () => {
    expect(() => parseGoodreads("Name,Year\nDune,2021\n")).toThrow(ExternalImportError);
  });
});

describe("MyAnimeList", () => {
  const items = parseMyAnimeList(MAL).docs.library.items;

  it("reads anime and manga with progress, scores and statuses", () => {
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      mediaType: "anime",
      title: "Sousou no Frieren",
      status: "in_progress",
      rating: 9,
      totalEpisodes: 28,
      watchedEpisodes: 12,
      startDate: "2023-10-01T00:00:00.000Z",
      endDate: null,
      tags: ["cozy", "elves"],
    });
    expect(items[0].sources[0].url).toBe("https://myanimelist.net/anime/52991");
    expect(items[1]).toMatchObject({ title: "Cowboy Bebop & Friends", status: "plan_to_consume", rating: null, totalEpisodes: null });
    expect(items[2]).toMatchObject({ mediaType: "manga", title: "Berserk", status: "on_hold", rating: 10, readChapters: 100 });
  });

  it("refuses DOCTYPE / entity declarations", () => {
    const evil = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><myanimelist><anime><series_title>&a;</series_title></anime></myanimelist>`;
    expect(() => parseMyAnimeList(evil)).toThrow(/DOCTYPE/);
  });

  it("ignores MAL's zero dates", () => {
    expect(toIsoDate("0000-00-00")).toBeNull();
    expect(toIsoDate("2024/3/5")).toBe("2024-03-05T00:00:00.000Z");
  });
});

describe("format detection and readImportFile", () => {
  it("detects each text format", () => {
    expect(detectTextFormat(GOODREADS, "goodreads_library_export.csv")).toBe("goodreads");
    expect(detectTextFormat(MAL, "animelist.xml")).toBe("myanimelist");
    expect(detectTextFormat(LB_WATCHED, "watched.csv")).toBe("letterboxd");
    expect(detectTextFormat("hello world", "notes.txt")).toBeNull();
  });

  it("reads a Letterboxd export zip", () => {
    const zip = zipSync({
      "letterboxd-me/watched.csv": strToU8(LB_WATCHED),
      "letterboxd-me/lists/desert-films.csv": strToU8(LB_LIST),
      "letterboxd-me/profile.csv": strToU8("Username\nme\n"),
    });
    const { format, parsed } = readImportFile(zip, "letterboxd-me.zip");
    expect(format).toBe("letterboxd");
    expect(parsed.items.length).toBe(3);
    expect(parsed.collections).toHaveLength(1);
  });

  it("reads a gzipped MAL export and a plain Goodreads CSV", () => {
    expect(readImportFile(gzipSync(strToU8(MAL)), "animelist_123.xml.gz").format).toBe("myanimelist");
    expect(readImportFile(strToU8(GOODREADS), "export.csv").format).toBe("goodreads");
  });

  it("rejects files it doesn't recognise", () => {
    expect(() => readImportFile(strToU8("just some text"), "notes.txt")).toThrow(/doesn't recognise/);
    expect(() => readImportFile(zipSync({ "readme.txt": strToU8("hi") }), "x.zip")).toThrow(/doesn't recognise/);
    expect(() => readImportFile(new Uint8Array(), "x.csv")).toThrow(/empty/);
  });
});
