import { describe, it, expect } from "vitest";
import {
  DEFAULT_APPEARANCE,
  MAX_BACKDROP_BYTES,
  formatBackdropSize,
  inferBackdropMediaKind,
  resolveAppearanceTextColors,
  sanitizeAppearance,
  validateBackdropFile,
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
    expect(legacy.mediaKind).toBe("image");
    expect(legacy.videoPaused).toBe(false);
    expect(legacy.glassmorphism).toBe(false);
    expect(legacy.textColorMode).toBe("theme");
    expect(legacy.customTextHex).toBe(DEFAULT_APPEARANCE.customTextHex);

    const legacyGif = sanitizeAppearance({
      hasImage: true,
      imageName: "loop.gif",
    });
    expect(legacyGif.mediaKind).toBe("gif");

    const legacyVideo = sanitizeAppearance({
      hasImage: true,
      imageName: "ambient.MP4",
      videoPaused: true,
    });
    expect(legacyVideo.mediaKind).toBe("video");
    expect(legacyVideo.videoPaused).toBe(true);
  });

  it("rejects invalid textColorMode, mediaKind, and custom hex colors", () => {
    const res = sanitizeAppearance({
      glassmorphism: true,
      mediaKind: "flash",
      textColorMode: "invalid-mode",
      customTextHex: "not-a-hex",
    });
    expect(res.glassmorphism).toBe(true);
    expect(res.mediaKind).toBe("image");
    expect(res.textColorMode).toBe("theme");
    expect(res.customTextHex).toBe(DEFAULT_APPEARANCE.customTextHex);
  });

  it("classifies images, GIFs, and MP4/WebM videos accurately", () => {
    expect(inferBackdropMediaKind("image/png", "cover.png")).toBe("image");
    expect(inferBackdropMediaKind("image/webp", "anim.webp")).toBe("image");
    expect(inferBackdropMediaKind("image/gif", "scene.gif")).toBe("gif");
    expect(inferBackdropMediaKind("video/mp4", "rain.mp4")).toBe("video");
    expect(inferBackdropMediaKind("video/webm", "rain.webm")).toBe("video");
    expect(inferBackdropMediaKind("", "fallback.mp4")).toBe("video");
    expect(inferBackdropMediaKind("application/octet-stream", "loop.webm")).toBe("video");
    expect(inferBackdropMediaKind("application/octet-stream", "loop.gif")).toBe("gif");
    expect(inferBackdropMediaKind("application/octet-stream", "photo.jpg")).toBe("image");
    expect(inferBackdropMediaKind("video/quicktime", "clip.mov")).toBeNull();
    expect(inferBackdropMediaKind("text/html", "evil.html")).toBeNull();
    expect(inferBackdropMediaKind("application/pdf", "doc.pdf")).toBeNull();
  });

  it("enforces the 150 MB cap, non-empty check, and supported types on backdrop files", () => {
    expect(MAX_BACKDROP_BYTES).toBe(150 * 1024 * 1024);

    const okVideo = validateBackdropFile({
      type: "video/mp4",
      name: "bg.mp4",
      size: MAX_BACKDROP_BYTES,
    });
    expect(okVideo).toEqual({ kind: "video", mimeType: "video/mp4" });

    const okFallbackMime = validateBackdropFile({
      type: "",
      name: "scene.webm",
      size: 1024,
    });
    expect(okFallbackMime).toEqual({ kind: "video", mimeType: "video/webm" });

    const okGif = validateBackdropFile({
      type: "image/gif",
      name: "wave.gif",
      size: 20 * 1024 * 1024,
    });
    expect(okGif).toEqual({ kind: "gif", mimeType: "image/gif" });

    const tooLarge = validateBackdropFile({
      type: "video/mp4",
      name: "huge.mp4",
      size: MAX_BACKDROP_BYTES + 1,
    });
    expect("error" in tooLarge && tooLarge.error).toContain("150 MB");

    const empty = validateBackdropFile({
      type: "video/webm",
      name: "empty.webm",
      size: 0,
    });
    expect("error" in empty && empty.error).toContain("empty");

    const badType = validateBackdropFile({
      type: "application/x-msdownload",
      name: "app.exe",
      size: 1024,
    });
    expect("error" in badType && badType.error).toContain("MP4/WebM");
  });

  it("formats backdrop file sizes cleanly", () => {
    expect(formatBackdropSize(512)).toBe("1 KB");
    expect(formatBackdropSize(42 * 1024)).toBe("42 KB");
    expect(formatBackdropSize(12.5 * 1024 * 1024)).toBe("12.5 MB");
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
