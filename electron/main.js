const { app, BrowserWindow, shell, ipcMain, Menu, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");
const { registerIpcHandlers, setupNavigationGuards } = require("./ipc-handlers");
const { initializeDatabase, shutdownDatabase } = require("./database");
const { performShutdownSequence } = require("./shutdown");
const { createUpdateController } = require("./updater");
const { createDesktopSyncController } = require("./sync-server");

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
let mainWindow = null;
let nextServer = null;
let currentAppUrl = null;
let databaseConfig = null;
let syncController = null;
const lanBridgeSecret = crypto.randomBytes(32).toString("hex");
process.env.MLOCKER_LAN_BRIDGE_SECRET = lanBridgeSecret;

/**
 * Initializes SQLite database lifecycle, WAL configuration, and migrations
 */
function setupDatabase() {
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
registerIpcHandlers(ipcMain, shell, app);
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

// Second instance focus
app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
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
    updates.start();
    if (!process.env.MLOCKER_TEST_MODE && !process.argv.includes("--test-mode")) {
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
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

let isQuitting = false;

app.on("before-quit", async (event) => {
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
    updates.stop();
    // A downloaded update installs now that the database is closed; the
    // installer's own quit then ends the app.
    if (!updates.installPendingUpdate()) {
      app.exit(0);
    }
  }
});
