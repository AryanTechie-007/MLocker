import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildLibraryGraph,
  computeGraphLayout,
  computeGraphWorldSize,
  filterLibraryGraph,
  retrieveRelevantSubgraph,
  type LibraryGraphInput,
} from "@/lib/domain/library-graph";
import type { GroundedLibrarianItem } from "@/lib/domain/assistant-grounding";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/library-graph-v510.json"), "utf-8")
) as {
  items: GroundedLibrarianItem[];
  collections: { id: string; name: string; description: string | null; itemIds: string[] }[];
  expected: {
    mediaCount: number;
    genreCount: number;
    tagCount: number;
    collectionCount: number;
    nodeCount: number;
    edgeCount: number;
  };
};

function makeFullInput(): LibraryGraphInput {
  return {
    items: fixture.items,
    collections: fixture.collections,
    smartCollections: [{ id: "sc-1", name: "Short Favorites", description: "High rated" }],
    franchises: [
      {
        id: "fr-aot",
        name: "Attack on Titan Universe",
        description: null,
        entries: [
          {
            userMediaId: "m-aot",
            title: "Attack on Titan",
            mediaType: "anime",
            relationType: "main",
            chronologicalOrder: 1,
            releaseOrder: 1,
          },
          {
            userMediaId: null,
            title: "AoT: Junior High",
            mediaType: "anime",
            relationType: "spinoff",
            chronologicalOrder: 2,
            releaseOrder: 2,
          },
        ],
      },
    ],
    journalEntries: [
      {
        id: "j-1",
        userMediaId: "m-frieren",
        entryType: "note",
        unitLabel: "Ep 14",
        title: "Aura arc",
        body: "Loved the quiet pacing and magic worldbuilding in episode 14.",
        isSpoiler: false,
        createdAt: "2026-12-27T00:00:00.000Z",
      },
      {
        id: "j-2",
        userMediaId: "m-aot",
        entryType: "quote",
        unitLabel: "Ep 89",
        title: "Spoiler ending",
        body: "Secret plot twist.",
        isSpoiler: true,
        createdAt: "2026-12-20T00:00:00.000Z",
      },
    ],
    ratingHistory: [{ userMediaId: "m-aot", rating: 9.5, isRewatch: true, note: null, recordedAt: "2026-12-20T00:00:00.000Z" }],
    progressLogs: [{ userMediaId: "m-frieren", field: "watchedEpisodes", previousValue: "13", newValue: "14", recordedAt: "2026-12-28T00:00:00.000Z" }],
    plannedEntries: [
      {
        id: "p-1",
        userMediaId: "m-frieren",
        title: "Frieren Season 2",
        mediaType: "anime",
        scheduledAt: "2027-01-15T00:00:00.000Z",
        label: "Premiere",
        kind: "release",
        completed: false,
      },
    ],
    sessionSecondsByMedia: { "m-frieren": 7200, "m-aot": 1800 },
    providersByMedia: { "m-frieren": ["anilist", "mal"] },
    achievements: { total: 4, unlocked: 2, titles: ["10 Completed"] },
  };
}

describe("library-graph pure domain (shared fixture parity + GraphRAG)", () => {
  it("matches shared/fixtures/library-graph-v510.json node/edge/stat counts identically", () => {
    const graph = buildLibraryGraph({
      items: fixture.items,
      collections: fixture.collections,
      smartCollections: [],
      franchises: [],
      journalEntries: [],
      ratingHistory: [],
      progressLogs: [],
      plannedEntries: [],
      sessionSecondsByMedia: {},
      providersByMedia: {},
    });
    expect(graph.stats.mediaCount).toBe(fixture.expected.mediaCount);
    expect(graph.stats.genreCount).toBe(fixture.expected.genreCount);
    expect(graph.stats.tagCount).toBe(fixture.expected.tagCount);
    expect(graph.stats.collectionCount).toBe(fixture.expected.collectionCount);
    expect(graph.stats.nodeCount).toBe(fixture.expected.nodeCount);
    expect(graph.stats.edgeCount).toBe(fixture.expected.edgeCount);
  });

  it("links franchises, collections, journal notes (masking spoilers), releases, and session hours", () => {
    const input = makeFullInput();
    const graph = buildLibraryGraph(input);
    expect(graph.stats.franchiseCount).toBe(1);
    expect(graph.stats.journalCount).toBe(2);
    expect(graph.stats.plannedCount).toBe(1);
    expect(graph.stats.totalSessionHours).toBe(2.5);

    const spoilerNode = graph.nodes.find((n) => n.id === "jrn:j-2");
    expect(spoilerNode?.snippet).toBe("[spoiler note stored]");

    const subgraph = retrieveRelevantSubgraph(graph, input, "What did I write in my journal about Frieren magic?", 5);
    expect(subgraph.sourcesUsed).toContain("Journal");
    expect(subgraph.sourcesUsed).toContain("Collections");
    expect(subgraph.sourcesUsed).toContain("Releases");
    expect(subgraph.sourcesUsed).toContain("Sessions");
    expect(subgraph.factLines.join("\n")).toContain("Frieren");
    expect(subgraph.factLines.join("\n")).toContain("Top Anime");
    expect(subgraph.factLines.join("\n")).not.toContain("Secret plot twist.");
  });

  it("computes reproducible bounded force-directed layouts and filters layers cleanly", () => {
    const input = makeFullInput();
    const graph = buildLibraryGraph(input);
    const filtered = filterLibraryGraph(graph, {
      allowedTypes: ["media", "franchise"],
      maxNodes: 20,
    });
    expect(filtered.nodes.every((n) => n.type === "media" || n.type === "franchise")).toBe(true);

    const posA = computeGraphLayout(filtered.nodes, filtered.edges, 800, 500, 40);
    const posB = computeGraphLayout(filtered.nodes, filtered.edges, 800, 500, 40);
    expect(posA).toEqual(posB);
    for (const pt of Object.values(posA)) {
      expect(pt.x).toBeGreaterThanOrEqual(24);
      expect(pt.x).toBeLessThanOrEqual(776);
      expect(pt.y).toBeGreaterThanOrEqual(24);
      expect(pt.y).toBeLessThanOrEqual(476);
    }
  });

  it("spreads unconnected media nodes in 2D instead of pinning them to border walls", () => {
    const isolated = Array.from({ length: 24 }, (_, idx) => ({
      id: `iso-${idx}`,
      title: `Title ${idx + 1}`,
      mediaType: "anime",
      status: "in_progress",
      rating: null,
      isFavorite: false,
      genres: [],
      tags: [],
      watchedEpisodes: 1,
      totalEpisodes: 12,
      readChapters: 0,
      totalChapters: null,
      hoursPlayed: 0,
      repeatCount: 0,
      unitCount: 0,
      eventCount: 0,
      lastNote: null,
      posterUrl: `https://example.com/poster-${idx}.jpg`,
      lastActivityAt: "2026-12-28T00:00:00.000Z",
      endDate: null,
      updatedAt: "2026-12-28T00:00:00.000Z",
    }));
    const graph = buildLibraryGraph({
      items: isolated,
      collections: [],
      smartCollections: [],
      franchises: [],
      journalEntries: [],
      ratingHistory: [],
      progressLogs: [],
      plannedEntries: [],
      sessionSecondsByMedia: {},
      providersByMedia: {},
    });
    expect(graph.nodes[0].posterUrl).toBe("https://example.com/poster-0.jpg");
    const pos = computeGraphLayout(graph.nodes, graph.edges, 1200, 760, 60);
    const xs = new Set(Object.values(pos).map((p) => Math.round(p.x / 20)));
    const ys = new Set(Object.values(pos).map((p) => Math.round(p.y / 20)));
    expect(xs.size).toBeGreaterThanOrEqual(5);
    expect(ys.size).toBeGreaterThanOrEqual(3);
  });

  it("reserves hub slots when capping 80+ media titles so genres and edges stay connected", () => {
    const genresPool = ["Action", "Drama", "Sci-Fi", "Comedy", "Mystery", "Fantasy", "Horror", "Romance"];
    const many = Array.from({ length: 80 }, (_, idx) => ({
      id: `m-${idx}`,
      title: `Library Title ${idx + 1}`,
      mediaType: idx % 2 === 0 ? "anime" : "movie",
      status: "in_progress",
      rating: 8,
      isFavorite: idx < 5,
      genres: [genresPool[idx % genresPool.length], genresPool[idx % 4]],
      tags: [],
      watchedEpisodes: 1,
      totalEpisodes: 12,
      readChapters: 0,
      totalChapters: null,
      hoursPlayed: 0,
      repeatCount: 0,
      unitCount: 0,
      eventCount: 0,
      lastNote: null,
      lastActivityAt: "2026-12-28T00:00:00.000Z",
      endDate: null,
      updatedAt: "2026-12-28T00:00:00.000Z",
    }));
    const graph = buildLibraryGraph({
      items: many,
      collections: [],
      smartCollections: [],
      franchises: [],
      journalEntries: [],
      ratingHistory: [],
      progressLogs: [],
      plannedEntries: [],
      sessionSecondsByMedia: {},
      providersByMedia: {},
    });
    const filtered = filterLibraryGraph(graph, {
      allowedTypes: ["media", "franchise", "collection", "genre", "journal", "release"],
      maxNodes: 60,
    });
    expect(filtered.nodes.length).toBe(60);
    expect(filtered.nodes.filter((n) => n.type === "genre").length).toBe(8);
    expect(filtered.edges.length).toBeGreaterThan(50);
  });

  it("gives 160-node graphs tons of free space with zero card overlap and wider spacing multipliers", () => {
    const genresPool = ["Action", "Drama", "Sci-Fi", "Comedy", "Mystery", "Fantasy", "Horror", "Romance", "Thriller", "Adventure"];
    const items = Array.from({ length: 150 }, (_, idx) => ({
      id: `big-${idx}`,
      title: `Dense Title ${idx + 1}`,
      mediaType: idx % 3 === 0 ? "anime" : idx % 3 === 1 ? "movie" : "game",
      status: "in_progress",
      rating: 8,
      isFavorite: idx < 10,
      genres: [genresPool[idx % genresPool.length], genresPool[(idx + 3) % genresPool.length]],
      tags: [],
      watchedEpisodes: 1,
      totalEpisodes: 12,
      readChapters: 0,
      totalChapters: null,
      hoursPlayed: 0,
      repeatCount: 0,
      unitCount: 0,
      eventCount: 0,
      lastNote: null,
      posterUrl: null,
      lastActivityAt: "2026-12-28T00:00:00.000Z",
      endDate: null,
      updatedAt: "2026-12-28T00:00:00.000Z",
    }));
    const graph = buildLibraryGraph({
      items,
      collections: [],
      smartCollections: [],
      franchises: [],
      journalEntries: [],
      ratingHistory: [],
      progressLogs: [],
      plannedEntries: [],
      sessionSecondsByMedia: {},
      providersByMedia: {},
    });
    expect(graph.nodes.length).toBe(160);

    const airySize = computeGraphWorldSize(graph.nodes.length, 1);
    const vastSize = computeGraphWorldSize(graph.nodes.length, 1.4);
    expect(vastSize.width).toBeGreaterThan(airySize.width);
    expect(vastSize.height).toBeGreaterThan(airySize.height);

    const airyPos = computeGraphLayout(graph.nodes, graph.edges, airySize.width, airySize.height, 48, 1);
    const vastPos = computeGraphLayout(graph.nodes, graph.edges, vastSize.width, vastSize.height, 48, 1.4);

    let airyMinMediaDist = Infinity;
    let airyOverlaps = 0;
    let vastMinDist = Infinity;
    let airyMinX = Infinity;
    let airyMaxX = -Infinity;
    let airyMinY = Infinity;
    let airyMaxY = -Infinity;
    const ptsAiry = graph.nodes.map((n) => airyPos[n.id]);
    const ptsVast = graph.nodes.map((n) => vastPos[n.id]);
    for (let i = 0; i < ptsAiry.length; i += 1) {
      if (ptsAiry[i].x < airyMinX) airyMinX = ptsAiry[i].x;
      if (ptsAiry[i].x > airyMaxX) airyMaxX = ptsAiry[i].x;
      if (ptsAiry[i].y < airyMinY) airyMinY = ptsAiry[i].y;
      if (ptsAiry[i].y > airyMaxY) airyMaxY = ptsAiry[i].y;
      for (let j = i + 1; j < ptsAiry.length; j += 1) {
        const dx = Math.abs(ptsAiry[i].x - ptsAiry[j].x);
        const dy = Math.abs(ptsAiry[i].y - ptsAiry[j].y);
        const da = Math.hypot(dx, dy);
        const dv = Math.hypot(ptsVast[i].x - ptsVast[j].x, ptsVast[i].y - ptsVast[j].y);
        const bothMedia = graph.nodes[i].type === "media" && graph.nodes[j].type === "media";
        if (bothMedia) {
          if (da < airyMinMediaDist) airyMinMediaDist = da;
          // Exact Library poster cards are 180×270px (+ title pill below); require strict non-overlap.
          if (dx < 210 && dy < 310) airyOverlaps += 1;
        }
        if (dv < vastMinDist) vastMinDist = dv;
      }
    }

    // Zero overlapping 180×270 Library poster cards with wide open breathing room.
    expect(airyOverlaps).toBe(0);
    expect(airyMinMediaDist).toBeGreaterThan(210);
    expect(vastMinDist).toBeGreaterThan(180);
    // Uses the full canvas generously instead of crushing into the center.
    expect(airyMaxX - airyMinX).toBeGreaterThan(airySize.width * 0.55);
    expect(airyMaxY - airyMinY).toBeGreaterThan(airySize.height * 0.55);
  });

  it("returns every matching node without artificial caps when maxNodes is omitted", () => {
    const items = Array.from({ length: 340 }, (_, idx) => ({
      id: `all-${idx}`,
      title: `Title ${idx + 1}`,
      mediaType: "anime",
      status: "in_progress",
      rating: null,
      isFavorite: false,
      genres: ["Action"],
      tags: [],
      watchedEpisodes: 1,
      totalEpisodes: 12,
      readChapters: 0,
      totalChapters: null,
      hoursPlayed: 0,
      repeatCount: 0,
      unitCount: 0,
      eventCount: 0,
      lastNote: null,
      posterUrl: null,
      lastActivityAt: "2026-12-28T00:00:00.000Z",
      endDate: null,
      updatedAt: "2026-12-28T00:00:00.000Z",
    }));
    const graph = buildLibraryGraph({
      items,
      collections: [],
      smartCollections: [],
      franchises: [],
      journalEntries: [],
      ratingHistory: [],
      progressLogs: [],
      plannedEntries: [],
      sessionSecondsByMedia: {},
      providersByMedia: {},
    });
    const unfiltered = filterLibraryGraph(graph, { allowedTypes: ["media", "genre"] });
    expect(unfiltered.nodes.length).toBe(341);
  });
});
