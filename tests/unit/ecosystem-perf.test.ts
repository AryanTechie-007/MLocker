import { describe, it, expect } from "vitest";
import { buildTasteProfile } from "@/lib/domain/taste-profile";
import { buildBacklogOverview } from "@/lib/domain/backlog";
import { applySmartFilter } from "@/lib/domain/smart-collections";
import { buildWrappedSummary } from "@/lib/domain/wrapped";

function generateLibrary(count: number) {
  const types = ["movie", "tv", "anime", "manga", "game", "novel"];
  const genres = ["Science Fiction", "Fantasy", "Thriller", "Drama", "Action", "Mystery", "Comedy", "Horror"];
  const statuses = ["plan_to_consume", "in_progress", "completed", "on_hold", "dropped"];
  return Array.from({ length: count }, (_, i) => ({
    id: `m-${i}`,
    mediaType: types[i % types.length],
    title: `Title ${i}`,
    posterUrl: null,
    year: 1990 + (i % 36),
    genres: [genres[i % genres.length], genres[(i + 3) % genres.length]],
    overview: "Sample overview text for filtering benchmarks",
    status: statuses[i % statuses.length],
    rating: i % 2 === 0 ? 5 + (i % 6) : null,
    review: null,
    isFavorite: i % 20 === 0,
    totalEpisodes: 12,
    watchedEpisodes: i % 12,
    totalChapters: 30,
    readChapters: i % 30,
    hoursPlayed: i % 25,
    tags: ["bench"],
    startDate: "2026-01-01T00:00:00Z",
    endDate: "2026-06-01T00:00:00Z",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-06-01T00:00:00Z",
  }));
}

describe("Large-library domain performance benchmarks (100 / 1k / 5k / 10k)", () => {
  for (const size of [100, 1000, 5000, 10000]) {
    it(`handles ${size} titles quickly (< 1500ms across profile, backlog, filter, wrapped)`, () => {
      const items = generateLibrary(size);
      const t0 = performance.now();
      const profile = buildTasteProfile(items);
      const backlog = buildBacklogOverview(items, 36000);
      const filtered = applySmartFilter(items, { mediaTypes: ["anime"], minRating: 7 });
      const wrapped = buildWrappedSummary(items, [], "year", 2026);
      const elapsedMs = performance.now() - t0;

      expect(profile.totalTitles).toBe(size);
      expect(backlog.unstartedCount).toBeGreaterThan(0);
      expect(filtered.length).toBeGreaterThan(0);
      expect(wrapped.totalCompleted).toBeGreaterThan(0);
      expect(elapsedMs).toBeLessThan(1500);
    });
  }
});
