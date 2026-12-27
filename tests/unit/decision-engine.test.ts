import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SNOOZE_MS,
  MOOD_PRESETS,
  TIME_BUDGET_PRESETS,
  applyDecisionRanking,
  buildFeedbackKey,
  summarizeDecisionFeedback,
  upsertDecisionFeedback,
  type DecisionCandidate,
  type RecommendationFeedbackEntry,
} from "@/lib/domain/decision-engine";

interface SharedFixture {
  nowMs: number;
  rankingCases: Array<{
    name: string;
    mood: string | null;
    maxMinutes: number | null;
    feedback: RecommendationFeedbackEntry[];
    candidates: DecisionCandidate[];
    expectedTopId: string;
    expectedExcludedIds: string[];
    expectedIncludedIds: string[];
  }>;
  summaryCase: {
    expectedHidden: number;
    expectedSnoozed: number;
    expectedLiked: number;
    expectedPreferShorter: boolean;
  };
}

const fixturePath = path.resolve(process.cwd(), "shared/fixtures/decision-engine-v41.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8")) as SharedFixture;

describe("Decision Engine (v4.1 shared fixtures)", () => {
  it("matches shared ranking & snooze fixture", () => {
    const c = fixture.rankingCases[0];
    const ranked = applyDecisionRanking(c.candidates, {
      feedback: c.feedback,
      mood: c.mood,
      maxMinutes: c.maxMinutes,
      nowMs: fixture.nowMs,
    });

    const ids = ranked.map((r) => r.item.id);
    expect(ids[0]).toBe(c.expectedTopId);
    for (const ex of c.expectedExcludedIds) {
      expect(ids).not.toContain(ex);
    }
    for (const inc of c.expectedIncludedIds) {
      expect(ids).toContain(inc);
    }

    const top = ranked[0];
    expect(top.liked).toBe(false);
    expect(top.reasons).toContain("Matches Atmospheric mood");
    expect(top.reasons).toContain("Similar to your likes");
    expect(top.reasons).toContain("Short commitment");
    expect(top.reasons).toContain("Fits within 3h");
  });

  it("summarizes feedback counts accurately respecting snooze expiry", () => {
    const summary = summarizeDecisionFeedback(fixture.rankingCases[0].feedback, fixture.nowMs);
    expect(summary).toEqual({
      hiddenCount: fixture.summaryCase.expectedHidden,
      snoozedCount: fixture.summaryCase.expectedSnoozed,
      likedCount: fixture.summaryCase.expectedLiked,
      preferShorter: fixture.summaryCase.expectedPreferShorter,
    });
  });

  it("builds stable keys and deduplicates upserted feedback", () => {
    expect(buildFeedbackKey({ id: "abc", title: "Dune", mediaType: "novel" })).toBe("id:abc");
    expect(buildFeedbackKey({ id: null, title: "Blade Runner: 2049!", mediaType: "MOVIE" })).toBe(
      "title:movie:blade runner 2049"
    );

    const first: RecommendationFeedbackEntry = {
      key: "id:abc",
      title: "Dune",
      mediaType: "novel",
      kind: "not_in_mood",
      genres: ["Sci-Fi"],
      updatedAtMs: 1000,
      snoozeUntilMs: 1000 + DEFAULT_SNOOZE_MS,
    };
    const replaced: RecommendationFeedbackEntry = {
      ...first,
      kind: "more_like_this",
      snoozeUntilMs: null,
      updatedAtMs: 2000,
    };

    const next = upsertDecisionFeedback([first], replaced);
    expect(next).toHaveLength(1);
    expect(next[0].kind).toBe("more_like_this");
    expect(next[0].snoozeUntilMs).toBeNull();
  });

  it("exposes mood and time budget presets", () => {
    expect(MOOD_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(TIME_BUDGET_PRESETS.some((p) => p.maxMinutes === null)).toBe(true);
    expect(TIME_BUDGET_PRESETS.some((p) => p.maxMinutes === 120)).toBe(true);
  });
});
