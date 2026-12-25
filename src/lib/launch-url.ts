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
