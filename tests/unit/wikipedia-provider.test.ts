import { describe, it, expect, vi, afterEach } from "vitest";
import { searchWikipedia, stripDisambiguation, extractYear } from "@/lib/api/wikipedia";

describe("Wikipedia provider", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("strips disambiguation and finds the year", () => {
    expect(stripDisambiguation("Casino Royale (2006 film)")).toBe("Casino Royale");
    expect(stripDisambiguation("Iron Man 2")).toBe("Iron Man 2");
    expect(extractYear({ title: "Iron Man (2008 film)", description: "Marvel Studios film" })).toBe(2008);
    expect(extractYear({ title: "Casino Royale (novel)", description: "1953 novel by Ian Fleming" })).toBe(1953);
    expect(extractYear({ title: "Breaking Bad", extract: "Breaking Bad is a 2008 American series." })).toBe(2008);
    expect(extractYear({ title: "Untitled", description: "Film" })).toBeNull();
  });

  it("searches only articles with the category's infobox and maps them to results", async () => {
    const fetchMock = vi.fn(async (_url: string) =>
      new Response(
        JSON.stringify({
          query: {
            pages: [
              {
                pageid: 2,
                index: 2,
                title: "Casino Royale (1967 film)",
                description: "1967 James Bond spy parody film",
                extract: "Casino Royale is a 1967 spy parody film.",
                thumbnail: { source: "https://upload.wikimedia.org/wikipedia/en/b/b9/1967.jpg" },
              },
              {
                pageid: 1,
                index: 1,
                title: "Casino Royale (2006 film)",
                description: "2006 James Bond film by Martin Campbell",
                extract: "Casino Royale is a 2006 spy thriller film.",
                thumbnail: { source: "https://upload.wikimedia.org/wikipedia/en/2/2006.jpg" },
              },
              {
                pageid: 3,
                index: 3,
                title: "Bad Poster",
                description: "2001 film",
                thumbnail: { source: "javascript:alert(1)" },
              },
            ],
          },
        }),
        { status: 200 }
      )
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const results = await searchWikipedia("casino royale", "movie");

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.hostname).toBe("en.wikipedia.org");
    expect(url.searchParams.get("gsrsearch")).toBe('casino royale hastemplate:"Infobox film"');

    expect(results.map((r) => [r.title, r.year, r.externalSource, r.mediaType])).toEqual([
      ["Casino Royale", 2006, "wikipedia", "movie"],
      ["Casino Royale", 1967, "wikipedia", "movie"],
      ["Bad Poster", 2001, "wikipedia", "movie"],
    ]);
    expect(results[0].posterUrl).toBe("https://upload.wikimedia.org/wikipedia/en/2/2006.jpg");
    expect(results[0].overview).toContain("2006 spy thriller");
    expect(results[2].posterUrl).toBeNull();
  });

  it("uses the matching infobox for each category", async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({}), { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;
    for (const [type, box] of [
      ["tv", "Infobox television"],
      ["game", "Infobox video game"],
      ["novel", "Infobox book"],
    ] as const) {
      await searchWikipedia("x", type);
      const url = new URL(String(fetchMock.mock.calls.at(-1)?.[0]));
      expect(url.searchParams.get("gsrsearch")).toBe(`x hastemplate:"${box}"`);
    }
  });

  it("returns [] on errors and empty queries without throwing", async () => {
    global.fetch = vi.fn(async () => {
      throw new TypeError("network down");
    }) as unknown as typeof fetch;
    expect(await searchWikipedia("dune", "novel")).toEqual([]);
    expect(await searchWikipedia("   ", "movie")).toEqual([]);
  });
});
