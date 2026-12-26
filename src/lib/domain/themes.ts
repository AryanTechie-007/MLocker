/**
 * Pure domain color palette definitions for MLocker v1.6.0.
 * Zero framework imports — shared by Web/Desktop theme switcher, charts, and tests.
 */

export type ThemeId =
  | "midnight-amber"
  | "obsidian-blue"
  | "forest-noir"
  | "burgundy-cinema"
  | "graphite-minimal";

export interface ThemePalette {
  id: ThemeId;
  name: string;
  tagline: string;
  bgPrimary: string;
  bgSidebar: string;
  bgCard: string;
  bgElevated: string;
  bgHover: string;
  borderSubtle: string;
  borderStrong: string;
  accent: string;
  accentHover: string;
  accentMuted: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  success: string;
  warning: string;
  error: string;
}

export const THEME_STORAGE_KEY = "mlocker-theme";
export const DEFAULT_THEME_ID: ThemeId = "midnight-amber";

export const CATEGORY_COLORS: Record<string, string> = {
  movie: "#C58B74",
  tv: "#8B9FBD",
  anime: "#B99AC7",
  manga: "#C6A675",
  novel: "#91A888",
  book: "#91A888",
  game: "#79ABA6",
};

export function getCategoryColor(mediaType: string): string {
  return CATEGORY_COLORS[mediaType.toLowerCase()] ?? "#C9A66B";
}

export const THEME_PALETTES: ThemePalette[] = [
  {
    id: "midnight-amber",
    name: "Midnight Amber",
    tagline: "Warm charcoal with muted brass — editorial cinema archive",
    bgPrimary: "#171614",
    bgSidebar: "#1D1B18",
    bgCard: "#24221F",
    bgElevated: "#302D28",
    bgHover: "#36322C",
    borderSubtle: "#38352F",
    borderStrong: "#514B40",
    accent: "#C9A66B",
    accentHover: "#DDBB80",
    accentMuted: "#3D3323",
    textPrimary: "#EAE5DB",
    textSecondary: "#A49D91",
    textMuted: "#777166",
    success: "#91A888",
    warning: "#D1AB67",
    error: "#C47B75",
  },
  {
    id: "obsidian-blue",
    name: "Obsidian Blue",
    tagline: "Cool slate charcoal with calm steel-blue accents",
    bgPrimary: "#12151B",
    bgSidebar: "#161A22",
    bgCard: "#1C212B",
    bgElevated: "#252C38",
    bgHover: "#2D3544",
    borderSubtle: "#313948",
    borderStrong: "#465165",
    accent: "#7AA2C8",
    accentHover: "#94B7D9",
    accentMuted: "#223142",
    textPrimary: "#E4E8EE",
    textSecondary: "#9AA4B4",
    textMuted: "#6F7887",
    success: "#7EAB92",
    warning: "#CFA968",
    error: "#C4777A",
  },
  {
    id: "forest-noir",
    name: "Forest Noir",
    tagline: "Deep pine charcoal with sage brass undertones",
    bgPrimary: "#131715",
    bgSidebar: "#171C19",
    bgCard: "#1E2420",
    bgElevated: "#272F2A",
    bgHover: "#2F3933",
    borderSubtle: "#333D37",
    borderStrong: "#48564D",
    accent: "#8FAE88",
    accentHover: "#A7C2A0",
    accentMuted: "#28342A",
    textPrimary: "#E6EAE4",
    textSecondary: "#9FA89C",
    textMuted: "#727B70",
    success: "#8DB189",
    warning: "#C8A86B",
    error: "#C27B76",
  },
  {
    id: "burgundy-cinema",
    name: "Burgundy Cinema",
    tagline: "Rich velvet noir with dusty rose vintage warmth",
    bgPrimary: "#181314",
    bgSidebar: "#1E1719",
    bgCard: "#261E20",
    bgElevated: "#32272A",
    bgHover: "#3B2E32",
    borderSubtle: "#3E3034",
    borderStrong: "#564449",
    accent: "#C4848B",
    accentHover: "#D69CA2",
    accentMuted: "#3B2528",
    textPrimary: "#EDE5E3",
    textSecondary: "#AC9D9A",
    textMuted: "#7D706D",
    success: "#8FA88B",
    warning: "#D0A96A",
    error: "#CE7372",
  },
  {
    id: "graphite-minimal",
    name: "Graphite Minimal",
    tagline: "Neutral matte graphite with stone-silver precision",
    bgPrimary: "#151617",
    bgSidebar: "#1A1B1D",
    bgCard: "#212325",
    bgElevated: "#2B2D30",
    bgHover: "#33363A",
    borderSubtle: "#36393D",
    borderStrong: "#4C5056",
    accent: "#B8B4AA",
    accentHover: "#CEC9BF",
    accentMuted: "#323230",
    textPrimary: "#EAEAE8",
    textSecondary: "#A0A09C",
    textMuted: "#747470",
    success: "#8DA889",
    warning: "#C9A86A",
    error: "#C27A76",
  },
];

export const VALID_THEME_IDS: ReadonlySet<string> = new Set(
  THEME_PALETTES.map((t) => t.id)
);

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && VALID_THEME_IDS.has(value);
}

export function getThemePalette(id: string | null | undefined): ThemePalette {
  const found = THEME_PALETTES.find((t) => t.id === id);
  return found ?? THEME_PALETTES[0];
}

export const CUSTOM_THEMES_STORAGE_KEY = "mlocker-custom-themes";
export const CUSTOM_THEME_PREFIX = "custom:";

export interface CustomThemeConfig {
  id: string;
  name: string;
  bgPrimary: string;
  bgSidebar: string;
  bgCard: string;
  accent: string;
  textPrimary: string;
}

export function isCustomThemeId(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(CUSTOM_THEME_PREFIX) && value.length > CUSTOM_THEME_PREFIX.length;
}

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g).toString(16).padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`.toUpperCase();
}

function mixHex(a: string, b: string, weightB: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const wa = 1 - weightB;
  return rgbToHex(ar * wa + br * weightB, ag * wa + bg * weightB, ab * wa + bb * weightB);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function sanitizeCustomTheme(raw: unknown): CustomThemeConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 40) : "";
  const id = typeof r.id === "string" && isCustomThemeId(r.id) ? r.id : "";
  if (!id || !name) return null;
  if (
    !isValidHexColor(r.bgPrimary) ||
    !isValidHexColor(r.bgSidebar) ||
    !isValidHexColor(r.bgCard) ||
    !isValidHexColor(r.accent) ||
    !isValidHexColor(r.textPrimary)
  ) {
    return null;
  }
  return {
    id,
    name,
    bgPrimary: r.bgPrimary.trim().toUpperCase(),
    bgSidebar: r.bgSidebar.trim().toUpperCase(),
    bgCard: r.bgCard.trim().toUpperCase(),
    accent: r.accent.trim().toUpperCase(),
    textPrimary: r.textPrimary.trim().toUpperCase(),
  };
}

export function buildCustomPalette(cfg: CustomThemeConfig): ThemePalette {
  const isLight = relativeLuminance(cfg.bgPrimary) > 0.45;
  const shiftTarget = isLight ? "#000000" : "#FFFFFF";
  const bgElevated = mixHex(cfg.bgCard, shiftTarget, 0.08);
  const bgHover = mixHex(cfg.bgCard, shiftTarget, 0.14);
  const borderSubtle = mixHex(cfg.bgCard, cfg.textPrimary, 0.14);
  const borderStrong = mixHex(cfg.bgCard, cfg.textPrimary, 0.28);
  const accentHover = mixHex(cfg.accent, "#FFFFFF", isLight ? 0.08 : 0.18);
  const accentMuted = mixHex(cfg.bgPrimary, cfg.accent, 0.22);
  const textSecondary = mixHex(cfg.textPrimary, cfg.bgPrimary, 0.34);
  const textMuted = mixHex(cfg.textPrimary, cfg.bgPrimary, 0.56);

  return {
    id: "midnight-amber",
    name: cfg.name,
    tagline: "Custom user-created palette",
    bgPrimary: cfg.bgPrimary,
    bgSidebar: cfg.bgSidebar,
    bgCard: cfg.bgCard,
    bgElevated,
    bgHover,
    borderSubtle,
    borderStrong,
    accent: cfg.accent,
    accentHover,
    accentMuted,
    textPrimary: cfg.textPrimary,
    textSecondary,
    textMuted,
    success: "#91A888",
    warning: "#D1AB67",
    error: "#C47B75",
  };
}

export function paletteToCssVars(palette: ThemePalette): Record<string, string> {
  const [ar, ag, ab] = hexToRgb(palette.accent);
  const accentContrast = relativeLuminance(palette.accent) > 0.45 ? "#141312" : "#F5F3EE";
  const bgInput = mixHex(palette.bgPrimary, relativeLuminance(palette.bgPrimary) > 0.45 ? "#FFFFFF" : "#000000", 0.12);
  return {
    "--bg-primary": palette.bgPrimary,
    "--bg-sidebar": palette.bgSidebar,
    "--bg-card": palette.bgCard,
    "--bg-elevated": palette.bgElevated,
    "--bg-hover": palette.bgHover,
    "--bg-input": bgInput,
    "--border-subtle": palette.borderSubtle,
    "--border-strong": palette.borderStrong,
    "--accent": palette.accent,
    "--accent-hover": palette.accentHover,
    "--accent-muted": palette.accentMuted,
    "--accent-soft": `rgba(${ar}, ${ag}, ${ab}, 0.14)`,
    "--accent-subtle": `rgba(${ar}, ${ag}, ${ab}, 0.08)`,
    "--accent-border": `rgba(${ar}, ${ag}, ${ab}, 0.36)`,
    "--accent-contrast": accentContrast,
    "--text-primary": palette.textPrimary,
    "--text-secondary": palette.textSecondary,
    "--text-muted": palette.textMuted,
  };
}
