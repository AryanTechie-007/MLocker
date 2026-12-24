/**
 * Electron System Tray & Background Lifecycle Controller for Media Locker.
 *
 * Keeps the local loopback server (for the browser extension) and opt-in
 * mobile LAN/folder sync running quietly in the Windows/desktop tray when
 * the window is closed, unless the user turns off "Keep running in tray"
 * or explicitly quits via the tray menu / File -> Quit / auto-updater.
 */
const fs = require("node:fs");

function createTrayController(deps) {
  const {
    app,
    Tray,
    Menu,
    nativeImage,
    iconPath,
    getWindow,
    ensureWindow,
    getPrefs,
    updatePrefs,
    onPrefsChanged = () => {},
    onToggleWidget = null,
    disabled = false,
    logger = () => {},
  } = deps;

  let tray = null;
  let quitting = false;

  function showAndFocusWindow() {
    const win = getWindow();
    if (win && !win.isDestroyed?.()) {
      if (win.isMinimized?.()) win.restore();
      if (!win.isVisible?.()) win.show();
      win.focus();
      return;
    }
    ensureWindow();
  }

  function buildContextMenu() {
    if (!Menu || typeof Menu.buildFromTemplate !== "function") return null;
    const prefs = getPrefs();
    return Menu.buildFromTemplate([
      {
        label: "Open Media Locker",
        click: () => showAndFocusWindow(),
      },
      ...(onToggleWidget
        ? [
            {
              label: "Toggle Compact Mini-Window",
              click: () => onToggleWidget(),
            },
          ]
        : []),
      { type: "separator" },
      {
        label: "Keep running in tray when closed",
        type: "checkbox",
        checked: Boolean(prefs.closeToTray),
        click: (item) => {
          const next = updatePrefs({ closeToTray: Boolean(item.checked) });
          rebuildMenu();
          onPrefsChanged(next);
          if (!next.closeToTray) {
            const win = getWindow();
            if (!win || win.isDestroyed?.() || !win.isVisible?.()) {
              showAndFocusWindow();
            }
          }
        },
      },
      {
        label: "Start Media Locker on login",
        type: "checkbox",
        enabled: Boolean(app.isPackaged),
        checked: Boolean(prefs.openAtLogin),
        click: (item) => {
          const next = updatePrefs({ openAtLogin: Boolean(item.checked) });
          rebuildMenu();
          onPrefsChanged(next);
        },
      },
      { type: "separator" },
      {
        label: "Quit Media Locker",
        click: () => requestQuit(),
      },
    ]);
  }

  function rebuildMenu() {
    if (!tray) return;
    const menu = buildContextMenu();
    if (menu) tray.setContextMenu(menu);
  }

  function init() {
    if (disabled || tray || !Tray || !nativeImage) return false;
    try {
      if (!iconPath || !fs.existsSync(iconPath)) {
        logger(`[Media Locker] Tray icon not found at ${iconPath}; tray disabled.`);
        return false;
      }
      let image = nativeImage.createFromPath(iconPath);
      if (!image || image.isEmpty?.()) {
        logger("[Media Locker] Tray icon failed to load; tray disabled.");
        return false;
      }
      if (process.platform === "darwin" && typeof image.resize === "function") {
        image = image.resize({ width: 18, height: 18 });
      }
      tray = new Tray(image);
      tray.setToolTip("Media Locker — Extension & Sync Active");
      tray.on("click", () => showAndFocusWindow());
      tray.on("double-click", () => showAndFocusWindow());
      rebuildMenu();
      return true;
    } catch (err) {
      logger(`[Media Locker] Could not initialize system tray: ${err?.message || err}`);
      tray = null;
      return false;
    }
  }

  function isActive() {
    return Boolean(tray) && !quitting && Boolean(getPrefs().closeToTray);
  }

  function handleWindowClose(event, win) {
    if (!isActive() || !win || win.isDestroyed?.()) {
      return false;
    }
    if (event && typeof event.preventDefault === "function") {
      event.preventDefault();
    }
    win.hide();
    const prefs = getPrefs();
    if (!prefs.trayHintShown) {
      updatePrefs({ trayHintShown: true });
      if (typeof tray.displayBalloon === "function") {
        try {
          tray.displayBalloon({
            title: "Media Locker is still running",
            content:
              "Browser extension tracking and local sync stay active in the system tray. Right-click the icon to quit.",
          });
        } catch {
          // Ignore balloon errors on unsupported desktops.
        }
      }
    }
    return true;
  }

  function markQuitting() {
    quitting = true;
  }

  function requestQuit() {
    quitting = true;
    app.quit();
  }

  function destroy() {
    if (!tray) return;
    try {
      tray.destroy();
    } catch {
      // Ignore already-destroyed tray errors.
    }
    tray = null;
  }

  return {
    init,
    rebuildMenu,
    isActive,
    isQuitting: () => quitting,
    markQuitting,
    requestQuit,
    showAndFocusWindow,
    handleWindowClose,
    destroy,
  };
}

module.exports = { createTrayController };
