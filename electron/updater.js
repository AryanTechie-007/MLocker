/**
 * Desktop auto-updates via GitHub Releases (electron-updater).
 *
 * - Checks shortly after launch and every few hours, only in the packaged app.
 * - Downloads in the background; when ready, the user picks "Restart now" or
 *   "Later". "Later" installs silently the next time the app quits.
 * - The install always runs AFTER Media Locker's own graceful shutdown (server
 *   drained, SQLite closed): main.js calls installPendingUpdate() at the end of
 *   its before-quit sequence instead of exiting directly.
 *
 * Status is pushed to the window on the "updates:status" channel so Settings can
 * show it; nothing else is exposed to the renderer.
 */

const FIRST_CHECK_DELAY_MS = 10 * 1000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

/**
 * @param {object} deps
 * @param {() => any} deps.loadUpdater   returns electron-updater's autoUpdater
 * @param {{ isPackaged: boolean, getVersion(): string, quit(): void, exit(code: number): void }} deps.app
 * @param {{ showMessageBox(win: any, opts: any): Promise<{ response: number }> }} deps.dialog
 * @param {() => any} deps.getWindow
 * @param {(msg: string, ...rest: any[]) => void} [deps.log]
 * @param {boolean} [deps.disabled]
 */
function createUpdateController(deps) {
  const log = deps.log || (() => {});
  let updater = null;
  let timer = null;
  /** @type {{ state: string, version?: string, percent?: number, error?: string }} */
  let status = { state: "idle" };
  let manualCheck = false;
  let installRequest = null; // { silent, runAfter }
  let prompted = false;

  const enabled = Boolean(deps.app.isPackaged) && !deps.disabled;

  function publish(next) {
    status = { ...next };
    const win = deps.getWindow();
    if (win && !win.isDestroyed?.() && win.webContents) {
      win.webContents.send("updates:status", getStatus());
    }
  }

  function getStatus() {
    return { ...status, currentVersion: deps.app.getVersion(), enabled };
  }

  function ensureUpdater() {
    if (updater) return updater;
    updater = deps.loadUpdater();
    updater.autoDownload = true;
    // main.js owns the quit sequence; the install is started from there.
    updater.autoInstallOnAppQuit = false;
    updater.logger = { info: log, warn: log, error: log, debug: () => {} };

    updater.on("checking-for-update", () => publish({ state: "checking" }));
    updater.on("update-available", (info) =>
      publish({ state: "downloading", version: info?.version, percent: 0 })
    );
    updater.on("download-progress", (p) =>
      publish({ ...status, state: "downloading", percent: Math.round(p?.percent ?? 0) })
    );
    updater.on("update-not-available", () => {
      publish({ state: "up-to-date" });
      if (manualCheck) {
        manualCheck = false;
        void deps.dialog.showMessageBox(deps.getWindow(), {
          type: "info",
          title: "No updates",
          message: `You're on the latest version (${deps.app.getVersion()}).`,
        });
      }
    });
    updater.on("error", (err) => {
      const message = err?.message ? String(err.message).split("\n")[0] : "Update check failed";
      log(`[Media Locker] Update error: ${message}`);
      publish({ state: "error", error: message });
      if (manualCheck) {
        manualCheck = false;
        void deps.dialog.showMessageBox(deps.getWindow(), {
          type: "warning",
          title: "Update check failed",
          message: "Couldn't check for updates. Check your internet connection and try again.",
          detail: message,
        });
      }
    });
    updater.on("update-downloaded", (info) => {
      manualCheck = false;
      publish({ state: "ready", version: info?.version });
      void promptRestart(info?.version);
    });
    return updater;
  }

  async function promptRestart(version) {
    if (prompted) return;
    prompted = true;
    const { response } = await deps.dialog.showMessageBox(deps.getWindow(), {
      type: "info",
      buttons: ["Restart now", "Later"],
      defaultId: 0,
      cancelId: 1,
      title: "Update ready",
      message: `Media Locker ${version || ""} is ready to install.`.replace("  ", " "),
      detail: "Restart now to update, or it will install the next time you close Media Locker.",
    });
    if (response === 0) restartAndInstall();
  }

  function check({ manual = false } = {}) {
    if (!enabled) return getStatus();
    if (status.state === "ready") {
      if (manual) restartAndInstall();
      return getStatus();
    }
    if (status.state === "checking" || status.state === "downloading") {
      return getStatus();
    }
    manualCheck = manual;
    try {
      const promise = ensureUpdater().checkForUpdates();
      if (promise && typeof promise.catch === "function") {
        promise.catch(() => {}); // surfaced through the "error" event
      }
    } catch (err) {
      publish({ state: "error", error: String(err?.message || err) });
    }
    return getStatus();
  }

  function start() {
    if (!enabled || timer) return;
    const first = setTimeout(() => check(), FIRST_CHECK_DELAY_MS);
    timer = setInterval(() => check(), CHECK_INTERVAL_MS);
    first.unref?.();
    timer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  /** "Restart now": quit through the normal shutdown, then install and relaunch. */
  function restartAndInstall() {
    if (status.state !== "ready") return false;
    installRequest = { silent: true, runAfter: true };
    deps.app.quit();
    return true;
  }

  /**
   * Called by main.js once its shutdown has finished. Returns true when it has
   * handed over to the installer (the installer's own quit then ends the app).
   */
  function installPendingUpdate() {
    if (!updater || status.state !== "ready") return false;
    const { silent, runAfter } = installRequest || { silent: true, runAfter: false };
    try {
      updater.quitAndInstall(silent, runAfter);
      // If the installer can't start, don't leave a half-closed app behind.
      const fallback = setTimeout(() => deps.app.exit(0), 10000);
      fallback.unref?.();
      return true;
    } catch (err) {
      log(`[Media Locker] Could not start update install: ${err?.message || err}`);
      return false;
    }
  }

  return { start, stop, check, getStatus, restartAndInstall, installPendingUpdate };
}

module.exports = { createUpdateController, FIRST_CHECK_DELAY_MS, CHECK_INTERVAL_MS };
