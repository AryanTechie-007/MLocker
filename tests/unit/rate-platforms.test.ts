import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildRatePlatformLinks, type PlatformRefInput } from "@/lib/domain/rate-platforms";

interface FixtureCase {
  name: string;
  mediaType: string;
  title: string;
  providerRefs: PlatformRefInput[];
  expectedUrls: Record<string, string>;
}

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/rate-platforms-v56.json"), "utf-8")
) as { directCases: FixtureCase[] };

describe("rate-platforms v5.6 (shared fixture parity)", () => {
  it("resolves direct provider URLs, search fallbacks, and blocks unsafe schemes", () => {
    for (const c of fixture.directCases) {
      const links = buildRatePlatformLinks(c.mediaType, c.title, c.providerRefs);
      const map = Object.fromEntries(links.map((l) => [l.platform, l.url]));
      expect(map, c.name).toEqual(c.expectedUrls);
    }

    const movieLinks = buildRatePlatformLinks("movie", "Inception", [
      { provider: "imdb", externalId: "tt1375666", url: null },
    ]);
    expect(movieLinks.find((l) => l.platform === "imdb")?.isDirect).toBe(true);
    expect(movieLinks.find((l) => l.platform === "letterboxd")?.isDirect).toBe(false);

    expect(buildRatePlatformLinks("movie", "   ")).toEqual([]);
  });
});
