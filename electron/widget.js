/**
 * Hardened always-on-top Quick-Log mini-window for Desktop (Ctrl+Shift+M).
 * Runs with contextIsolation: true, nodeIntegration: false, sandbox: true.
 */
const path = require("node:path");

function createCompactWidgetController({ BrowserWindow, getTargetUrl, logger = () => {} }) {
  let widgetWin = null;

  function isOpen() {
    return Boolean(widgetWin && !widgetWin.isDestroyed());
  }

  function toggle() {
    if (isOpen()) {
      widgetWin.close();
      widgetWin = null;
      return false;
    }
    const baseUrl = getTargetUrl();
    if (!baseUrl) return false;

    try {
      widgetWin = new BrowserWindow({
        width: 340,
        height: 430,
        minWidth: 290,
        minHeight: 280,
        alwaysOnTop: true,
        resizable: true,
        backgroundColor: "#171614",
        title: "MLocker Quick-Log",
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, "preload.js"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      widgetWin.loadURL(`${baseUrl.replace(/\/$/, "")}/quick-log`);
      widgetWin.on("closed", () => {
        widgetWin = null;
      });
      return true;
    } catch (err) {
      logger(`[MLocker Quick-Log] Could not open mini-window: ${err?.message || err}`);
      widgetWin = null;
      return false;
    }
  }

  function destroy() {
    if (isOpen()) {
      try {
        widgetWin.close();
      } catch {}
    }
    widgetWin = null;
  }

  return { toggle, isOpen, destroy };
}

module.exports = { createCompactWidgetController };
