import { describe, expect, it } from "vitest";
import { guessMediaTypeFromTab, guessTitleFromTab } from "../../extension/lib/title-clean.js";

describe("Extension Quick-Add tab title & type heuristics", () => {
  it("strips streaming/reading suffixes and episode labels without DOM scraping", () => {
    expect(guessTitleFromTab("Watch Frieren Episode 3 online free - Crunchyroll", "crunchyroll.com")).toBe("Frieren");
    expect(guessTitleFromTab("Dune (2021) - Netflix", "netflix.com")).toBe("Dune");
    expect(guessTitleFromTab("Berserk Chapter 120 - MangaDex", "mangadex.org")).toBe("Berserk");
    expect(guessTitleFromTab("Severance Season 2 Episode 4 | Apple TV", "tv.apple.com")).toBe("Severance");
  });

  it("guesses media categories across all six categories", () => {
    expect(guessMediaTypeFromTab("https://www.crunchyroll.com/watch/123", "Frieren")).toBe("anime");
    expect(guessMediaTypeFromTab("https://mangadex.org/chapter/1", "Berserk")).toBe("manga");
    expect(guessMediaTypeFromTab("https://www.royalroad.com/fiction/1", "Mother of Learning")).toBe("novel");
    expect(guessMediaTypeFromTab("https://store.steampowered.com/app/620/Portal_2/", "Portal 2")).toBe("game");
    expect(guessMediaTypeFromTab("https://example.com/watch", "Severance Season 2")).toBe("tv");
    expect(guessMediaTypeFromTab("https://example.com/movie", "Arrival")).toBe("movie");
  });
});
