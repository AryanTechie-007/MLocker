import { isValidSourceUrl } from "@/lib/domain/source-domain";

export interface DesktopUpdateStatus {
  state: "idle" | "checking" | "downloading" | "up-to-date" | "ready" | "error";
  version?: string;
  percent?: number;
  error?: string;
  currentVersion: string;
  enabled: boolean;
}

export interface DesktopLanSyncInfo {
  enabled: boolean;
  active: boolean;
  port: number;
  addrs: string[];
  pin: string;
}

export interface DesktopPreferences {
  closeToTray: boolean;
  openAtLogin: boolean;
  quickLogHotkeyEnabled?: boolean;
  autoBackupEnabled?: boolean;
  autoBackupInterval?: "daily" | "weekly";
  autoBackupDir?: string | null;
  autoBackupKeepCount?: number;
  lastAutoBackupAt?: string | null;
  isPackaged: boolean;
}

declare global {
  interface Window {
    electronAPI?: {
      isElectron?: boolean;
      platform?: string;
      openExternal: (url: string) => Promise<boolean>;
      openInAppBrowser?: (url: string, title?: string) => Promise<boolean>;
      getAppVersion: () => Promise<string>;
      updates?: {
        getStatus: () => Promise<DesktopUpdateStatus>;
        check: () => Promise<DesktopUpdateStatus>;
        install: () => Promise<boolean>;
        onStatus: (callback: (status: DesktopUpdateStatus) => void) => () => void;
      };
      sync?: {
        pickFolder: () => Promise<string | null>;
        getLanInfo: () => Promise<DesktopLanSyncInfo | null>;
        reload: (opts?: { forceLanStart?: boolean }) => Promise<DesktopLanSyncInfo | null>;
        onUpdated: (callback: (payload: { source: string }) => void) => () => void;
      };
      desktop?: {
        getPreferences: () => Promise<DesktopPreferences>;
        setPreferences: (
          patch: Partial<Omit<DesktopPreferences, "isPackaged" | "lastAutoBackupAt">>
        ) => Promise<DesktopPreferences>;
        toggleWidget?: () => Promise<boolean>;
        pickBackupDir?: () => Promise<string | null>;
        runAutoBackupNow?: () => Promise<{ skipped: boolean; path?: string; createdAt?: string; reason?: string }>;
        onPreferencesChanged: (callback: (prefs: DesktopPreferences) => void) => () => void;
      };
    };
  }
}

/**
 * Safely launches an external URL.
 * In Electron: delegates via `window.electronAPI.openExternal(url)` to open in the OS default browser.
 * In Web browser: opens in a new tab with `noopener,noreferrer` after verifying protocol allowlist.
 */
export async function launchExternalUrl(url: string): Promise<boolean> {
  if (!isValidSourceUrl(url)) {
    console.error("launchExternalUrl rejected unsafe or invalid URL:", url);
    return false;
  }

  if (
    typeof window !== "undefined" &&
    window.electronAPI &&
    typeof window.electronAPI.openExternal === "function"
  ) {
    try {
      return await window.electronAPI.openExternal(url);
    } catch (err) {
      console.error("Electron openExternal failed:", err);
      return false;
    }
  }

  if (typeof window !== "undefined") {
    const newWindow = window.open(url, "_blank", "noopener,noreferrer");
    if (newWindow) {
      newWindow.opener = null;
      return true;
    }
  }

  return false;
}

export type LinkOpenMode = "external" | "in_app";
export const LINK_OPEN_MODE_KEY = "mlocker-link-open-mode";

export function isElectronApp(): boolean {
  return Boolean(
    typeof window !== "undefined" &&
      window.electronAPI &&
      typeof window.electronAPI.openInAppBrowser === "function"
  );
}

export function getPreferredLinkOpenMode(): LinkOpenMode {
  if (typeof window === "undefined") return "external";
  try {
    const val = window.localStorage.getItem(LINK_OPEN_MODE_KEY);
    return val === "in_app" ? "in_app" : "external";
  } catch {
    return "external";
  }
}

export function setPreferredLinkOpenMode(mode: LinkOpenMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LINK_OPEN_MODE_KEY, mode);
  } catch {
    // Ignore storage failures.
  }
}

/**
 * Opens an external URL inside MLocker's hardened in-app browser window when
 * running in Electron; falls back cleanly to `launchExternalUrl` on Web.
 */
export async function launchInAppBrowser(url: string, title?: string): Promise<boolean> {
  if (!isValidSourceUrl(url)) {
    console.error("launchInAppBrowser rejected unsafe or invalid URL:", url);
    return false;
  }

  if (
    typeof window !== "undefined" &&
    window.electronAPI &&
    typeof window.electronAPI.openInAppBrowser === "function"
  ) {
    try {
      return await window.electronAPI.openInAppBrowser(url, title);
    } catch (err) {
      console.error("Electron openInAppBrowser failed:", err);
      return false;
    }
  }

  return launchExternalUrl(url);
}

/**
 * Launches using the user's preferred link mode (external browser or in-app browser on Desktop).
 */
export async function launchPreferredUrl(url: string, title?: string): Promise<boolean> {
  if (isElectronApp() && getPreferredLinkOpenMode() === "in_app") {
    return launchInAppBrowser(url, title);
  }
  return launchExternalUrl(url);
}
