"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Film, Image as ImageIcon, RotateCcw, Trash2 } from "lucide-react";
import {
  APPEARANCE_CHANGED_EVENT,
  APPEARANCE_STORAGE_KEY,
  BACKDROP_FILE_ACCEPT,
  BACKGROUND_TINT_SWATCHES,
  DEFAULT_APPEARANCE,
  applyAppearanceToDocument,
  clearBackdropMedia,
  formatBackdropSize,
  loadAppearanceSettings,
  resolveAppearanceTextColors,
  saveAppearanceSettings,
  saveBackdropMediaBlob,
  validateBackdropFile,
  type AppearanceSettings,
  type AppearanceTextColorMode,
} from "@/lib/appearance";
import { useToast } from "@/components/Toast";

function subscribeAppearance(onChange: () => void) {
  window.addEventListener(APPEARANCE_CHANGED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(APPEARANCE_CHANGED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readAppearanceSnapshot(): string {
  try {
    return window.localStorage.getItem(APPEARANCE_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export default function BackgroundGlassPanel() {
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [savingMedia, setSavingMedia] = useState(false);
  const rawSnapshot = useSyncExternalStore(
    subscribeAppearance,
    readAppearanceSnapshot,
    () => ""
  );
  const settings: AppearanceSettings = rawSnapshot ? loadAppearanceSettings() : DEFAULT_APPEARANCE;

  useEffect(() => {
    applyAppearanceToDocument(loadAppearanceSettings());
  }, [rawSnapshot]);

  const update = (patch: Partial<AppearanceSettings>) => {
    const next = { ...settings, ...patch };
    saveAppearanceSettings(next);
    applyAppearanceToDocument(next);
  };

  const handlePickFile = async (file: File | undefined) => {
    if (!file) return;
    const validation = validateBackdropFile({
      type: file.type,
      name: file.name,
      size: file.size,
    });
    if ("error" in validation) {
      showToast(validation.error, "error");
      return;
    }
    setSavingMedia(true);
    try {
      await saveBackdropMediaBlob(file, validation);
      const nextTextMode: AppearanceTextColorMode =
        settings.textColorMode === "theme" ? "light" : settings.textColorMode;
      update({
        hasImage: true,
        imageName: file.name,
        mediaKind: validation.kind,
        videoPaused: false,
        glassmorphism: true,
        textColorMode: nextTextMode,
      });
      const label =
        validation.kind === "video"
          ? `Video background saved (${formatBackdropSize(file.size)})`
          : validation.kind === "gif"
            ? `GIF background saved (${formatBackdropSize(file.size)})`
            : "Background updated";
      showToast(`${label} — Glassmorphism & readable text enabled`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not load background media", "error");
    } finally {
      setSavingMedia(false);
    }
  };

  const handleClearImage = async () => {
    await clearBackdropMedia();
    update({ hasImage: false, imageName: null, mediaKind: "image", videoPaused: false });
    showToast("Background media removed", "info");
  };

  const handleReset = async () => {
    await clearBackdropMedia();
    const fresh = { ...DEFAULT_APPEARANCE };
    saveAppearanceSettings(fresh);
    applyAppearanceToDocument(fresh);
    showToast("Background & glass reset to defaults", "info");
  };

  const previewText = resolveAppearanceTextColors(settings);
  const previewSurfaceBg =
    previewText.polarity === "light" ? "rgba(248, 250, 252, 0.72)" : "rgba(14, 16, 22, 0.56)";
  const previewSurfaceBorder =
    previewText.polarity === "light" ? "rgba(15, 23, 42, 0.16)" : "rgba(255, 255, 255, 0.16)";

  const textPresets: Array<{ id: AppearanceTextColorMode; label: string; desc: string }> = [
    { id: "theme", label: "Theme Default", desc: "Use palette text" },
    { id: "light", label: "Crisp Light", desc: "White text · smoked glass" },
    { id: "dark", label: "Crisp Dark", desc: "Ink text · pearl glass" },
    { id: "custom", label: "Custom", desc: "Pick any color" },
  ];

  const sliders: Array<{
    key: "frost" | "tint" | "saturation" | "surfaceWash";
    label: string;
    desc: string;
  }> = [
    { key: "frost", label: "Frost", desc: "How blurred the picture behind the glass is. At the far left the glass is clear." },
    { key: "tint", label: "Tint", desc: "How much of the background color lies over the picture." },
    { key: "saturation", label: "Colour saturation", desc: "How vivid the colours seen through the glass are." },
    { key: "surfaceWash", label: "Surface wash", desc: "How strongly the frosted glass tints behind cards and the sidebar." },
  ];

  return (
    <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
        <div>
          <h4 style={{ margin: 0, fontSize: "0.92rem", fontWeight: 600, color: "var(--text-primary)" }}>
            Background Media &amp; Glass Tint
          </h4>
          <p style={{ margin: "2px 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            Personalize MLocker with a local image, animated GIF, or MP4/WebM video (up to 150 MB), tint color, frost blur, and translucent card wash.
          </p>
        </div>
        <button type="button" onClick={() => void handleReset()} className="btn-secondary btn-sm">
          <RotateCcw size={12} /> Reset to defaults
        </button>
      </div>

      {/* Wallpaper / GIF / Video picker */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          padding: "12px",
          borderRadius: "var(--radius-control)",
          background: "var(--bg-card)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
            {settings.hasImage && settings.mediaKind === "video" ? (
              <Film size={17} style={{ color: "var(--accent)", flexShrink: 0 }} />
            ) : (
              <ImageIcon size={17} style={{ color: "var(--accent)", flexShrink: 0 }} />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.84rem", fontWeight: 600, color: "var(--text-primary)" }}>
                <span>Background media</span>
                {settings.hasImage && settings.mediaKind !== "image" && (
                  <span
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "0.64rem",
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                      padding: "1px 6px",
                      borderRadius: "999px",
                      background: "var(--accent-soft)",
                      color: "var(--accent)",
                      border: "1px solid var(--accent-border)",
                    }}
                  >
                    {settings.mediaKind}
                  </span>
                )}
              </div>
              <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {settings.hasImage
                  ? settings.imageName || "Saved background"
                  : "Images, GIFs, or MP4/WebM videos up to 150 MB (stored locally)"}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <input
              ref={fileRef}
              type="file"
              accept={BACKDROP_FILE_ACCEPT}
              hidden
              onChange={(e) => {
                void handlePickFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="btn-secondary btn-sm"
              disabled={savingMedia}
            >
              {savingMedia ? "Saving…" : "Browse"}
            </button>
            {settings.hasImage && (
              <button
                type="button"
                onClick={() => void handleClearImage()}
                className="btn-ghost btn-sm"
                style={{ color: "var(--status-dropped)" }}
                disabled={savingMedia}
              >
                <Trash2 size={13} /> Clear
              </button>
            )}
          </div>
        </div>

        {settings.hasImage && settings.mediaKind === "video" && (
          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "12px",
              cursor: "pointer",
              borderTop: "1px solid var(--border-subtle)",
              paddingTop: "10px",
            }}
          >
            <div>
              <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-primary)" }}>
                Pause background video
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "2px" }}>
                Videos loop muted and auto-pause when the window is hidden or reduced motion is enabled.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.videoPaused}
              onChange={(e) => update({ videoPaused: e.target.checked })}
              aria-label="Pause background video"
              style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px", flexShrink: 0 }}
            />
          </label>
        )}
      </div>

      {/* Glassmorphism Mode & Readable Text Color */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          padding: "12px",
          borderRadius: "var(--radius-control)",
          background: "var(--bg-card)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <label style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px", cursor: "pointer" }}>
          <div>
            <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-primary)" }}>
              Full Glassmorphism Mode
            </div>
            <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)", marginTop: "2px" }}>
              Move the sidebar, spotlight hero, cards, inputs, buttons, stats strip, and dialogs onto unified frosted glass.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.glassmorphism}
            onChange={(e) => update({ glassmorphism: e.target.checked })}
            aria-label="Enable full glassmorphism mode"
            style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px", flexShrink: 0 }}
          />
        </label>

        <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "10px", display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-primary)" }}>
              Readable text color
            </span>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.74rem", color: "var(--text-secondary)", cursor: "pointer" }}>
              Custom:
              <input
                type="color"
                value={settings.customTextHex}
                onChange={(e) => update({ textColorMode: "custom", customTextHex: e.target.value.toUpperCase() })}
                aria-label="Custom readable text color"
                style={{ width: "26px", height: "22px", padding: "1px", borderRadius: "4px", border: "1px solid var(--border-subtle)", background: "transparent", cursor: "pointer" }}
              />
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem" }}>{settings.customTextHex}</span>
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "8px" }}>
            {textPresets.map((preset) => {
              const active = settings.textColorMode === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => update({ textColorMode: preset.id })}
                  style={{
                    textAlign: "left",
                    padding: "8px 10px",
                    borderRadius: "var(--radius-control)",
                    border: active ? "1px solid var(--accent)" : "1px solid var(--border-subtle)",
                    background: active ? "var(--accent-soft)" : "transparent",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--text-primary)" }}>{preset.label}</div>
                  <div style={{ fontSize: "0.69rem", color: "var(--text-muted)" }}>{preset.desc}</div>
                </button>
              );
            })}
          </div>

          {/* Live readability preview */}
          <div
            aria-label="Text readability preview"
            style={{
              padding: "10px 12px",
              borderRadius: "8px",
              background: previewSurfaceBg,
              border: `1px solid ${previewSurfaceBorder}`,
              backdropFilter: "blur(12px)",
              display: "flex",
              flexDirection: "column",
              gap: "2px",
            }}
          >
            <div style={{ fontSize: "0.86rem", fontWeight: 700, color: previewText.override?.primary ?? "var(--text-primary)" }}>
              Preview Heading — Crisp &amp; Readable
            </div>
            <div style={{ fontSize: "0.76rem", color: previewText.override?.secondary ?? "var(--text-secondary)" }}>
              Secondary subtitle and metadata stay easy to read over your wallpaper.
            </div>
            <div style={{ fontSize: "0.7rem", color: previewText.override?.muted ?? "var(--text-muted)" }}>
              Muted hint · Polarity: {previewText.polarity === "light" ? "Light glass (dark ink)" : "Smoked dark glass (light ink)"}
            </div>
          </div>
        </div>
      </div>

      {/* 16 RustyFiles-style Background Tint Swatches */}
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <span style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text-primary)" }}>Background color</span>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.74rem", color: "var(--text-secondary)", cursor: "pointer" }}>
            Custom:
            <input
              type="color"
              value={settings.customTintHex}
              onChange={(e) => update({ tintId: "custom", customTintHex: e.target.value.toUpperCase() })}
              aria-label="Custom background tint color"
              style={{ width: "26px", height: "22px", padding: "1px", borderRadius: "4px", border: "1px solid var(--border-subtle)", background: "transparent", cursor: "pointer" }}
            />
          </label>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
            gap: "8px",
          }}
        >
          {BACKGROUND_TINT_SWATCHES.map((swatch) => {
            const active = settings.tintId === swatch.id;
            return (
              <button
                key={swatch.id}
                type="button"
                onClick={() => update({ tintId: swatch.id })}
                style={{
                  all: "unset",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "4px",
                  padding: "4px",
                  borderRadius: "8px",
                  border: active ? "1px solid var(--accent)" : "1px solid transparent",
                  background: active ? "var(--accent-soft)" : "transparent",
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: "100%",
                    height: "34px",
                    borderRadius: "6px",
                    background: swatch.hex ?? "rgba(128,128,128,0.28)",
                    border: "1px solid rgba(255,255,255,0.12)",
                  }}
                />
                <span style={{ fontSize: "0.71rem", color: active ? "var(--text-primary)" : "var(--text-secondary)" }}>
                  {swatch.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Frost / Tint / Saturation / Surface Wash Sliders */}
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {sliders.map((s) => (
          <div key={s.key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 220px" }}>
              <div style={{ fontSize: "0.84rem", fontWeight: 500, color: "var(--text-primary)" }}>{s.label}</div>
              <div style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>{s.desc}</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", width: "220px", maxWidth: "100%" }}>
              <input
                type="range"
                min={0}
                max={100}
                value={settings[s.key]}
                onChange={(e) => update({ [s.key]: Number(e.target.value) })}
                aria-label={s.label}
                style={{ flex: 1, accentColor: "var(--accent)", cursor: "pointer" }}
              />
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", color: "var(--text-secondary)", width: "28px", textAlign: "right" }}>
                {settings[s.key]}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
