import { describe, expect, it } from "vitest";
import {
  buildOllamaPrompt,
  buildOllamaSystemPrompt,
  detectAssistantQueryKind,
  selectGroundedMatches,
  type GroundedLibrarianItem,
} from "@/lib/domain/assistant-grounding";

function makeItem(overrides: Partial<GroundedLibrarianItem>): GroundedLibrarianItem {
  return {
    id: "id-1",
    title: "Sample",
    mediaType: "tv",
    status: "in_progress",
    rating: null,
    isFavorite: false,
    genres: ["Drama"],
    tags: [],
    watchedEpisodes: 1,
    totalEpisodes: 10,
    readChapters: 0,
    totalChapters: null,
    hoursPlayed: 0,
    repeatCount: 0,
    unitCount: 0,
    eventCount: 0,
    lastNote: null,
    lastActivityAt: null,
    endDate: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("assistant-grounding pure domain", () => {
  const sampleItems: GroundedLibrarianItem[] = [
    makeItem({
      id: "got",
      title: "Game of Thrones",
      mediaType: "tv",
      status: "completed",
      watchedEpisodes: 73,
      totalEpisodes: 73,
      repeatCount: 0,
      endDate: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    }),
    makeItem({
      id: "tlou",
      title: "The Last of Us Part I",
      mediaType: "game",
      status: "completed",
      watchedEpisodes: 0,
      totalEpisodes: null,
      hoursPlayed: 75.5,
      repeatCount: 0,
      endDate: "2026-10-15T00:00:00.000Z",
      updatedAt: "2026-10-15T00:00:00.000Z",
    }),
    makeItem({
      id: "body",
      title: "The Body",
      mediaType: "tv",
      status: "in_progress",
      watchedEpisodes: 1,
      totalEpisodes: 8,
      lastActivityAt: "2026-12-28T14:00:00.000Z",
      updatedAt: "2026-12-28T14:00:00.000Z",
    }),
    makeItem({
      id: "arrow",
      title: "Arrow",
      mediaType: "tv",
      status: "plan_to_consume",
      watchedEpisodes: 0,
      totalEpisodes: 23,
      updatedAt: "2026-12-28T15:00:00.000Z",
    }),
  ];

  it("classifies rewatch, last_activity, last_completed, active, and general queries", () => {
    expect(detectAssistantQueryKind("What did I rewatch?")).toBe("rewatches");
    expect(detectAssistantQueryKind("What was the last thing I saw?")).toBe("last_activity");
    expect(detectAssistantQueryKind("What did I watch last?")).toBe("last_activity");
    expect(detectAssistantQueryKind("What did I finish recently?")).toBe("last_completed");
    expect(detectAssistantQueryKind("Recap my active titles")).toBe("active");
    expect(detectAssistantQueryKind("Recommend a cozy movie")).toBe("general");
  });

  it("marks REWATCHED / REPEATED explicitly as NONE when no titles have repeatCount > 0", () => {
    const prompt = buildOllamaPrompt({
      query: "What did I rewatch?",
      allItems: sampleItems,
      relevantItems: sampleItems,
      history: [],
    });
    expect(prompt).toContain("NONE (0 titles have rewatches, rereads, or replays logged).");
    expect(prompt).not.toContain("Arrow (tv, plan to consume");
    expect(buildOllamaSystemPrompt()).toContain("REWATCHED / REPEATED");
  });

  it("orders MOST RECENTLY ACTIVE newest-first excluding backlog and returns grounded matches", () => {
    const prompt = buildOllamaPrompt({
      query: "What was the last thing I saw?",
      allItems: sampleItems,
      relevantItems: sampleItems,
      history: [
        { role: "user", content: "What did I rewatch?" },
        { role: "assistant", content: "You rewatched Game of Thrones." },
      ],
    });
    const recentIdx = prompt.indexOf("MOST RECENTLY ACTIVE");
    const bodyIdx = prompt.indexOf("#1 MOST RECENT: The Body", recentIdx);
    const gotIdx = prompt.indexOf("#2: Game of Thrones", recentIdx);
    expect(bodyIdx).toBeGreaterThan(recentIdx);
    expect(gotIdx).toBeGreaterThan(bodyIdx);
    expect(prompt).not.toContain("PREVIOUS CONVERSATION");
    expect(prompt).not.toContain("REWATCHED / REPEATED");

    const matches = selectGroundedMatches("What was the last thing I saw?", sampleItems, [
      { id: "arrow", title: "Arrow", mediaType: "tv", reason: "Waiting in backlog" },
    ]);
    expect(matches.map((m) => m.id)).toEqual(["body", "got", "tlou"]);
    expect(matches.some((m) => m.id === "arrow")).toBe(false);
  });

  it("returns empty matches for rewatch queries when zero titles are repeated", () => {
    const matches = selectGroundedMatches("What did I rewatch?", sampleItems, [
      { id: "arrow", title: "Arrow", mediaType: "tv", reason: "Waiting in backlog" },
    ]);
    expect(matches).toEqual([]);
  });

  it("lists only repeatCount > 0 titles under REWATCHED / REPEATED when present", () => {
    const withRewatch = [
      ...sampleItems,
      makeItem({
        id: "aot",
        title: "Attack on Titan",
        mediaType: "anime",
        status: "completed",
        watchedEpisodes: 89,
        totalEpisodes: 89,
        repeatCount: 2,
        lastActivityAt: "2026-12-20T00:00:00.000Z",
      }),
    ];
    const prompt = buildOllamaPrompt({
      query: "What did I rewatch?",
      allItems: withRewatch,
      relevantItems: withRewatch,
      history: [],
    });
    expect(prompt).toContain("REWATCHED / REPEATED");
    expect(prompt).toContain("Attack on Titan");
    expect(prompt).toContain("repeats:2");
    expect(prompt).not.toContain("Game of Thrones");
    expect(prompt).not.toContain("The Last of Us");
    expect(prompt).not.toContain("MOST RECENTLY ACTIVE");

    const matches = selectGroundedMatches("What did I rewatch?", withRewatch, []);
    expect(matches.map((m) => m.id)).toEqual(["aot"]);
    expect(matches[0].reason).toContain("×3 cycles");
  });

  it("prefers genuine lastActivityAt over passive updatedAt", () => {
    const items = [
      makeItem({
        id: "old-edited",
        title: "Old Edited",
        lastActivityAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-12-28T20:00:00.000Z",
      }),
      makeItem({
        id: "new-active",
        title: "New Active",
        lastActivityAt: "2026-12-27T00:00:00.000Z",
        updatedAt: "2026-12-27T00:00:00.000Z",
      }),
    ];
    const matches = selectGroundedMatches("What did I watch last?", items, []);
    expect(matches[0].id).toBe("new-active");
  });
});
