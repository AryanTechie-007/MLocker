/**
 * Local-only appearance preferences for custom background image, tint color,
 * frost blur, saturation, translucent surface wash, glassmorphism mode, and
 * readable text color overrides.
 * Image bytes stay inside IndexedDB on-device (zero external file:// paths or uploads).
 */

import { relativeLuminance } from "@/lib/domain/themes";

export interface BackgroundTintSwatch {
  id: string;
  label: string;
  hex: string | null;
}

export const BACKGROUND_TINT_SWATCHES: BackgroundTintSwatch[] = [
  { id: "default", label: "Default", hex: null },
  { id: "goldenrod", label: "Goldenrod", hex: "#8A6D1F" },
  { id: "orange", label: "Orange", hex: "#9E4F26" },
  { id: "brick-red", label: "Brick red", hex: "#8C3B3B" },
  { id: "red", label: "Red", hex: "#A13E44" },
  { id: "rose", label: "Rose", hex: "#B82B6B" },
  { id: "purple", label: "Purple", hex: "#6F217B" },
  { id: "iris", label: "Iris", hex: "#685BA0" },
  { id: "blue", label: "Blue", hex: "#1B5694" },
  { id: "sea", label: "Sea", hex: "#1D5E63" },
  { id: "mint", label: "Mint", hex: "#2A7A68" },
  { id: "green", label: "Green", hex: "#397035" },
  { id: "camouflage", label: "Camouflage", hex: "#5C6862" },
  { id: "storm", label: "Storm", hex: "#45423F" },
  { id: "blue-gray", label: "Blue gray", hex: "#495466" },
  { id: "gray", label: "Gray", hex: "#57595E" },
];

export type AppearanceTextColorMode = "theme" | "light" | "dark" | "custom";

export interface AppearanceSettings {
  hasImage: boolean;
  imageName: string | null;
  tintId: string;
  customTintHex: string;
  frost: number;       // 0..100
  tint: number;        // 0..100
  saturation: number;  // 0..100 (maps to 0%..180% CSS saturate)
  surfaceWash: number; // 0..100 (opacity of app cards/sidebar)
  glassmorphism: boolean;
  textColorMode: AppearanceTextColorMode;
  customTextHex: string;
}

export const APPEARANCE_STORAGE_KEY = "mlocker-appearance";
export const APPEARANCE_CHANGED_EVENT = "mlocker-appearance-changed";

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  hasImage: false,
  imageName: null,
  tintId: "default",
  customTintHex: "#6F217B",
  frost: 52,
  tint: 50,
  saturation: 62,
  surfaceWash: 55,
  glassmorphism: false,
  textColorMode: "theme",
  customTextHex: "#F8FAFC",
};

function clamp100(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

const VALID_TEXT_MODES: ReadonlySet<string> = new Set(["theme", "light", "dark", "custom"]);

function normalizeHex(raw: unknown, fallback: string): string {
  return typeof raw === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.trim())
    ? raw.trim().toUpperCase()
    : fallback;
}

export function sanitizeAppearance(raw: unknown): AppearanceSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_APPEARANCE };
  const r = raw as Record<string, unknown>;
  const validTint =
    r.tintId === "custom" || BACKGROUND_TINT_SWATCHES.some((s) => s.id === r.tintId)
      ? String(r.tintId)
      : "default";
  const textColorMode: AppearanceTextColorMode =
    typeof r.textColorMode === "string" && VALID_TEXT_MODES.has(r.textColorMode)
      ? (r.textColorMode as AppearanceTextColorMode)
      : "theme";
  return {
    hasImage: Boolean(r.hasImage),
    imageName: typeof r.imageName === "string" ? r.imageName.slice(0, 120) : null,
    tintId: validTint,
    customTintHex: normalizeHex(r.customTintHex, DEFAULT_APPEARANCE.customTintHex),
    frost: clamp100(r.frost, DEFAULT_APPEARANCE.frost),
    tint: clamp100(r.tint, DEFAULT_APPEARANCE.tint),
    saturation: clamp100(r.saturation, DEFAULT_APPEARANCE.saturation),
    surfaceWash: clamp100(r.surfaceWash, DEFAULT_APPEARANCE.surfaceWash),
    glassmorphism: Boolean(r.glassmorphism),
    textColorMode,
    customTextHex: normalizeHex(r.customTextHex, DEFAULT_APPEARANCE.customTextHex),
  };
}

export function resolveTintColor(settings: AppearanceSettings): string | null {
  if (settings.tintId === "custom") return settings.customTintHex;
  return BACKGROUND_TINT_SWATCHES.find((s) => s.id === settings.tintId)?.hex ?? null;
}

export interface ResolvedTextOverride {
  polarity: "dark" | "light";
  override: {
    primary: string;
    secondary: string;
    muted: string;
  } | null;
}

function hexToRgbTriplet(hex: string): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

export function resolveAppearanceTextColors(settings: AppearanceSettings): ResolvedTextOverride {
  switch (settings.textColorMode) {
    case "light":
      return {
        polarity: "dark",
        override: {
          primary: "#FFFFFF",
          secondary: "rgba(248, 250, 252, 0.88)",
          muted: "rgba(226, 232, 240, 0.74)",
        },
      };
    case "dark":
      return {
        polarity: "light",
        override: {
          primary: "#0F172A",
          secondary: "rgba(15, 23, 42, 0.84)",
          muted: "rgba(30, 41, 59, 0.72)",
        },
      };
    case "custom": {
      const hex = normalizeHex(settings.customTextHex, DEFAULT_APPEARANCE.customTextHex);
      const isLightText = relativeLuminance(hex) > 0.35;
      const rgb = hexToRgbTriplet(hex);
      return {
        polarity: isLightText ? "dark" : "light",
        override: {
          primary: hex,
          secondary: `rgba(${rgb}, 0.86)`,
          muted: `rgba(${rgb}, 0.70)`,
        },
      };
    }
    case "theme":
    default:
      return {
        polarity: "dark",
        override: null,
      };
  }
}

export function loadAppearanceSettings(): AppearanceSettings {
  if (typeof window === "undefined") return { ...DEFAULT_APPEARANCE };
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    return raw ? sanitizeAppearance(JSON.parse(raw)) : { ...DEFAULT_APPEARANCE };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearanceSettings(next: AppearanceSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(APPEARANCE_CHANGED_EVENT));
  } catch {
    // Ignore storage failures.
  }
}

export function applyAppearanceToDocument(settings: AppearanceSettings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const tintHex = resolveTintColor(settings);
  const active = settings.hasImage || Boolean(tintHex);
  const glassActive = active && settings.glassmorphism;
  const { polarity, override } = resolveAppearanceTextColors(settings);

  root.dataset.bgActive = active ? "true" : "false";
  root.dataset.bgHasImage = settings.hasImage ? "true" : "false";
  root.dataset.glassMode = glassActive ? "true" : "false";
  root.dataset.glassPolarity = polarity;
  root.dataset.bgTextMode = settings.textColorMode;
  root.dataset.bgTextOverride = active && override ? "true" : "false";

  root.style.setProperty("--ml-frost", String(settings.frost));
  root.style.setProperty("--ml-tint", String(settings.tint));
  root.style.setProperty("--ml-saturation", String(Math.round(settings.saturation * 1.8)));
  root.style.setProperty("--ml-surface-wash", String(settings.surfaceWash));

  if (tintHex) {
    root.style.setProperty("--ml-tint-color", tintHex);
  } else {
    root.style.removeProperty("--ml-tint-color");
  }

  if (active && override) {
    root.style.setProperty("--ml-text-primary", override.primary);
    root.style.setProperty("--ml-text-secondary", override.secondary);
    root.style.setProperty("--ml-text-muted", override.muted);
  } else {
    root.style.removeProperty("--ml-text-primary");
    root.style.removeProperty("--ml-text-secondary");
    root.style.removeProperty("--ml-text-muted");
  }
}

// IndexedDB storage for the wallpaper Blob / data URL
const IDB_NAME = "mlocker_appearance";
const IDB_STORE = "assets";
const IDB_KEY = "bg_image";

function openAppearanceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBackdropImageDataUrl(dataUrl: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openAppearanceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(dataUrl, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  window.dispatchEvent(new Event(APPEARANCE_CHANGED_EVENT));
}

export async function loadBackdropImageDataUrl(): Promise<string | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const db = await openAppearanceDb();
    const res = await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function clearBackdropImageDataUrl(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openAppearanceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors.
  }
  window.dispatchEvent(new Event(APPEARANCE_CHANGED_EVENT));
}

export function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Please pick an image file (PNG, JPG, WebP, etc.)"));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error("Image must be 15 MB or smaller."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image file."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed reading file."));
    reader.readAsDataURL(file);
  });
}
