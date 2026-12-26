/**
 * Local-only appearance preferences for custom background image, tint color,
 * frost blur, saturation, and translucent surface wash (RustyFiles-inspired).
 * Image bytes stay inside IndexedDB on-device (zero external file:// paths or uploads).
 */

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

export interface AppearanceSettings {
  hasImage: boolean;
  imageName: string | null;
  tintId: string;
  customTintHex: string;
  frost: number;       // 0..100
  tint: number;        // 0..100
  saturation: number;  // 0..100 (maps to 0%..180% CSS saturate)
  surfaceWash: number; // 0..100 (opacity of app cards/sidebar)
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
};

function clamp100(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function sanitizeAppearance(raw: unknown): AppearanceSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_APPEARANCE };
  const r = raw as Record<string, unknown>;
  const validTint =
    r.tintId === "custom" || BACKGROUND_TINT_SWATCHES.some((s) => s.id === r.tintId)
      ? String(r.tintId)
      : "default";
  const customHex =
    typeof r.customTintHex === "string" && /^#[0-9a-fA-F]{6}$/.test(r.customTintHex.trim())
      ? r.customTintHex.trim().toUpperCase()
      : DEFAULT_APPEARANCE.customTintHex;
  return {
    hasImage: Boolean(r.hasImage),
    imageName: typeof r.imageName === "string" ? r.imageName.slice(0, 120) : null,
    tintId: validTint,
    customTintHex: customHex,
    frost: clamp100(r.frost, DEFAULT_APPEARANCE.frost),
    tint: clamp100(r.tint, DEFAULT_APPEARANCE.tint),
    saturation: clamp100(r.saturation, DEFAULT_APPEARANCE.saturation),
    surfaceWash: clamp100(r.surfaceWash, DEFAULT_APPEARANCE.surfaceWash),
  };
}

export function resolveTintColor(settings: AppearanceSettings): string | null {
  if (settings.tintId === "custom") return settings.customTintHex;
  return BACKGROUND_TINT_SWATCHES.find((s) => s.id === settings.tintId)?.hex ?? null;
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
  root.dataset.bgActive = active ? "true" : "false";
  root.dataset.bgHasImage = settings.hasImage ? "true" : "false";
  root.style.setProperty("--ml-frost", String(settings.frost));
  root.style.setProperty("--ml-tint", String(settings.tint));
  root.style.setProperty("--ml-saturation", String(Math.round(settings.saturation * 1.8)));
  root.style.setProperty("--ml-surface-wash", String(settings.surfaceWash));
  if (tintHex) {
    root.style.setProperty("--ml-tint-color", tintHex);
  } else {
    root.style.removeProperty("--ml-tint-color");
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
