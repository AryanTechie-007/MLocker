/**
 * Optional hardened compact floating desktop tracking widget (always-on-top).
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
        width: 300,
        height: 170,
        minWidth: 260,
        minHeight: 140,
        alwaysOnTop: true,
        resizable: true,
        backgroundColor: "#17191B",
        title: "MLocker Mini",
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, "preload.js"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      widgetWin.loadURL(`${baseUrl.replace(/\/$/, "")}/backlog`);
      widgetWin.on("closed", () => {
        widgetWin = null;
      });
      return true;
    } catch (err) {
      logger(`[MLocker Widget] Could not open widget: ${err?.message || err}`);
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
