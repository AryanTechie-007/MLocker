import { describe, it, expect } from "vitest";
import {
  pickReplacementCover,
  normalizeTitle,
  posterHost,
  type CoverCandidate,
} from "@/lib/domain/cover-fallback";

const OL = "https://covers.openlibrary.org/b/id/7316188-L.jpg";
const apple = (n: number) => `https://is1-ssl.mzstatic.com/image/thumb/book${n}/600x900bb.jpg`;

const book = (title: string, year: number | null, posterUrl: string | null, mediaType = "novel"): CoverCandidate => ({
  title,
  year,
  posterUrl,
  mediaType,
});

describe("cover fallback: normalizeTitle / posterHost", () => {
  it("ignores case, apostrophes, punctuation and accents", () => {
    expect(normalizeTitle("Daddy's Little Girl")).toBe("daddys little girl");
    expect(normalizeTitle("Daddy’s little girl")).toBe("daddys little girl");
    expect(normalizeTitle("Pokémon: Red & Blue")).toBe("pokemon red and blue");
  });

  it("returns the host only for http(s) URLs", () => {
    expect(posterHost(OL)).toBe("covers.openlibrary.org");
    expect(posterHost("javascript:alert(1)")).toBeNull();
    expect(posterHost("not a url")).toBeNull();
    expect(posterHost(null)).toBeNull();
  });
});

describe("cover fallback: pickReplacementCover", () => {
  const target = { title: "Daddy’s little girl", year: 2002, mediaType: "novel", posterUrl: OL };

  it("picks the same title from the matching year when several works share the title", () => {
    const candidates = [
      book("Daddy's Little Girl", 2023, apple(1)),
      book("Daddy's Little Girl (Free snippet)", 2014, apple(2)),
      book("Daddy's Little Girl", 2002, apple(3)),
    ];
    expect(pickReplacementCover(target, candidates)).toBe(apple(3));
  });

  it("returns null rather than a different work's cover", () => {
    const candidates = [book("Daddy's Little Girl", 2023, apple(1)), book("Daddy's Gone A Hunting", 2002, apple(2))];
    expect(pickReplacementCover(target, candidates)).toBeNull();
  });

  it("accepts a year one off (edition dates) and a subtitle, preferring the exact title", () => {
    const red = { title: "Red Rising", year: 2014, mediaType: "novel", posterUrl: OL };
    expect(pickReplacementCover(red, [book("Red Rising: Book 1 of the Red Rising Saga", 2014, apple(1))])).toBe(apple(1));
    expect(pickReplacementCover(red, [book("Red Rising", 2015, apple(2))])).toBe(apple(2));
    expect(
      pickReplacementCover(red, [book("Red Rising: Book 1", 2014, apple(1)), book("Red Rising", 2014, apple(2))])
    ).toBe(apple(2));
  });

  it("skips candidates hosted on the failing host, the same URL, other media types, and non-http URLs", () => {
    const candidates = [
      book("Daddy's Little Girl", 2002, "https://covers.openlibrary.org/b/id/1-L.jpg"),
      book("Daddy's Little Girl", 2002, OL),
      book("Daddy's Little Girl", 2002, apple(1), "movie"),
      book("Daddy's Little Girl", 2002, "javascript:alert(1)"),
      book("Daddy's Little Girl", 2002, null),
    ];
    expect(pickReplacementCover(target, candidates)).toBeNull();
  });

  it("treats book and novel as the same type", () => {
    expect(pickReplacementCover({ ...target, mediaType: "book" }, [book("Daddy's Little Girl", 2002, apple(1))])).toBe(apple(1));
  });

  it("requires an exact title when only one side has a year", () => {
    const noYear = { title: "Red Rising", year: null, mediaType: "novel", posterUrl: OL };
    expect(pickReplacementCover(noYear, [book("Red Rising: Book 1", 2014, apple(1))])).toBeNull();
    expect(pickReplacementCover(noYear, [book("Red Rising", 2014, apple(2))])).toBe(apple(2));
  });

  it("does not treat a short title as a prefix of longer ones", () => {
    const it2 = { title: "It", year: 1986, mediaType: "novel", posterUrl: OL };
    expect(pickReplacementCover(it2, [book("It Ends with Us", 1986, apple(1))])).toBeNull();
  });

  it("works for items that never had a poster", () => {
    expect(
      pickReplacementCover({ title: "Red Rising", year: 2014, mediaType: "novel", posterUrl: null }, [
        book("Red Rising", 2014, OL),
      ])
    ).toBe(OL);
  });
});
