/**
 * Opt-in LAN TLS Sync Gateway & Syncthing Folder Watcher for Electron Desktop.
 *
 * Security invariants:
 * - Next.js itself stays strictly bound to 127.0.0.1.
 * - This TLS listener forwards ONLY the whitelisted /sync/* endpoints over
 *   loopback to /api/local-sync/* with an ephemeral per-boot bridge secret.
 * - All user data remains protected by SHA-256 hashed mlk_ device tokens (or
 *   a single-use pairing code on /sync/pair) and SPKI certificate pinning.
 */

const https = require("node:https");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ensureSyncTlsIdentity } = require("./sync-tls");
const { createMdnsResponder, getLanIpv4Addresses } = require("./sync-mdns");

let DatabaseSync = null;
try {
  DatabaseSync = require("node:sqlite").DatabaseSync;
} catch {}

const MAX_LAN_BODY_BYTES = 2 * 1024 * 1024; // 2 MB per LAN sync request
const ALLOWED_SYNC_ROUTES = new Map([
  ["GET /sync/status", "/api/local-sync/status"],
  ["POST /sync/pair", "/api/local-sync/pair"],
  ["POST /sync/push", "/api/local-sync/push"],
  ["GET /sync/pull", "/api/local-sync/pull"],
  ["GET /sync/events", "/api/local-sync/events"],
]);

function readSyncRuntimeSettings(dbPath) {
  if (!DatabaseSync || !dbPath || !fs.existsSync(dbPath)) {
    return {
      lanSyncEnabled: true,
      lanSyncPort: 47832,
      hasPairedOrPendingMobile: false,
      configs: [],
    };
  }
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const configs = db
      .prepare(
        `SELECT "userId", "syncNamespaceId", "desktopDeviceId", "syncFolderPath", "lanSyncEnabled", "lanSyncPort" FROM "UserSyncConfig"`
      )
      .all();
    const mobileCount = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM "Device" WHERE "kind" = 'mobile' AND "revokedAt" IS NULL AND ("pairedAt" IS NOT NULL OR "pairingExpiresAt" > ?)`
      )
      .get(Date.now());
    const primary = configs[0];
    return {
      lanSyncEnabled: primary ? Boolean(primary.lanSyncEnabled) : true,
      lanSyncPort: primary && Number.isInteger(primary.lanSyncPort) ? primary.lanSyncPort : 47832,
      hasPairedOrPendingMobile: Boolean(mobileCount && mobileCount.cnt > 0),
      configs,
    };
  } catch {
    return {
      lanSyncEnabled: true,
      lanSyncPort: 47832,
      hasPairedOrPendingMobile: false,
      configs: [],
    };
  } finally {
    try {
      db?.close();
    } catch {}
  }
}

function createDesktopSyncController({
  userDataDir,
  getDbPath,
  getNextBaseUrl,
  bridgeSecret,
  onSyncUpdated,
  logger = console.log,
}) {
  const tlsIdentity = ensureSyncTlsIdentity(userDataDir);
  process.env.MLOCKER_SYNC_CERT_PIN = tlsIdentity.pin;

  let httpsServer = null;
  let activePort = null;
  let mdns = null;
  let folderWatchers = [];
  let folderPollTimer = null;
  let folderDebounceTimer = null;
  let uiSseReq = null;

  function forwardToLoopback(req, res, targetPath, search) {
    const nextUrlStr = getNextBaseUrl();
    if (!nextUrlStr) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Sync backend is starting", code: "STARTING" }));
      return;
    }

    const nextUrl = new URL(nextUrlStr);
    const headers = {
      "x-mlocker-lan-bridge": bridgeSecret,
      ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
      ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}),
      ...(req.headers.accept ? { accept: req.headers.accept } : {}),
    };

    const proxyReq = http.request(
      {
        hostname: "127.0.0.1",
        port: Number(nextUrl.port || 80),
        path: `${targetPath}${search}`,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 500, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );

    proxyReq.on("error", () => {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "application/json" });
      }
      res.end(JSON.stringify({ error: "Local sync bridge unreachable", code: "BRIDGE_ERROR" }));
    });

    let received = 0;
    let aborted = false;
    req.on("data", (chunk) => {
      if (aborted) return;
      received += chunk.length;
      if (received > MAX_LAN_BODY_BYTES) {
        aborted = true;
        proxyReq.destroy();
        if (!res.headersSent) {
          res.writeHead(413, { "Content-Type": "application/json" });
        }
        res.end(JSON.stringify({ error: "Payload too large", code: "PAYLOAD_TOO_LARGE" }));
        req.destroy();
        return;
      }
      proxyReq.write(chunk);
    });
    req.on("end", () => {
      if (!aborted) proxyReq.end();
    });
    req.on("error", () => {
      proxyReq.destroy();
    });
    res.on("close", () => proxyReq.destroy());
  }

  function triggerFolderTick() {
    const nextUrlStr = getNextBaseUrl();
    if (!nextUrlStr) return;
    const nextUrl = new URL(nextUrlStr);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: Number(nextUrl.port || 80),
        path: "/api/local-sync/folder-tick",
        method: "POST",
        headers: {
          "x-mlocker-lan-bridge": bridgeSecret,
          "content-type": "application/json",
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          try {
            const parsed = JSON.parse(body);
            if (parsed.importedChanges > 0 && typeof onSyncUpdated === "function") {
              onSyncUpdated({ source: "folder", importedChanges: parsed.importedChanges });
            }
          } catch {}
        });
      }
    );
    req.on("error", () => {});
    req.end("{}");
  }

  function scheduleFolderTick() {
    if (folderDebounceTimer) clearTimeout(folderDebounceTimer);
    folderDebounceTimer = setTimeout(() => {
      triggerFolderTick();
    }, 500);
  }

  function stopLanServer() {
    if (mdns) {
      mdns.stop();
      mdns = null;
    }
    if (httpsServer) {
      try {
        httpsServer.close();
      } catch {}
      httpsServer = null;
      activePort = null;
    }
  }

  function stopFolderWatchers() {
    for (const w of folderWatchers) {
      try {
        w.close();
      } catch {}
    }
    folderWatchers = [];
    if (folderPollTimer) {
      clearInterval(folderPollTimer);
      folderPollTimer = null;
    }
    if (folderDebounceTimer) {
      clearTimeout(folderDebounceTimer);
      folderDebounceTimer = null;
    }
  }

  function startLanServer(desiredPort, primaryConfig) {
    if (httpsServer && activePort === desiredPort) {
      process.env.MLOCKER_SYNC_ACTIVE_PORT = String(activePort);
      return Promise.resolve(activePort);
    }
    stopLanServer();

    return new Promise((resolve) => {
      const server = https.createServer(
        {
          key: tlsIdentity.keyPem,
          cert: tlsIdentity.certPem,
        },
        (req, res) => {
          const parsedUrl = new URL(req.url || "/", "https://localhost");
          const routeKey = `${req.method} ${parsedUrl.pathname}`;
          const targetPath = ALLOWED_SYNC_ROUTES.get(routeKey);
          if (!targetPath) {
            res.writeHead(404, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Not found", code: "NOT_FOUND" }));
            return;
          }
          forwardToLoopback(req, res, targetPath, parsedUrl.search);
        }
      );

      const bindPort = (portToTry) => {
        server.once("error", (err) => {
          if (err.code === "EADDRINUSE" && portToTry !== 0) {
            logger(`[MLocker LAN Sync] Port ${portToTry} in use, choosing available port...`);
            bindPort(0);
          } else {
            logger(`[MLocker LAN Sync] Failed starting TLS listener: ${err.message}`);
            resolve(null);
          }
        });
        server.listen(portToTry, "0.0.0.0", () => {
          httpsServer = server;
          activePort = server.address().port;
          process.env.MLOCKER_SYNC_ACTIVE_PORT = String(activePort);
          logger(`[MLocker LAN Sync] TLS listener active on port ${activePort}`);

          const ns = primaryConfig?.syncNamespaceId || "mlocker";
          const did = primaryConfig?.desktopDeviceId || os.hostname();
          mdns = createMdnsResponder({
            instanceName: `MLocker-${did}`,
            hostLabel: os.hostname(),
            port: activePort,
            txtRecords: [`v=1`, `ns=${ns}`, `did=${did}`],
            logger,
          });
          mdns.start();
          resolve(activePort);
        });
      };

      bindPort(desiredPort);
    });
  }

  function configureFolderWatchers(configs) {
    stopFolderWatchers();
    const activeFolders = configs.filter(
      (c) => typeof c.syncFolderPath === "string" && c.syncFolderPath.trim() !== ""
    );
    if (activeFolders.length === 0) return;

    for (const cfg of activeFolders) {
      const targetDir = path.join(cfg.syncFolderPath, cfg.syncNamespaceId, "peers");
      try {
        fs.mkdirSync(targetDir, { recursive: true });
        const watcher = fs.watch(targetDir, { recursive: true }, () => {
          scheduleFolderTick();
        });
        watcher.on("error", () => {});
        folderWatchers.push(watcher);
      } catch (err) {
        logger(`[MLocker Folder Sync] Could not watch ${targetDir}: ${err.message}`);
      }
    }

    // Immediate startup catchup + gentle 15s fallback poll for Syncthing atomic renames
    scheduleFolderTick();
    folderPollTimer = setInterval(() => {
      triggerFolderTick();
    }, 15 * 1000);
    if (folderPollTimer.unref) folderPollTimer.unref();
  }

  async function reload({ forceLanStart = false } = {}) {
    const settings = readSyncRuntimeSettings(getDbPath());
    const shouldRunLan =
      settings.lanSyncEnabled &&
      (forceLanStart || settings.hasPairedOrPendingMobile || settings.configs.length > 0);

    if (shouldRunLan) {
      await startLanServer(settings.lanSyncPort, settings.configs[0]);
    } else {
      stopLanServer();
      delete process.env.MLOCKER_SYNC_ACTIVE_PORT;
    }

    configureFolderWatchers(settings.configs);
    return getInfo();
  }

  function getInfo() {
    const settings = readSyncRuntimeSettings(getDbPath());
    const port = activePort || settings.lanSyncPort;
    return {
      enabled: settings.lanSyncEnabled,
      active: Boolean(httpsServer && activePort),
      port,
      addrs: getLanIpv4Addresses().map((ip) => `${ip}:${port}`),
      pin: tlsIdentity.pin,
    };
  }

  function stop() {
    if (uiSseReq) {
      try {
        uiSseReq.destroy();
      } catch {}
      uiSseReq = null;
    }
    stopLanServer();
    stopFolderWatchers();
  }

  return {
    reload,
    getInfo,
    triggerFolderTick,
    stop,
    pin: tlsIdentity.pin,
  };
}

module.exports = {
  createDesktopSyncController,
};
