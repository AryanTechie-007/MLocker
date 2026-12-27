import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  incomingEventWins,
  incomingProviderRefWins,
  incomingUnitWins,
  shouldIncludeHistory,
} from "@/lib/domain/sync-v2";

const fixture = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "shared/fixtures/sync-v2-v49.json"), "utf-8")
) as {
  protocolVersion: number;
  providerRefCases: { name: string; local: { updatedAtMs: number } | null; incoming: { updatedAtMs: number }; expectedIncomingWins: boolean }[];
  unitCases: { name: string; local: { updatedAtMs: number; deletedAtMs: number | null }; incoming: { updatedAtMs: number; deletedAtMs: number | null }; expectedIncomingWins: boolean }[];
  eventCases: {
    name: string;
    localExists: boolean;
    localDeletedAtMs: number | null;
    incomingDeletedAtMs: number | null;
    localOrigin: string;
    incomingOrigin: string;
    expectedIncomingWins: boolean;
  }[];
};

describe("SyncProtocol v2 pure domain rules (shared fixture parity)", () => {
  it("resolves providerRef LWW conflicts identically", () => {
    for (const c of fixture.providerRefCases) {
      expect(incomingProviderRefWins(c.local, c.incoming), c.name).toBe(c.expectedIncomingWins);
    }
  });

  it("resolves unit LWW and tombstone conflicts identically", () => {
    for (const c of fixture.unitCases) {
      expect(incomingUnitWins(c.local, c.incoming), c.name).toBe(c.expectedIncomingWins);
    }
  });

  it("resolves event tombstone monotonicity and origin tie-breaks identically", () => {
    for (const c of fixture.eventCases) {
      expect(
        incomingEventWins(
          { exists: c.localExists, deletedAtMs: c.localDeletedAtMs, originDeviceId: c.localOrigin },
          { deletedAtMs: c.incomingDeletedAtMs, originDeviceId: c.incomingOrigin }
        ),
        c.name
      ).toBe(c.expectedIncomingWins);
    }
  });

  it("only attaches history bundle for protocol=2 callers", () => {
    expect(shouldIncludeHistory("2")).toBe(true);
    expect(shouldIncludeHistory("1")).toBe(false);
    expect(shouldIncludeHistory(null)).toBe(false);
  });
});
