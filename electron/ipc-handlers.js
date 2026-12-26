/**
 * Electron Security & Navigation Handlers for Media Locker
 * Hardened against protocol injection, unauthorized window creation, and malformed inputs.
 */

/**
 * Handles the "open-external" IPC request safely.
 * Only allows valid http:// and https:// protocol URLs to be opened in the system browser.
 * Rejects file://, javascript:, data:, and malformed inputs.
 */
async function handleOpenExternal(shell, url) {
  if (typeof url !== "string") return false;
  try {
    const trimmed = url.trim();
    if (!trimmed) return false;
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      await shell.openExternal(parsed.href);
      return true;
    }
  } catch {
    // Malformed URL or URL parsing failure
  }
  return false;
}

/**
 * Handles the "get-app-version" IPC request safely.
 */
function handleGetAppVersion(app) {
  if (!app || typeof app.getVersion !== "function") {
    return "0.0.0";
  }
  return app.getVersion();
}

/**
 * Hardened window.open handler (webContents.setWindowOpenHandler).
 * Never permits untrusted or arbitrary child BrowserWindow instances ({ action: "deny" }).
 * If the target URL is valid HTTP/HTTPS, safely delegates to the system browser via shell.openExternal.
 * Rejects file://, javascript:, data:, and unrecognized schemes without opening windows.
 */
function handleWindowOpen(details, shell) {
  const url = details?.url;
  if (typeof url === "string") {
    handleOpenExternal(shell, url);
  }
  return { action: "deny" };
}

/**
 * Hardened in-window navigation handler (webContents.on("will-navigate")).
 * Strictly permits navigation only within the application's origin (e.g. Next.js internal pages).
 * For external navigation:
 * - Always calls event.preventDefault() to prevent in-app navigation to untrusted content.
 * - If the protocol is HTTP or HTTPS, delegates to the default system browser via handleOpenExternal.
 * - Strictly denies file://, javascript:, data:, custom protocols, and malformed URLs.
 */
function handleWillNavigate(event, navigationUrl, appOrigin, shell) {
  if (typeof navigationUrl !== "string") {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    return { allowed: false, reason: "invalid_type" };
  }

  try {
    const parsed = new URL(navigationUrl.trim());

    // 1. Enforce strict HTTP/HTTPS protocol allowlist first (Milestone 1.2.1)
    // Blocks blob:, filesystem:, file:, javascript:, data:, and custom protocols regardless of origin
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      if (event && typeof event.preventDefault === "function") event.preventDefault();
      return { allowed: false, reason: "blocked_protocol" };
    }

    const expectedOrigin = new URL(appOrigin).origin;

    // 2. Legitimate internal application navigation within application origin
    if (parsed.origin === expectedOrigin) {
      return { allowed: true, reason: "internal" };
    }

    // 3. External HTTP/HTTPS navigation: prevent in-window load and open in system browser
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    handleOpenExternal(shell, parsed.href);
    return { allowed: false, reason: "external_opened" };
  } catch {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    return { allowed: false, reason: "malformed_url" };
  }
}

/**
 * Opens an external HTTP/HTTPS link inside a hardened, isolated in-app reader window.
 * Uses a separate cookie partition and zero preload script so remote sites never
 * receive Electron IPC access or MLocker session cookies.
 */
function handleOpenInAppBrowser(BrowserWindow, Menu, shell, url, title) {
  if (!BrowserWindow || typeof url !== "string") return false;
  let parsed;
  try {
    const trimmed = url.trim();
    if (!trimmed || trimmed.length > 2000) return false;
    parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  } catch {
    return false;
  }

  const safeTitle =
    typeof title === "string" && title.trim()
      ? `${title.trim().slice(0, 80)} — MLocker Browser`
      : "MLocker Browser";

  const readerWin = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    title: safeTitle,
    backgroundColor: "#171614",
    autoHideMenuBar: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      partition: "persist:mlocker-reader",
    },
  });

  if (Menu && typeof Menu.buildFromTemplate === "function") {
    const readerMenu = Menu.buildFromTemplate([
      {
        label: "Navigate",
        submenu: [
          {
            label: "Back",
            accelerator: "Alt+Left",
            click: () => {
              if (!readerWin.isDestroyed() && readerWin.webContents.canGoBack()) {
                readerWin.webContents.goBack();
              }
            },
          },
          {
            label: "Forward",
            accelerator: "Alt+Right",
            click: () => {
              if (!readerWin.isDestroyed() && readerWin.webContents.canGoForward()) {
                readerWin.webContents.goForward();
              }
            },
          },
          {
            label: "Reload",
            accelerator: "CmdOrControl+R",
            click: () => {
              if (!readerWin.isDestroyed()) readerWin.webContents.reload();
            },
          },
          { type: "separator" },
          {
            label: "Open Current Page in External Browser",
            click: () => {
              if (!readerWin.isDestroyed()) {
                handleOpenExternal(shell, readerWin.webContents.getURL());
              }
            },
          },
          { type: "separator" },
          { role: "close" },
        ],
      },
      {
        label: "View",
        submenu: [
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
    ]);
    readerWin.setMenu(readerMenu);
  }

  // Block dangerous protocols and spammy popups inside the reader window.
  readerWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  readerWin.webContents.on("will-navigate", (event, navUrl) => {
    try {
      const next = new URL(String(navUrl || "").trim());
      if (next.protocol !== "http:" && next.protocol !== "https:") {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
      }
    } catch {
      if (event && typeof event.preventDefault === "function") event.preventDefault();
    }
  });

  readerWin.loadURL(parsed.href);
  return true;
}

/**
 * Registers all IPC handlers with ipcMain.
 */
function registerIpcHandlers(ipcMain, shell, app, options = {}) {
  ipcMain.handle("open-external", async (_, url) => handleOpenExternal(shell, url));
  ipcMain.handle("open-in-app-browser", async (_, url, title) =>
    handleOpenInAppBrowser(options.BrowserWindow, options.Menu, shell, url, title)
  );
  ipcMain.handle("get-app-version", () => handleGetAppVersion(app));
}

/**
 * Attaches hardened navigation and window open handlers to a BrowserWindow instance.
 */
function setupNavigationGuards(browserWindow, appOrigin, shell) {
  if (!browserWindow || !browserWindow.webContents) return;

  browserWindow.webContents.setWindowOpenHandler((details) => {
    return handleWindowOpen(details, shell);
  });

  browserWindow.webContents.on("will-navigate", (event, url) => {
    handleWillNavigate(event, url, appOrigin, shell);
  });
}

module.exports = {
  handleOpenExternal,
  handleOpenInAppBrowser,
  handleGetAppVersion,
  handleWindowOpen,
  handleWillNavigate,
  registerIpcHandlers,
  setupNavigationGuards,
};
