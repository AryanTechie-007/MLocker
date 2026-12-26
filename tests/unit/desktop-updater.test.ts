import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createUpdateController } = require("../../electron/updater.js") as {
  createUpdateController: (deps: unknown) => {
    start(): void;
    stop(): void;
    check(opts?: { manual?: boolean }): { state: string; enabled: boolean; currentVersion: string };
    getStatus(): { state: string; version?: string; percent?: number; error?: string; enabled: boolean };
    restartAndInstall(): boolean;
    installPendingUpdate(): boolean;
  };
};

class FakeUpdater extends EventEmitter {
  autoDownload = false;
  autoInstallOnAppQuit = true;
  logger: unknown = null;
  checkForUpdates = vi.fn(async () => {
    this.emit("checking-for-update");
  });
  quitAndInstall = vi.fn();
}

function setup(opts: { isPackaged?: boolean; disabled?: boolean; dialogResponse?: number } = {}) {
  const fake = new FakeUpdater();
  const sent: unknown[] = [];
  const win = { isDestroyed: () => false, webContents: { send: (_c: string, s: unknown) => sent.push(s) } };
  const app = {
    isPackaged: opts.isPackaged ?? true,
    getVersion: () => "1.0.3",
    quit: vi.fn(),
    exit: vi.fn(),
  };
  const dialog = { showMessageBox: vi.fn(async () => ({ response: opts.dialogResponse ?? 1 })) };
  const controller = createUpdateController({
    app,
    dialog,
    getWindow: () => win,
    loadUpdater: () => fake,
    disabled: opts.disabled,
  });
  return { fake, sent, app, dialog, controller };
}

describe("desktop auto-updater", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does nothing outside the packaged app or when disabled", () => {
    for (const opts of [{ isPackaged: false }, { disabled: true }]) {
      const { fake, controller } = setup(opts);
      controller.start();
      vi.advanceTimersByTime(60_000);
      expect(controller.check({ manual: true }).enabled).toBe(false);
      expect(fake.checkForUpdates).not.toHaveBeenCalled();
    }
  });

  it("checks after launch, downloads automatically and leaves installing to main.js", async () => {
    const { fake, controller } = setup();
    controller.start();
    vi.advanceTimersByTime(10_000);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(fake.autoDownload).toBe(true);
    expect(fake.autoInstallOnAppQuit).toBe(false);
    controller.stop();
  });

  it("reports download progress and the ready version to the window", () => {
    const { fake, sent, controller } = setup();
    controller.check();
    fake.emit("update-available", { version: "1.0.4" });
    fake.emit("download-progress", { percent: 42.4 });
    expect(controller.getStatus()).toMatchObject({ state: "downloading", version: "1.0.4", percent: 42 });
    fake.emit("update-downloaded", { version: "1.0.4" });
    expect(controller.getStatus()).toMatchObject({ state: "ready", version: "1.0.4" });
    expect(sent.at(-1)).toMatchObject({ state: "ready", currentVersion: "1.0.3" });
  });

  it("'Later' installs silently, without relaunching, when the app quits", async () => {
    const { fake, app, controller } = setup({ dialogResponse: 1 });
    controller.check();
    fake.emit("update-downloaded", { version: "1.0.4" });
    await vi.runAllTimersAsync().catch(() => {});
    expect(app.quit).not.toHaveBeenCalled();

    expect(controller.installPendingUpdate()).toBe(true);
    expect(fake.quitAndInstall).toHaveBeenCalledWith(true, false);
  });

  it("'Restart now' quits through the normal shutdown, then installs and relaunches", async () => {
    const { fake, app, controller, dialog } = setup({ dialogResponse: 0 });
    controller.check();
    fake.emit("update-downloaded", { version: "1.0.4" });
    await Promise.resolve();
    await Promise.resolve();
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(app.quit).toHaveBeenCalledTimes(1);
    expect(fake.quitAndInstall).not.toHaveBeenCalled(); // waits for main.js shutdown

    expect(controller.installPendingUpdate()).toBe(true);
    expect(fake.quitAndInstall).toHaveBeenCalledWith(true, true);
  });

  it("never installs when nothing was downloaded", () => {
    const { fake, controller } = setup();
    expect(controller.installPendingUpdate()).toBe(false);
    controller.check();
    fake.emit("update-available", { version: "1.0.4" });
    expect(controller.installPendingUpdate()).toBe(false);
    expect(controller.restartAndInstall()).toBe(false);
    expect(fake.quitAndInstall).not.toHaveBeenCalled();
  });

  it("does not start a second check while one is running", () => {
    const { fake, controller } = setup();
    controller.check();
    fake.emit("update-available", { version: "1.0.4" });
    controller.check();
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("only tells the user about 'no update' or errors when they asked", () => {
    const { fake, dialog, controller } = setup();
    controller.check();
    fake.emit("update-not-available");
    fake.emit("error", new Error("net::ERR_INTERNET_DISCONNECTED\nstack"));
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(controller.getStatus()).toMatchObject({ state: "error", error: "net::ERR_INTERNET_DISCONNECTED" });

    controller.check({ manual: true });
    fake.emit("update-not-available");
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
  });
});

describe("auto-update release configuration", () => {
  const root = path.resolve(__dirname, "../..");
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

  it("publishes to this repository's GitHub releases, never automatically", () => {
    expect(pkg.build.publish).toEqual([
      expect.objectContaining({ provider: "github", owner: "AryanTechie-007", repo: "MLocker" }),
    ]);
    expect(pkg.scripts["electron:dist"]).toContain("--publish never");
  });

  it("names the installer without spaces so latest.yml matches the uploaded asset", () => {
    expect(pkg.build.nsis.artifactName).toBe("Media-Locker-Setup-${version}.${ext}");
  });

  it("bundles the updater before packaging", () => {
    expect(pkg.scripts["electron:prepare"]).toContain("bundle-updater.mjs");
    expect(readFileSync(path.join(root, "scripts/after-pack.cjs"), "utf8")).toContain("electron-updater.js");
  });

  it("exposes only fixed update, sync, and desktop channels to the page", () => {
    const preload = readFileSync(path.join(root, "electron/preload.js"), "utf8");
    const channels = [...preload.matchAll(/ipcRenderer\.(?:invoke|on|removeListener)\("([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(channels)).toEqual(
      new Set([
        "open-external",
        "open-in-app-browser",
        "get-app-version",
        "updates:get-status",
        "updates:check",
        "updates:install",
        "updates:status",
        "sync:pick-folder",
        "sync:get-lan-info",
        "sync:reload",
        "sync:updated",
        "desktop:get-preferences",
        "desktop:set-preferences",
        "desktop:toggle-widget",
        "desktop:pick-backup-dir",
        "desktop:run-auto-backup",
        "desktop:preferences-changed",
      ])
    );
    expect(preload).not.toMatch(/ipcRenderer\.send\(/);
  });
});
