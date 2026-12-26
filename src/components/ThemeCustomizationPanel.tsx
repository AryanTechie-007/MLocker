"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Palette, Plus, Trash2, Edit2 } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import BackgroundGlassPanel from "@/components/BackgroundGlassPanel";
import {
  CATEGORY_COLORS,
  CUSTOM_THEMES_STORAGE_KEY,
  CUSTOM_THEME_PREFIX,
  DEFAULT_THEME_ID,
  THEME_PALETTES,
  THEME_STORAGE_KEY,
  ThemeId,
  buildCustomPalette,
  isCustomThemeId,
  isThemeId,
  isValidHexColor,
  paletteToCssVars,
  sanitizeCustomTheme,
  type CustomThemeConfig,
} from "@/lib/domain/themes";

const CATEGORY_SWATCHES = [
  { key: "movie", label: "Movies", color: CATEGORY_COLORS.movie },
  { key: "tv", label: "TV Shows", color: CATEGORY_COLORS.tv },
  { key: "anime", label: "Anime", color: CATEGORY_COLORS.anime },
  { key: "manga", label: "Manga", color: CATEGORY_COLORS.manga },
  { key: "novel", label: "Books", color: CATEGORY_COLORS.novel },
  { key: "game", label: "Games", color: CATEGORY_COLORS.game },
];

const CUSTOM_CSS_VAR_KEYS = [
  "--bg-primary",
  "--bg-sidebar",
  "--bg-card",
  "--bg-elevated",
  "--bg-hover",
  "--bg-input",
  "--border-subtle",
  "--border-strong",
  "--accent",
  "--accent-hover",
  "--accent-muted",
  "--accent-soft",
  "--accent-subtle",
  "--accent-border",
  "--accent-contrast",
  "--text-primary",
  "--text-secondary",
  "--text-muted",
];

function clearCustomCssVars() {
  if (typeof document === "undefined") return;
  for (const key of CUSTOM_CSS_VAR_KEYS) {
    document.documentElement.style.removeProperty(key);
  }
}

export function loadCustomThemes(): CustomThemeConfig[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeCustomTheme).filter((x): x is CustomThemeConfig => Boolean(x));
  } catch {
    return [];
  }
}

function saveCustomThemes(list: CustomThemeConfig[]) {
  try {
    window.localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new Event("mlocker-theme-changed"));
  } catch {
    // Ignore storage failures.
  }
}

export function applyCustomThemeToDocument(cfg: CustomThemeConfig) {
  if (typeof document === "undefined") return;
  const palette = buildCustomPalette(cfg);
  const vars = paletteToCssVars(palette);
  document.documentElement.dataset.theme = "custom";
  for (const [k, v] of Object.entries(vars)) {
    document.documentElement.style.setProperty(k, v);
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, cfg.id);
    window.dispatchEvent(new CustomEvent("mlocker-theme-changed", { detail: cfg.id }));
  } catch {
    // Ignore storage errors.
  }
}

export function applyThemeToDocument(themeId: ThemeId) {
  if (typeof document === "undefined") return;
  clearCustomCssVars();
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

function readThemeSnapshot(): string {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeId(stored) || isCustomThemeId(stored)) return stored;
    if (isThemeId(document.documentElement.dataset.theme)) {
      return document.documentElement.dataset.theme;
    }
  } catch {
    // Fall back to default palette.
  }
  return DEFAULT_THEME_ID;
}

const DEFAULT_CUSTOM_DRAFT: Omit<CustomThemeConfig, "id"> = {
  name: "My Custom Theme",
  bgPrimary: "#12131A",
  bgSidebar: "#171923",
  bgCard: "#1E212E",
  accent: "#E06C9F",
  textPrimary: "#EAEAF2",
};

function createCustomThemeId(): string {
  return `${CUSTOM_THEME_PREFIX}${Date.now()}`;
}

export default function ThemeCustomizationPanel() {
  const selected = useSyncExternalStore(
    subscribeTheme,
    readThemeSnapshot,
    () => DEFAULT_THEME_ID
  );
  const customThemesRaw = useSyncExternalStore(
    subscribeTheme,
    () => {
      try {
        return window.localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY) || "[]";
      } catch {
        return "[]";
      }
    },
    () => "[]"
  );
  const customThemes: CustomThemeConfig[] = (() => {
    try {
      const parsed = JSON.parse(customThemesRaw);
      return Array.isArray(parsed)
        ? parsed.map(sanitizeCustomTheme).filter((x): x is CustomThemeConfig => Boolean(x))
        : [];
    } catch {
      return [];
    }
  })();

  const [showBuilder, setShowBuilder] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<CustomThemeConfig, "id">>(DEFAULT_CUSTOM_DRAFT);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const handleSelect = (id: ThemeId) => {
    applyThemeToDocument(id);
  };

  const handleStartNew = () => {
    setEditingId(null);
    setDraft(DEFAULT_CUSTOM_DRAFT);
    setBuilderError(null);
    setShowBuilder(true);
  };

  const handleEditCustom = (cfg: CustomThemeConfig) => {
    setEditingId(cfg.id);
    setDraft({
      name: cfg.name,
      bgPrimary: cfg.bgPrimary,
      bgSidebar: cfg.bgSidebar,
      bgCard: cfg.bgCard,
      accent: cfg.accent,
      textPrimary: cfg.textPrimary,
    });
    setBuilderError(null);
    setShowBuilder(true);
  };

  const handleDeleteCustom = (id: string) => {
    const next = customThemes.filter((t) => t.id !== id);
    saveCustomThemes(next);
    if (selected === id) {
      applyThemeToDocument(DEFAULT_THEME_ID);
    }
  };

  const handleSaveCustom = () => {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      setBuilderError("Give your theme a name.");
      return;
    }
    if (
      !isValidHexColor(draft.bgPrimary) ||
      !isValidHexColor(draft.bgSidebar) ||
      !isValidHexColor(draft.bgCard) ||
      !isValidHexColor(draft.accent) ||
      !isValidHexColor(draft.textPrimary)
    ) {
      setBuilderError("All colors must be valid 6-digit hex values (e.g. #171614).");
      return;
    }
    const id = editingId || createCustomThemeId();
    const entry: CustomThemeConfig = {
      id,
      name: cleanName.slice(0, 40),
      bgPrimary: draft.bgPrimary.toUpperCase(),
      bgSidebar: draft.bgSidebar.toUpperCase(),
      bgCard: draft.bgCard.toUpperCase(),
      accent: draft.accent.toUpperCase(),
      textPrimary: draft.textPrimary.toUpperCase(),
    };
    const next = editingId
      ? customThemes.map((t) => (t.id === editingId ? entry : t))
      : [...customThemes, entry];
    saveCustomThemes(next);
    applyCustomThemeToDocument(entry);
    setShowBuilder(false);
    setEditingId(null);
    setBuilderError(null);
  };

  const previewPalette = (() => {
    try {
      return buildCustomPalette({ id: "custom:preview", ...draft });
    } catch {
      return buildCustomPalette({ id: "custom:preview", ...DEFAULT_CUSTOM_DRAFT });
    }
  })();

  const colorFields: Array<{ key: keyof Omit<CustomThemeConfig, "id" | "name">; label: string }> = [
    { key: "bgPrimary", label: "Background" },
    { key: "bgSidebar", label: "Sidebar / Nav" },
    { key: "bgCard", label: "Cards" },
    { key: "accent", label: "Accent" },
    { key: "textPrimary", label: "Text" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
        Choose a built-in palette or craft your own custom theme. Saved locally on this device — syncs instantly across tabs.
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

        {customThemes.map((cfg) => {
          const palette = buildCustomPalette(cfg);
          const active = selected === cfg.id;
          return (
            <div
              key={cfg.id}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                padding: "12px",
                borderRadius: "var(--radius-card)",
                background: active ? "var(--bg-elevated)" : "var(--bg-card)",
                border: active ? `1px solid ${palette.accent}` : "1px solid var(--border-subtle)",
              }}
            >
              <button
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => applyCustomThemeToDocument(cfg)}
                style={{ all: "unset", cursor: "pointer", display: "flex", flexDirection: "column", gap: "10px" }}
              >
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
                    <BrandMark size={26} accentColor={palette.accent} bgColor={palette.bgSidebar} />
                    <div style={{ width: "22px", height: "18px", borderRadius: "3px", background: palette.bgCard }} />
                    <div style={{ marginLeft: "auto", width: "14px", height: "6px", borderRadius: "999px", background: palette.accent }} />
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                  <div>
                    <div style={{ fontSize: "0.86rem", fontWeight: 600, color: "var(--text-primary)" }}>{cfg.name}</div>
                    <div style={{ fontSize: "0.68rem", fontFamily: "var(--font-mono)", color: "var(--text-muted)" }}>CUSTOM</div>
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
                      }}
                    >
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </div>
              </button>
              <div style={{ display: "flex", gap: "6px", borderTop: "1px solid var(--border-subtle)", paddingTop: "8px" }}>
                <button type="button" onClick={() => handleEditCustom(cfg)} className="btn-ghost btn-sm" style={{ padding: "4px 8px" }}>
                  <Edit2 size={12} /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteCustom(cfg.id)}
                  className="btn-ghost btn-sm"
                  style={{ padding: "4px 8px", color: "var(--status-dropped)" }}
                >
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create Custom Theme */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
        <button type="button" onClick={handleStartNew} className="btn-secondary btn-sm">
          <Plus size={13} /> Create Your Own Theme
        </button>
      </div>

      {showBuilder && (
        <div
          style={{
            padding: "16px",
            borderRadius: "var(--radius-card)",
            background: "var(--bg-subtle)",
            border: "1px solid var(--border-strong)",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 600, fontSize: "0.9rem", color: "var(--text-primary)" }}>
              <Palette size={15} style={{ color: "var(--accent)" }} />
              {editingId ? "Edit Custom Theme" : "New Custom Theme"}
            </div>
            <div
              aria-hidden="true"
              style={{
                display: "flex",
                width: "140px",
                height: "30px",
                borderRadius: "6px",
                overflow: "hidden",
                border: `1px solid ${previewPalette.borderSubtle}`,
              }}
            >
              <div style={{ width: "22%", background: previewPalette.bgSidebar }} />
              <div style={{ flex: 1, background: previewPalette.bgPrimary, display: "flex", alignItems: "center", padding: "0 6px", gap: "5px" }}>
                <div style={{ width: "26px", height: "14px", borderRadius: "3px", background: previewPalette.bgCard }} />
                <div style={{ marginLeft: "auto", width: "16px", height: "8px", borderRadius: "999px", background: previewPalette.accent }} />
              </div>
            </div>
          </div>

          <div>
            <label className="field-label">Theme Name</label>
            <input
              type="text"
              maxLength={40}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="e.g. Synthwave Night"
              className="input-control"
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "10px" }}>
            {colorFields.map(({ key, label }) => (
              <div key={key} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label className="field-label" style={{ margin: 0 }}>{label}</label>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <input
                    type="color"
                    value={isValidHexColor(draft[key]) ? draft[key] : "#000000"}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value.toUpperCase() })}
                    style={{ width: "34px", height: "34px", padding: "2px", border: "1px solid var(--border-subtle)", borderRadius: "6px", background: "var(--bg-card)", cursor: "pointer" }}
                    aria-label={`${label} color picker`}
                  />
                  <input
                    type="text"
                    value={draft[key]}
                    maxLength={7}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                    className="input-control"
                    style={{ fontFamily: "var(--font-mono)", fontSize: "0.78rem", padding: "6px 8px" }}
                  />
                </div>
              </div>
            ))}
          </div>

          {builderError && (
            <div style={{ fontSize: "0.8rem", color: "var(--status-dropped)" }}>{builderError}</div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
            <button type="button" onClick={() => setShowBuilder(false)} className="btn-secondary btn-sm">
              Cancel
            </button>
            <button type="button" onClick={handleSaveCustom} className="btn-primary btn-sm">
              Save &amp; Apply
            </button>
          </div>
        </div>
      )}

      {/* Background Image & Glass Tint (v3.1.0) */}
      <BackgroundGlassPanel />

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
