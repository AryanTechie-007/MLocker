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
