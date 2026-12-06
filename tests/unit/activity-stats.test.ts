import { describe, it, expect } from "vitest";
import {
  activityLevel,
  addDays,
  buildHeatmap,
  isValidTimeZone,
  localDayKey,
  monthlyTotals,
  secondsByDay,
  streaks,
  sumBetween,
  weeklyTotals,
} from "@/lib/domain/activity-stats";

describe("activity stats", () => {
  it("assigns sessions to the local day they started on", () => {
    // 23:30 UTC on 1 Dec is already 2 Dec in Tokyo and still 1 Dec in New York.
    const s = [{ startedAt: new Date("2026-12-01T23:30:00Z"), activeSeconds: 600 }];
    expect([...secondsByDay(s, "Asia/Tokyo").keys()]).toEqual(["2026-12-02"]);
    expect([...secondsByDay(s, "America/New_York").keys()]).toEqual(["2026-12-01"]);
    expect(localDayKey(new Date("2026-03-29T00:30:00Z"), "Europe/London")).toBe("2026-03-29");
  });

  it("adds up a day and ignores empty sessions", () => {
    const day = secondsByDay(
      [
        { startedAt: new Date("2026-12-01T10:00:00Z"), activeSeconds: 600 },
        { startedAt: new Date("2026-12-01T20:00:00Z"), activeSeconds: 900 },
        { startedAt: new Date("2026-12-02T10:00:00Z"), activeSeconds: 0 },
      ],
      "UTC"
    );
    expect(Object.fromEntries(day)).toEqual({ "2026-12-01": 1500 });
  });

  it("validates time zones", () => {
    expect(isValidTimeZone("Europe/London")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });

  it("does calendar math across months and DST", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
  });

  it("builds Sunday-first week columns ending with today's week", () => {
    const today = "2026-12-06"; // a Sunday
    const map = new Map([
      ["2026-12-06", 3600],
      ["2026-12-01", 900],
    ]);
    const grid = buildHeatmap(map, today, 53);
    expect(grid).toHaveLength(53);
    expect(grid.every((c) => c.length === 7)).toBe(true);
    const last = grid[52];
    expect(last[0]).toMatchObject({ date: "2026-12-06", seconds: 3600, level: 4, inRange: true });
    expect(last[1]).toMatchObject({ date: "2026-12-07", inRange: false, seconds: 0 });
    expect(grid[51][2]).toMatchObject({ date: "2026-12-01", seconds: 900 });
    expect(grid[51][2].level).toBe(2); // sqrt(0.25) = 0.5 -> level 2
  });

  it("scales levels by the busiest day", () => {
    expect(activityLevel(0, 100)).toBe(0);
    expect(activityLevel(100, 100)).toBe(4);
    expect(activityLevel(1, 100)).toBe(1);
    expect(activityLevel(50, 0)).toBe(0);
  });

  it("totals weeks (Monday-based) and months, oldest first", () => {
    const map = new Map([
      ["2026-11-30", 100], // Monday
      ["2026-12-06", 50], // Sunday, same week
      ["2026-11-29", 10], // previous week
      ["2026-10-15", 7],
    ]);
    const weeks = weeklyTotals(map, "2026-12-06", 2);
    expect(weeks).toEqual([
      { period: "2026-11-23", seconds: 10 },
      { period: "2026-11-30", seconds: 150 },
    ]);
    expect(monthlyTotals(map, "2026-12-06", 3)).toEqual([
      { period: "2026-10", seconds: 7 },
      { period: "2026-11", seconds: 110 },
      { period: "2026-12", seconds: 50 },
    ]);
    expect(sumBetween(map, "2026-11-30", "2026-12-06")).toBe(150);
  });

  it("counts current and longest streaks", () => {
    const days = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-12-04", "2026-12-05"];
    const map = new Map(days.map((d) => [d, 60]));
    expect(streaks(map, "2026-12-06")).toEqual({ current: 2, longest: 3 });
    map.set("2026-12-06", 60);
    expect(streaks(map, "2026-12-06")).toEqual({ current: 3, longest: 3 });
    expect(streaks(new Map(), "2026-12-06")).toEqual({ current: 0, longest: 0 });
  });
});
