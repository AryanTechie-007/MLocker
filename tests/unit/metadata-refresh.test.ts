import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeMetadataPatch } from "@/lib/domain/metadata-refresh";

const fixturePath = path.resolve(process.cwd(), "shared/fixtures/metadata-refresh-v47.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8"));

describe("Metadata Refresh Manager (v4.7 shared fixtures)", () => {
  it("fills only missing or placeholder fields in missing_only mode", () => {
    const c = fixture.missingOnlyAllFields;
    const res = computeMetadataPatch(fixture.existing, fixture.incoming, {
      mode: c.mode,
      fields: c.fields,
    });
    expect(res.updatedFields).toEqual(c.expectedUpdatedFields);
    expect(res.patch.posterUrl).toBe(c.expectedPosterUrl);
    expect(res.patch.year).toBe(c.expectedYear);
    expect(res.patch.genres).toEqual(c.expectedGenres);
    expect(res.patch.overview).toBe(c.expectedOverview);
  });

  it("overwrites only selected fields in overwrite_selected mode", () => {
    const c = fixture.overwriteSelectedPosterGenres;
    const res = computeMetadataPatch(fixture.existing, fixture.incoming, {
      mode: c.mode,
      fields: c.fields,
    });
    expect(res.updatedFields).toEqual(c.expectedUpdatedFields);
    expect(res.patch.posterUrl).toBe(c.expectedPosterUrl);
    expect(res.patch.year).toBe(c.expectedYear);
    expect(res.patch.genres).toEqual(c.expectedGenres);
    expect(res.patch.overview).toBe(c.expectedOverview);
  });
});
