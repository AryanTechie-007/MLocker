"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { Image as ImageIcon, RotateCcw, Trash2 } from "lucide-react";
import {
  APPEARANCE_CHANGED_EVENT,
  APPEARANCE_STORAGE_KEY,
  BACKGROUND_TINT_SWATCHES,
  DEFAULT_APPEARANCE,
  applyAppearanceToDocument,
  clearBackdropImageDataUrl,
  loadAppearanceSettings,
  readImageFileAsDataUrl,
  saveAppearanceSettings,
  saveBackdropImageDataUrl,
  type AppearanceSettings,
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
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      await saveBackdropImageDataUrl(dataUrl);
      update({ hasImage: true, imageName: file.name });
      showToast("Background image updated", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not load image", "error");
    }
  };

  const handleClearImage = async () => {
    await clearBackdropImageDataUrl();
    update({ hasImage: false, imageName: null });
    showToast("Background image removed", "info");
  };

  const handleReset = async () => {
    await clearBackdropImageDataUrl();
    const fresh = { ...DEFAULT_APPEARANCE };
    saveAppearanceSettings(fresh);
    applyAppearanceToDocument(fresh);
    showToast("Background & glass reset to defaults", "info");
  };

  const sliders: Array<{
    key: "frost" | "tint" | "saturation" | "surfaceWash";
    label: string;
    desc: string;
  }> = [
    { key: "frost", label: "Frost", desc: "How blurred the picture behind the glass is. At the far left the glass is clear." },
    { key: "tint", label: "Tint", desc: "How much of the background color lies over the picture." },
    { key: "saturation", label: "Colour saturation", desc: "How vivid the colours seen through the glass are." },
    { key: "surfaceWash", label: "Surface wash", desc: "How strongly the app's own surfaces cover the glass." },
  ];

  return (
    <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
        <div>
          <h4 style={{ margin: 0, fontSize: "0.92rem", fontWeight: 600, color: "var(--text-primary)" }}>
            Background Image &amp; Glass Tint
          </h4>
          <p style={{ margin: "2px 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            Personalize MLocker with a local wallpaper, tint color, frost blur, and translucent card wash.
          </p>
        </div>
        <button type="button" onClick={() => void handleReset()} className="btn-secondary btn-sm">
          <RotateCcw size={12} /> Reset to defaults
        </button>
      </div>

      {/* Wallpaper picker */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          flexWrap: "wrap",
          padding: "12px",
          borderRadius: "var(--radius-control)",
          background: "var(--bg-card)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
          <ImageIcon size={17} style={{ color: "var(--accent)", flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text-primary)" }}>Background image</div>
            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {settings.hasImage ? settings.imageName || "Saved wallpaper" : "None selected (stored locally on device)"}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              void handlePickFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary btn-sm">
            Browse
          </button>
          {settings.hasImage && (
            <button type="button" onClick={() => void handleClearImage()} className="btn-ghost btn-sm" style={{ color: "var(--status-dropped)" }}>
              <Trash2 size={13} /> Clear
            </button>
          )}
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
