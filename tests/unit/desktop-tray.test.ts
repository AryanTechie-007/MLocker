import { describe, it, expect, vi, beforeEach } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createDesktopPrefsStore, validateDesktopPrefsPatch } = require("../../electron/desktop-prefs.js");
const { createTrayController } = require("../../electron/tray.js");

describe("electron desktop preferences & tray controller", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "mlocker-tray-"));
  });

  it("persists validated desktop preferences and rejects invalid patches", () => {
    const store = createDesktopPrefsStore(tmpDir);
    const defaults = {
      closeToTray: true,
      openAtLogin: false,
      trayHintShown: false,
      quickLogHotkeyEnabled: true,
      autoBackupEnabled: false,
      autoBackupInterval: "daily",
      autoBackupDir: null,
      autoBackupKeepCount: 7,
      lastAutoBackupAt: null,
    };
    expect(store.load()).toEqual(defaults);

    const updated = store.update({ closeToTray: false, openAtLogin: true });
    expect(updated).toEqual({ ...defaults, closeToTray: false, openAtLogin: true });

    const reloaded = createDesktopPrefsStore(tmpDir).load();
    expect(reloaded).toEqual({ ...defaults, closeToTray: false, openAtLogin: true });

    expect(validateDesktopPrefsPatch({ closeToTray: "yes" })).toBeNull();
    expect(validateDesktopPrefsPatch(null)).toBeNull();
    expect(() => store.update({ closeToTray: 123 })).toThrow();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("hides window to tray on close, shows one-time hint, and restores on click", () => {
    const store = createDesktopPrefsStore(tmpDir);
    const fakeIcon = path.join(__dirname, "../../electron/assets/icon.png");
    expect(existsSync(fakeIcon)).toBe(true);

    const win = {
      visible: true,
      minimized: false,
      isDestroyed: () => false,
      isVisible: () => win.visible,
      isMinimized: () => win.minimized,
      hide: vi.fn(() => {
        win.visible = false;
      }),
      show: vi.fn(() => {
        win.visible = true;
      }),
      restore: vi.fn(() => {
        win.minimized = false;
      }),
      focus: vi.fn(),
    };

    const trayListeners: Record<string, () => void> = {};
    const trayInstance = {
      setToolTip: vi.fn(),
      setContextMenu: vi.fn(),
      displayBalloon: vi.fn(),
      destroy: vi.fn(),
      on: vi.fn((ev: string, fn: () => void) => {
        trayListeners[ev] = fn;
      }),
    };
    const Tray = vi.fn(() => trayInstance);
    const Menu = { buildFromTemplate: vi.fn((tpl: unknown) => tpl) };
    const nativeImage = { createFromPath: vi.fn(() => ({ isEmpty: () => false, resize: () => ({}) })) };
    const app = { isPackaged: true, quit: vi.fn() };

    const controller = createTrayController({
      app,
      Tray,
      Menu,
      nativeImage,
      iconPath: fakeIcon,
      getWindow: () => win,
      ensureWindow: vi.fn(),
      getPrefs: () => store.load(),
      updatePrefs: (p: unknown) => store.update(p),
    });

    expect(controller.init()).toBe(true);
    expect(controller.isActive()).toBe(true);

    // First close minimizes to tray and shows one-time balloon
    const closeEvent1 = { preventDefault: vi.fn() };
    expect(controller.handleWindowClose(closeEvent1, win)).toBe(true);
    expect(closeEvent1.preventDefault).toHaveBeenCalledTimes(1);
    expect(win.hide).toHaveBeenCalledTimes(1);
    expect(trayInstance.displayBalloon).toHaveBeenCalledTimes(1);

    // Clicking tray brings window back
    trayListeners.click();
    expect(win.show).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalledTimes(1);

    // Second close does not repeat balloon
    const closeEvent2 = { preventDefault: vi.fn() };
    controller.handleWindowClose(closeEvent2, win);
    expect(trayInstance.displayBalloon).toHaveBeenCalledTimes(1);

    // Quitting bypasses close interception and destroys tray
    controller.requestQuit();
    expect(app.quit).toHaveBeenCalledTimes(1);
    expect(controller.isActive()).toBe(false);
    const closeEvent3 = { preventDefault: vi.fn() };
    expect(controller.handleWindowClose(closeEvent3, win)).toBe(false);
    expect(closeEvent3.preventDefault).not.toHaveBeenCalled();

    controller.destroy();
    expect(trayInstance.destroy).toHaveBeenCalledTimes(1);
    rmSync(tmpDir, { recursive: true, force: true });
  });
});
