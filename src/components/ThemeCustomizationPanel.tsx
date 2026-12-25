"use client";

import { useSyncExternalStore } from "react";
import { Check } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import {
  CATEGORY_COLORS,
  DEFAULT_THEME_ID,
  THEME_PALETTES,
  THEME_STORAGE_KEY,
  ThemeId,
  isThemeId,
} from "@/lib/domain/themes";

const CATEGORY_SWATCHES = [
  { key: "movie", label: "Movies", color: CATEGORY_COLORS.movie },
  { key: "tv", label: "TV Shows", color: CATEGORY_COLORS.tv },
  { key: "anime", label: "Anime", color: CATEGORY_COLORS.anime },
  { key: "manga", label: "Manga", color: CATEGORY_COLORS.manga },
  { key: "novel", label: "Books", color: CATEGORY_COLORS.novel },
  { key: "game", label: "Games", color: CATEGORY_COLORS.game },
];

export function applyThemeToDocument(themeId: ThemeId) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = themeId;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    window.dispatchEvent(new CustomEvent("mlocker-theme-changed", { detail: themeId }));
  } catch {
    // Ignore storage errors (private browsing, restricted frames).
  }
}

function subscribeTheme(onChange: () => void) {
  window.addEventListener("mlocker-theme-changed", onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener("mlocker-theme-changed", onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readThemeSnapshot(): ThemeId {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeId(stored)) return stored;
    if (isThemeId(document.documentElement.dataset.theme)) {
      return document.documentElement.dataset.theme;
    }
  } catch {
    // Fall back to default palette.
  }
  return DEFAULT_THEME_ID;
}

export default function ThemeCustomizationPanel() {
  const selected = useSyncExternalStore(
    subscribeTheme,
    readThemeSnapshot,
    () => DEFAULT_THEME_ID
  );

  const handleSelect = (id: ThemeId) => {
    applyThemeToDocument(id);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
        Choose a calm, poster-first palette following the 70–25–5 rule. Saved locally on this device — syncs instantly across tabs.
      </p>

      <div
        role="radiogroup"
        aria-label="Color palette"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))",
          gap: "10px",
        }}
      >
        {THEME_PALETTES.map((palette) => {
          const active = selected === palette.id;
          return (
            <button
              key={palette.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => handleSelect(palette.id)}
              style={{
                textAlign: "left",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                padding: "12px",
                borderRadius: "var(--radius-card)",
                background: active ? "var(--bg-elevated)" : "var(--bg-card)",
                border: active
                  ? `1px solid ${palette.accent}`
                  : "1px solid var(--border-subtle)",
                cursor: "pointer",
                transition: "border-color 0.16s ease, background-color 0.16s ease",
              }}
            >
              {/* Mini 70-25-5 palette preview */}
              <div
                aria-hidden="true"
                style={{
                  display: "flex",
                  height: "36px",
                  borderRadius: "6px",
                  overflow: "hidden",
                  border: `1px solid ${palette.borderSubtle}`,
                }}
              >
                <div style={{ width: "18%", background: palette.bgSidebar }} />
                <div
                  style={{
                    flex: 1,
                    background: palette.bgPrimary,
                    display: "flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "0 8px",
                  }}
                >
                  <div
                    style={{
                      width: "28px",
                      height: "28px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <BrandMark size={26} accentColor={palette.accent} bgColor={palette.bgSidebar} />
                  </div>
                  <div
                    style={{
                      width: "22px",
                      height: "18px",
                      borderRadius: "3px",
                      background: palette.bgCard,
                      border: `1px solid ${palette.borderSubtle}`,
                    }}
                  />
                  <div
                    style={{
                      width: "22px",
                      height: "18px",
                      borderRadius: "3px",
                      background: palette.bgElevated,
                      border: `1px solid ${palette.borderSubtle}`,
                    }}
                  />
                  <div
                    style={{
                      marginLeft: "auto",
                      width: "14px",
                      height: "6px",
                      borderRadius: "999px",
                      background: palette.accent,
                    }}
                  />
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: "0.86rem",
                      fontWeight: 600,
                      color: "var(--text-primary)",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    <span>{palette.name}</span>
                    {palette.id === DEFAULT_THEME_ID && (
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: "0.62rem",
                          color: "var(--text-muted)",
                          textTransform: "uppercase",
                        }}
                      >
                        Default
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: "0.73rem", color: "var(--text-secondary)", marginTop: "2px", lineHeight: 1.35 }}>
                    {palette.tagline}
                  </div>
                </div>
                {active && (
                  <span
                    aria-hidden="true"
                    style={{
                      width: "20px",
                      height: "20px",
                      borderRadius: "999px",
                      background: palette.accent,
                      color: "#141312",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Category Accent Key */}
      <div
        style={{
          borderTop: "1px solid var(--border-subtle)",
          paddingTop: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        <span style={{ fontSize: "0.75rem", fontWeight: 500, color: "var(--text-muted)" }}>
          Muted category colors (badges, icons &amp; analytics only)
        </span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px" }}>
          {CATEGORY_SWATCHES.map((c) => (
            <span
              key={c.key}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "0.76rem",
                color: "var(--text-secondary)",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: "8px",
                  height: "8px",
                  borderRadius: "999px",
                  background: c.color,
                }}
              />
              {c.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
