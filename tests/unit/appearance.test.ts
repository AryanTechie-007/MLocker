import { describe, it, expect } from "vitest";
import {
  DEFAULT_APPEARANCE,
  resolveAppearanceTextColors,
  sanitizeAppearance,
} from "@/lib/appearance";

describe("appearance glassmorphism & readable text helpers", () => {
  it("defaults safely and migrates legacy stored settings lacking new fields", () => {
    const legacy = sanitizeAppearance({
      hasImage: true,
      imageName: "wallpaper.png",
      tintId: "purple",
      frost: 70,
      tint: 40,
      saturation: 80,
      surfaceWash: 50,
    });
    expect(legacy.hasImage).toBe(true);
    expect(legacy.glassmorphism).toBe(false);
    expect(legacy.textColorMode).toBe("theme");
    expect(legacy.customTextHex).toBe(DEFAULT_APPEARANCE.customTextHex);
  });

  it("rejects invalid textColorMode and custom hex colors", () => {
    const res = sanitizeAppearance({
      glassmorphism: true,
      textColorMode: "invalid-mode",
      customTextHex: "not-a-hex",
    });
    expect(res.glassmorphism).toBe(true);
    expect(res.textColorMode).toBe("theme");
    expect(res.customTextHex).toBe(DEFAULT_APPEARANCE.customTextHex);
  });

  it("resolves readable text overrides and auto-selects matching glass polarity", () => {
    const light = resolveAppearanceTextColors({ ...DEFAULT_APPEARANCE, textColorMode: "light" });
    expect(light.polarity).toBe("dark");
    expect(light.override?.primary).toBe("#FFFFFF");

    const dark = resolveAppearanceTextColors({ ...DEFAULT_APPEARANCE, textColorMode: "dark" });
    expect(dark.polarity).toBe("light");
    expect(dark.override?.primary).toBe("#0F172A");

    const customLight = resolveAppearanceTextColors({
      ...DEFAULT_APPEARANCE,
      textColorMode: "custom",
      customTextHex: "#FEF08A",
    });
    expect(customLight.polarity).toBe("dark");
    expect(customLight.override?.primary).toBe("#FEF08A");

    const customDark = resolveAppearanceTextColors({
      ...DEFAULT_APPEARANCE,
      textColorMode: "custom",
      customTextHex: "#1E1B4B",
    });
    expect(customDark.polarity).toBe("light");
    expect(customDark.override?.primary).toBe("#1E1B4B");

    const theme = resolveAppearanceTextColors({ ...DEFAULT_APPEARANCE, textColorMode: "theme" });
    expect(theme.override).toBeNull();
    expect(theme.polarity).toBe("dark");
  });
});
