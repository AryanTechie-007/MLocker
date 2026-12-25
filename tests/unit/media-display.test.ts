import { describe, it, expect } from "vitest";
import {
  extractStoredProviders,
  formatMediaCardMeta,
  getMediaProgress,
  getQuickIncrementSpec,
  normalizeMediaType,
} from "@/lib/media-display";
import type { UserMediaItem } from "@/lib/types";

function makeItem(overrides: Partial<UserMediaItem> = {}): UserMediaItem {
  return {
    id: "item-1",
    userId: "user-1",
    mediaType: "anime",
    externalId: null,
    externalSource: "manual",
    title: "Sample Title",
    posterUrl: null,
    year: 2024,
    genres: null,
    overview: null,
    status: "in_progress",
    rating: null,
    review: null,
    isFavorite: false,
    totalEpisodes: null,
    watchedEpisodes: null,
    totalChapters: null,
    readChapters: null,
    hoursPlayed: null,
    tags: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Media Display Helpers & Provider Correctness", () => {
  it("never assumes or fabricates Crunchyroll, Steam, or Apple TV when no provider is saved", () => {
    expect(extractStoredProviders(makeItem({ mediaType: "anime", tags: null }))).toEqual([]);
    expect(extractStoredProviders(makeItem({ mediaType: "game", tags: null }))).toEqual([]);
    expect(extractStoredProviders(makeItem({ mediaType: "movie", tags: "" }))).toEqual([]);
    expect(extractStoredProviders(makeItem({ mediaType: "movie", tags: "[]" }))).toEqual([]);
  });

  it("extracts stored providers when JSON array or comma-separated tags exist", () => {
    expect(
      extractStoredProviders(makeItem({ tags: JSON.stringify(["Netflix", "Max"]) }))
    ).toEqual([{ name: "Netflix" }, { name: "Max" }]);

    expect(extractStoredProviders(makeItem({ tags: "HIDIVE, Netflix" }))).toEqual([
      { name: "HIDIVE" },
      { name: "Netflix" },
    ]);
  });

  it("formats compact single-line metadata cleanly per media category", () => {
    expect(
      formatMediaCardMeta(
        makeItem({
          mediaType: "anime",
          watchedEpisodes: 38,
          totalEpisodes: 47,
          rating: 8.8,
        })
      )
    ).toBe("Ep 38/47 · ★ 8.8");

    expect(
      formatMediaCardMeta(
        makeItem({
          mediaType: "manga",
          readChapters: 64,
          totalChapters: 120,
        })
      )
    ).toBe("Ch. 64/120");

    expect(
      formatMediaCardMeta(
        makeItem({
          mediaType: "game",
          status: "in_progress",
          hoursPlayed: 42,
        })
      )
    ).toBe("In Progress · 42h");

    expect(
      formatMediaCardMeta(
        makeItem({
          mediaType: "movie",
          year: 2025,
          status: "completed",
        })
      )
    ).toBe("2025 · Watched");
  });

  it("computes bounded progress percentages accurately", () => {
    expect(
      getMediaProgress(
        makeItem({ mediaType: "tv", watchedEpisodes: 5, totalEpisodes: 10 })
      )
    ).toEqual({ text: "Ep 5/10", percent: 50, hasProgress: true });

    expect(
      getMediaProgress(
        makeItem({ mediaType: "manga", readChapters: 15, totalChapters: 10 })
      )
    ).toEqual({ text: "Ch. 15/10", percent: 100, hasProgress: true });

    expect(
      getMediaProgress(
        makeItem({ mediaType: "novel", readChapters: 15, totalChapters: 10 })
      )
    ).toEqual({ text: "", percent: null, hasProgress: false });
  });

  it("builds quick increment payloads for episodic, chapter, and game items", () => {
    const epInc = getQuickIncrementSpec(
      makeItem({ mediaType: "anime", watchedEpisodes: 11, totalEpisodes: 12 })
    );
    expect(epInc?.label).toBe("+1 Ep");
    expect(epInc?.patch).toEqual({ watchedEpisodes: 12, status: "completed" });

    const chInc = getQuickIncrementSpec(
      makeItem({ mediaType: "manga", readChapters: 10, totalChapters: 50 })
    );
    expect(chInc?.label).toBe("+1 Ch");
    expect(chInc?.patch).toEqual({ readChapters: 11 });

    const gameInc = getQuickIncrementSpec(
      makeItem({ mediaType: "game", hoursPlayed: 4.5 })
    );
    expect(gameInc?.label).toBe("+1h");
    expect(gameInc?.patch).toEqual({ hoursPlayed: 5.5 });

    expect(getQuickIncrementSpec(makeItem({ mediaType: "movie" }))).toBeNull();
  });

  it("normalizes legacy book alias to novel", () => {
    expect(normalizeMediaType("book")).toBe("novel");
    expect(normalizeMediaType("novel")).toBe("novel");
  });
});
