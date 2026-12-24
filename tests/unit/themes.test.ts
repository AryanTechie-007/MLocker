import { describe, it, expect } from "vitest";
import {
  CATEGORY_COLORS,
  DEFAULT_THEME_ID,
  THEME_PALETTES,
  getCategoryColor,
  getThemePalette,
  isThemeId,
} from "@/lib/domain/themes";

describe("MLocker v1.6.0 color palettes", () => {
  it("exposes all 5 selectable palettes with Midnight Amber as default", () => {
    expect(DEFAULT_THEME_ID).toBe("midnight-amber");
    expect(THEME_PALETTES.map((p) => p.id)).toEqual([
      "midnight-amber",
      "obsidian-blue",
      "forest-noir",
      "burgundy-cinema",
      "graphite-minimal",
    ]);

    const amber = getThemePalette("midnight-amber");
    expect(amber.bgPrimary).toBe("#171614");
    expect(amber.bgSidebar).toBe("#1D1B18");
    expect(amber.bgCard).toBe("#24221F");
    expect(amber.bgElevated).toBe("#302D28");
    expect(amber.borderSubtle).toBe("#38352F");
    expect(amber.accent).toBe("#C9A66B");
    expect(amber.textPrimary).toBe("#EAE5DB");
  });

  it("validates theme IDs strictly and falls back safely to Midnight Amber", () => {
    expect(isThemeId("obsidian-blue")).toBe(true);
    expect(isThemeId("forest-noir")).toBe(true);
    expect(isThemeId("neon-purple")).toBe(false);
    expect(isThemeId("")).toBe(false);
    expect(isThemeId(null)).toBe(false);
    expect(getThemePalette("invalid-theme").id).toBe("midnight-amber");
  });

  it("maps muted category colors consistently including book alias", () => {
    expect(CATEGORY_COLORS.movie).toBe("#C58B74");
    expect(CATEGORY_COLORS.tv).toBe("#8B9FBD");
    expect(CATEGORY_COLORS.anime).toBe("#B99AC7");
    expect(CATEGORY_COLORS.manga).toBe("#C6A675");
    expect(getCategoryColor("novel")).toBe("#91A888");
    expect(getCategoryColor("book")).toBe("#91A888");
    expect(getCategoryColor("game")).toBe("#79ABA6");
  });
});
