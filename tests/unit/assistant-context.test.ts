import { describe, it, expect } from "vitest";
import {
  formatAssistantContextLine,
  selectRelevantAssistantContext,
} from "@/lib/domain/assistant";
import type { DiscoveryItem } from "@/lib/domain/discovery";

function makeItem(index: number, overrides: Partial<DiscoveryItem> = {}): DiscoveryItem {
  return {
    id: `m-${index}`,
    mediaType: "movie",
    title: `Filler Title ${index}`,
    posterUrl: null,
    year: 2020,
    genres: ["Drama"],
    overview: null,
    status: "plan_to_consume",
    rating: 6,
    isFavorite: false,
    totalEpisodes: null,
    watchedEpisodes: 0,
    totalChapters: null,
    readChapters: 0,
    hoursPlayed: 0,
    tags: [],
    createdAt: new Date("2025-01-01T00:00:00Z"),
    updatedAt: new Date("2025-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("AI assistant relevance-scored context selection", () => {
  it("surfaces matching titles, genres, and statuses beyond index 80", () => {
    const library: DiscoveryItem[] = Array.from({ length: 120 }, (_, i) => makeItem(i));
    library.push(
      makeItem(200, {
        title: "Cyberpunk: Edgerunners",
        mediaType: "anime",
        genres: ["Sci-Fi", "Action", "Cyberpunk"],
        status: "in_progress",
        watchedEpisodes: 6,
        totalEpisodes: 10,
        rating: 9,
        isFavorite: true,
        updatedAt: new Date("2026-12-01T00:00:00Z"),
      }),
      makeItem(201, {
        title: "Pluto",
        mediaType: "anime",
        genres: ["Sci-Fi", "Mystery"],
        status: "plan_to_consume",
        totalEpisodes: 8,
        rating: 8.5,
      })
    );

    const selected = selectRelevantAssistantContext(
      "Which sci-fi anime am I watching or should finish next?",
      library,
      10
    );

    expect(selected).toHaveLength(10);
    expect(selected[0].title).toBe("Cyberpunk: Edgerunners");
    expect(selected.some((item) => item.title === "Pluto")).toBe(true);
  });

  it("matches specific titles directly even when querying by name", () => {
    const library: DiscoveryItem[] = Array.from({ length: 100 }, (_, i) => makeItem(i));
    library.push(
      makeItem(150, {
        title: "Dune Messiah",
        mediaType: "novel",
        status: "in_progress",
        readChapters: 5,
        totalChapters: 24,
      })
    );

    const selected = selectRelevantAssistantContext("Where did I leave off in Dune Messiah?", library, 5);
    expect(selected[0].title).toBe("Dune Messiah");
  });

  it("formats progress, favorite flag, genres, and tags into concise prompt lines", () => {
    const line = formatAssistantContextLine(
      makeItem(1, {
        title: "Attack on Titan",
        mediaType: "anime",
        status: "in_progress",
        rating: 10,
        watchedEpisodes: 42,
        totalEpisodes: 89,
        isFavorite: true,
        genres: ["Action", "Drama", "Fantasy", "Extra"],
        tags: ["peak", "shonen"],
      })
    );
    expect(line).toContain("Attack on Titan");
    expect(line).toContain("ep:42/89");
    expect(line).toContain("fav");
    expect(line).toContain("genres:Action/Drama/Fantasy");
    expect(line).toContain("tags:peak/shonen");
  });
});
