const { app, BrowserWindow, shell, ipcMain, Menu, dialog, Tray, nativeImage, globalShortcut } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");
const { registerIpcHandlers, setupNavigationGuards } = require("./ipc-handlers");
const { initializeDatabase, shutdownDatabase } = require("./database");
const { performShutdownSequence } = require("./shutdown");
const { createUpdateController } = require("./updater");
const { createDesktopSyncController } = require("./sync-server");
const { createDesktopPrefsStore, validateDesktopPrefsPatch } = require("./desktop-prefs");
const { createTrayController } = require("./tray");
const { createCompactWidgetController } = require("./widget");
const { createAutoBackupController } = require("./auto-backup");

const QUICK_LOG_HOTKEY = "CommandOrControl+Shift+M";

// Auto-updates from GitHub Releases. Only active in the packaged app; the
// library is bundled to a single file by scripts/bundle-updater.mjs.
const updates = createUpdateController({
  app,
  dialog,
  getWindow: () => mainWindow,
  loadUpdater: () => require("./vendor/electron-updater.js").autoUpdater,
  log: (...args) => console.log(...args),
  disabled:
    process.env.MLOCKER_DISABLE_UPDATES === "1" ||
    process.env.MLOCKER_TEST_MODE === "1" ||
    process.argv.includes("--test-mode"),
});

// Enforce single instance
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  process.exit(0);
}

const isDev = process.env.NODE_ENV === "development" || !app.isPackaged;
const isTestMode = process.env.MLOCKER_TEST_MODE === "1" || process.argv.includes("--test-mode");
let mainWindow = null;
let nextServer = null;
let currentAppUrl = null;
let databaseConfig = null;
let syncController = null;
let desktopPrefsStore = null;
let trayController = null;
let autoBackupController = null;
const compactWidget = createCompactWidgetController({
  BrowserWindow,
  getTargetUrl: () => currentAppUrl,
  logger: (...args) => console.log(...args),
});
const lanBridgeSecret = crypto.randomBytes(32).toString("hex");
process.env.MLOCKER_LAN_BRIDGE_SECRET = lanBridgeSecret;

function getPrefsStore() {
  if (!desktopPrefsStore) {
    desktopPrefsStore = createDesktopPrefsStore(app.getPath("userData"));
  }
  return desktopPrefsStore;
}

function serializeDesktopPrefs(prefs) {
  return {
    closeToTray: Boolean(prefs.closeToTray),
    openAtLogin: Boolean(prefs.openAtLogin),
    quickLogHotkeyEnabled: prefs.quickLogHotkeyEnabled !== false,
    autoBackupEnabled: Boolean(prefs.autoBackupEnabled),
    autoBackupInterval: prefs.autoBackupInterval || "daily",
    autoBackupDir: prefs.autoBackupDir || null,
    autoBackupKeepCount: Number(prefs.autoBackupKeepCount) || 7,
    lastAutoBackupAt: prefs.lastAutoBackupAt || null,
    isPackaged: Boolean(app.isPackaged),
  };
}

function syncQuickLogHotkey(enabled) {
  if (isTestMode) return;
  try {
    globalShortcut.unregister(QUICK_LOG_HOTKEY);
    if (enabled) {
      const ok = globalShortcut.register(QUICK_LOG_HOTKEY, () => {
        compactWidget.toggle();
      });
      if (!ok) {
        console.warn(`[Media Locker] Could not register global shortcut ${QUICK_LOG_HOTKEY}`);
      }
    }
  } catch (err) {
    console.warn("[Media Locker] Shortcut registration error:", err?.message || err);
  }
}

function broadcastDesktopPrefs(prefs) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("desktop:preferences-changed", serializeDesktopPrefs(prefs));
  }
}

function applyDesktopPrefsUpdate(rawPatch, { fromRenderer = false } = {}) {
  const validated = validateDesktopPrefsPatch(rawPatch);
  if (!validated) {
    throw new Error("Invalid desktop preferences payload");
  }
  const safePatch = fromRenderer
    ? {
        ...(validated.closeToTray !== undefined ? { closeToTray: validated.closeToTray } : {}),
        ...(validated.openAtLogin !== undefined ? { openAtLogin: validated.openAtLogin } : {}),
        ...(validated.quickLogHotkeyEnabled !== undefined ? { quickLogHotkeyEnabled: validated.quickLogHotkeyEnabled } : {}),
        ...(validated.autoBackupEnabled !== undefined ? { autoBackupEnabled: validated.autoBackupEnabled } : {}),
        ...(validated.autoBackupInterval !== undefined ? { autoBackupInterval: validated.autoBackupInterval } : {}),
        ...(validated.autoBackupDir !== undefined ? { autoBackupDir: validated.autoBackupDir } : {}),
        ...(validated.autoBackupKeepCount !== undefined ? { autoBackupKeepCount: validated.autoBackupKeepCount } : {}),
      }
    : validated;

  const next = getPrefsStore().update(safePatch);
  if (Object.prototype.hasOwnProperty.call(safePatch, "quickLogHotkeyEnabled")) {
    syncQuickLogHotkey(next.quickLogHotkeyEnabled);
  }
  if (Object.prototype.hasOwnProperty.call(safePatch, "openAtLogin") && app.isPackaged && !isTestMode) {
    try {
      app.setLoginItemSettings({ openAtLogin: next.openAtLogin });
    } catch (err) {
      console.warn("[Media Locker] Could not update login item setting:", err?.message || err);
    }
  }
  trayController?.rebuildMenu();
  broadcastDesktopPrefs(next);
  return next;
}

/**
 * Initializes SQLite database lifecycle, WAL configuration, and migrations
 */
function setupDatabase() {
  process.env.MLOCKER_USER_DATA = app.getPath("userData");
  databaseConfig = initializeDatabase(app, {
    logger: (msg) => console.log(msg),
  });
  console.log(`[Media Locker] Database configured: ${databaseConfig.dbUrl} (version: ${databaseConfig.version})`);
}

/**
 * Polls an HTTP endpoint until ready or timeout
 */
function waitForUrl(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    function check() {
      const req = http.get(url, (res) => {
        if (res.statusCode && res.statusCode < 500) {
          resolve(true);
        } else {
          retry();
        }
      });

      req.on("error", () => {
        retry();
      });

      req.end();
    }

    function retry() {
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out waiting for ${url}`));
      } else {
        setTimeout(check, 400);
      }
    }

    check();
  });
}

/**
 * Retrieves an existing persistent random secret or generates a new cryptographically
 * secure 32-byte secret for NextAuth desktop sessions.
 */
function getOrCreateDesktopSecret() {
  if (process.env.AUTH_SECRET) {
    return process.env.AUTH_SECRET;
  }
  if (process.env.NEXTAUTH_SECRET) {
    return process.env.NEXTAUTH_SECRET;
  }
  const secretPath = path.join(app.getPath("userData"), ".auth-secret");
  try {
    if (fs.existsSync(secretPath)) {
      const saved = fs.readFileSync(secretPath, "utf8").trim();
      if (saved.length >= 32) return saved;
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretPath, generated, { encoding: "utf8" });
    return generated;
  } catch (err) {
    console.error("[Media Locker] Error reading/writing persistent secret:", err);
    return crypto.randomBytes(32).toString("hex");
  }
}

/**
 * Starts the embedded Next.js production server
 */
async function startProductionServer() {
  const desktopSecret = getOrCreateDesktopSecret();
  process.env.NEXTAUTH_SECRET = desktopSecret;
  process.env.AUTH_SECRET = desktopSecret;
  process.env.AUTH_TRUST_HOST = "true";

  // Packaged builds ship Next's standalone output (server + traced node_modules)
  // in resources/standalone; see scripts/prepare-standalone.mjs.
  const standaloneDir = path.join(process.resourcesPath, "standalone");
  if (!fs.existsSync(path.join(standaloneDir, ".next", "required-server-files.json"))) {
    throw new Error(`Bundled server not found at ${standaloneDir}`);
  }
  const { config } = JSON.parse(
    fs.readFileSync(path.join(standaloneDir, ".next", "required-server-files.json"), "utf8")
  );
  // Same as the generated server.js: use the config serialized at build time
  // instead of loading (and transpiling) next.config.ts at runtime.
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config);
  process.env.NODE_ENV = "production";

  const next = require(path.join(standaloneDir, "node_modules", "next"));

  const nextApp = next({
    dev: false,
    dir: standaloneDir,
    conf: config,
    quiet: false,
  });

  const handle = nextApp.getRequestHandler();
  console.log("[Media Locker] Preparing Next.js production server...");
  await nextApp.prepare();

  // Try standard port 3000, fallback to dynamic 0
  const tryListen = (preferredPort) => {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => handle(req, res));

      server.once("error", (err) => {
        if (err.code === "EADDRINUSE" && preferredPort !== 0) {
          console.warn(`[Media Locker] Port ${preferredPort} in use, picking random available port...`);
          resolve(tryListen(0));
        } else {
          reject(err);
        }
      });

      server.listen(preferredPort, "127.0.0.1", () => {
        const port = server.address().port;
        resolve({ server, port });
      });
    });
  };

  const { server, port } = await tryListen(3000);
  nextServer = server;

  process.env.NEXTAUTH_URL = `http://localhost:${port}`;
  process.env.AUTH_URL = `http://localhost:${port}`;

  console.log(`[Media Locker] Production server active at http://127.0.0.1:${port}`);
  return `http://localhost:${port}`;
}

/**
 * Creates the primary application window
 */
function createMainWindow(targetUrl) {
  currentAppUrl = targetUrl;
  const iconPath = path.join(
    __dirname,
    "assets",
    process.platform === "win32" ? "icon.ico" : "icon.png"
  );

  mainWindow = new BrowserWindow({
    width: 1300,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: "#17191B",
    title: "MLocker — Personal Media Archive",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Smooth appearance
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  // Establish strict navigation and window-open guards (Milestone 1.2)
  setupNavigationGuards(mainWindow, targetUrl, shell);

  mainWindow.webContents.on("did-fail-load", (event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Media Locker] Failed to load ${validatedURL}: ${errorCode} (${errorDescription})`);
  });

  mainWindow.loadURL(targetUrl);

  mainWindow.on("close", (event) => {
    trayController?.handleWindowClose(event, mainWindow);
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

/**
 * Configure standard application menu
 */
function setupMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [isMac ? { role: "close" } : { role: "quit" }],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        ...(isMac
          ? [{ type: "separator" }, { role: "front" }, { type: "separator" }, { role: "window" }]
          : [{ role: "close" }]),
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "Check for Updates…",
          enabled: app.isPackaged,
          click: () => updates.check({ manual: true }),
        },
        {
          label: "About Media Locker",
          click: () =>
            dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "About Media Locker",
              message: `Media Locker ${app.getVersion()}`,
              detail: "Personal media library and session tracker.",
            }),
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// IPC Handlers
registerIpcHandlers(ipcMain, shell, app, { BrowserWindow, Menu });
ipcMain.handle("updates:get-status", () => updates.getStatus());
ipcMain.handle("updates:check", () => updates.check({ manual: false }));
ipcMain.handle("updates:install", () => updates.restartAndInstall());
ipcMain.handle("sync:pick-folder", async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: "Select Syncthing / Sync Folder for MLocker",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});
ipcMain.handle("sync:get-lan-info", () => {
  return syncController ? syncController.getInfo() : null;
});
ipcMain.handle("sync:reload", async (_event, opts) => {
  if (!syncController) return null;
  const forceLanStart = Boolean(opts && typeof opts === "object" && opts.forceLanStart);
  return syncController.reload({ forceLanStart });
});
ipcMain.handle("desktop:get-preferences", () => serializeDesktopPrefs(getPrefsStore().load()));
ipcMain.handle("desktop:set-preferences", (_event, patch) => {
  const next = applyDesktopPrefsUpdate(patch, { fromRenderer: true });
  return serializeDesktopPrefs(next);
});
ipcMain.handle("desktop:toggle-widget", () => compactWidget.toggle());
ipcMain.handle("desktop:pick-backup-dir", async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: "Select Automatic Backup Folder for MLocker",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});
ipcMain.handle("desktop:run-auto-backup", () => {
  if (!autoBackupController) return { skipped: true, reason: "unavailable" };
  const result = autoBackupController.runBackup({ force: true });
  broadcastDesktopPrefs(getPrefsStore().load());
  return result;
});

// Second instance focus
app.on("second-instance", () => {
  if (trayController) {
    trayController.showAndFocusWindow();
    return;
  }
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  } else if (currentAppUrl) {
    createMainWindow(currentAppUrl);
  }
});

// Application startup
app.whenReady().then(async () => {
  // Windows shows notifications (release reminders) under this app id, which
  // matches the installer's AppUserModelID.
  if (process.platform === "win32") app.setAppUserModelId("com.medialocker.app");

  // Test-scoped graceful shutdown trigger for automated CI / testing environments
  if (process.env.MLOCKER_TEST_MODE === "1" || process.argv.includes("--test-mode")) {
    const signalFile = path.join(app.getPath("userData"), "shutdown.signal");
    const signalTimer = setInterval(() => {
      try {
        if (fs.existsSync(signalFile)) {
          clearInterval(signalTimer);
          console.log("[Media Locker Test] Graceful shutdown signal detected. Exiting application...");
          try {
            fs.unlinkSync(signalFile);
          } catch {}
          app.quit();
        }
      } catch {}
    }, 250);
  }

  try {
    setupDatabase();
  } catch (err) {
    console.error("[Media Locker] Fatal: Failed to initialize database:", err);
    app.quit();
    return;
  }

  setupMenu();

  try {
    let targetUrl;

    if (isDev) {
      const devPort = process.env.PORT || 3000;
      targetUrl = `http://localhost:${devPort}`;
      console.log(`[Media Locker] Development mode. Waiting for Next.js at ${targetUrl}...`);
      await waitForUrl(targetUrl, 45000);
    } else {
      targetUrl = await startProductionServer();
    }

    createMainWindow(targetUrl);
    const trayIconPath = path.join(
      __dirname,
      "assets",
      process.platform === "win32" ? "icon.ico" : "icon.png"
    );
    trayController = createTrayController({
      app,
      Tray,
      Menu,
      nativeImage,
      iconPath: trayIconPath,
      getWindow: () => mainWindow,
      ensureWindow: () => {
        if (currentAppUrl && (!mainWindow || mainWindow.isDestroyed())) {
          createMainWindow(currentAppUrl);
        }
      },
      getPrefs: () => getPrefsStore().load(),
      updatePrefs: (patch) => applyDesktopPrefsUpdate(patch),
      onPrefsChanged: (next) => broadcastDesktopPrefs(next),
      onToggleWidget: () => compactWidget.toggle(),
      disabled: isTestMode,
      logger: (...args) => console.log(...args),
    });
    trayController.init();
    if (app.isPackaged && !isTestMode && getPrefsStore().load().openAtLogin) {
      try {
        app.setLoginItemSettings({ openAtLogin: true });
      } catch (err) {
        console.warn("[Media Locker] Could not apply login item setting:", err?.message || err);
      }
    }
    updates.start();
    if (!isTestMode) {
      syncQuickLogHotkey(getPrefsStore().load().quickLogHotkeyEnabled);
      autoBackupController = createAutoBackupController({
        getPrefs: () => getPrefsStore().load(),
        updatePrefs: (patch) => applyDesktopPrefsUpdate(patch, { fromRenderer: false }),
        getDbPath: () => databaseConfig && databaseConfig.dbPath,
        defaultDir: path.join(app.getPath("userData"), "auto-backups"),
        logger: (...args) => console.log(...args),
      });
      autoBackupController.start();
      syncController = createDesktopSyncController({
        userDataDir: app.getPath("userData"),
        getDbPath: () => databaseConfig && databaseConfig.dbPath,
        getNextBaseUrl: () => currentAppUrl,
        bridgeSecret: lanBridgeSecret,
        onSyncUpdated: (payload) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send("sync:updated", payload);
          }
        },
        logger: (...args) => console.log(...args),
      });
      syncController.reload().catch((err) => {
        console.error("[Media Locker] Non-fatal LAN sync startup error:", err);
      });
    }
  } catch (err) {
    console.error("[Media Locker] Initialization error:", err);
    app.quit();
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && currentAppUrl) {
      createMainWindow(currentAppUrl);
    } else if (trayController) {
      trayController.showAndFocusWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !trayController?.isActive()) {
    app.quit();
  }
});

let isQuitting = false;

app.on("before-quit", async (event) => {
  trayController?.markQuitting();
  if (isQuitting) return;
  event.preventDefault();
  isQuitting = true;

  try {
    if (syncController) {
      syncController.stop();
    }
    await performShutdownSequence({
      nextServer,
      databaseConfig,
      prisma: globalThis.prisma,
      drainTimeoutMs: 3000,
      logger: console.log,
      errorLogger: console.error,
    });
  } catch (err) {
    console.error("[Media Locker] Error during graceful shutdown:", err);
  } finally {
    try {
      globalShortcut.unregisterAll();
    } catch {}
    autoBackupController?.stop();
    compactWidget.destroy();
    trayController?.destroy();
    updates.stop();
    // A downloaded update installs now that the database is closed; the
    // installer's own quit then ends the app.
    if (!updates.installPendingUpdate()) {
      app.exit(0);
    }
  }
});
