import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  answerLibrarianQuery,
  formatLibrarianHistoryLine,
  trimConversationHistory,
  type LibrarianItem,
} from "@/lib/domain/librarian";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/librarian-v50.json"), "utf-8")
) as {
  items: LibrarianItem[];
  cases: { name: string; query: string; expectedIntent: string; expectedMatchIds: string[] }[];
};

describe("AI Media Librarian v5.0 (shared fixture parity)", () => {
  it("routes and answers history-aware librarian intents identically", () => {
    for (const c of fixture.cases) {
      const answer = answerLibrarianQuery(c.query, fixture.items);
      expect(answer.intent, c.name).toBe(c.expectedIntent);
      expect(answer.matches.map((m) => m.id), c.name).toEqual(c.expectedMatchIds);
    }
  });

  it("formats rich unit/event/repeat context and trims multi-turn conversation history", () => {
    const line = formatLibrarianHistoryLine(fixture.items[0]);
    expect(line).toContain("repeats:2");
    expect(line).toContain("units:89");
    expect(line).toContain("events:120");

    const turns = Array.from({ length: 10 }, (_, idx) => ({
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `turn ${idx}`,
    }));
    const trimmed = trimConversationHistory(turns, 6);
    expect(trimmed).toHaveLength(6);
    expect(trimmed[0].content).toBe("turn 4");
  });
});
