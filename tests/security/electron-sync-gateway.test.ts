import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import https from "node:https";
import crypto from "node:crypto";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ensureSyncTlsIdentity } = require("../../electron/sync-tls");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createDesktopSyncController } = require("../../electron/sync-server");

function httpsRequest(
  port: number,
  reqPath: string,
  method = "GET"
): Promise<{ status: number; body: string; peerPin: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method,
        rejectUnauthorized: false,
      },
      (res) => {
        const peerCert = (res.socket as unknown as { getPeerCertificate(d: boolean): { raw: Buffer } }).getPeerCertificate(true);
        const x509 = new crypto.X509Certificate(peerCert.raw);
        const spkiDer = x509.publicKey.export({ type: "spki", format: "der" });
        const peerPin = `sha256/${crypto.createHash("sha256").update(spkiDer).digest("base64")}`;
        let body = "";
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, body, peerPin });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

describe("Electron LAN TLS sync gateway security", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) {
      const fn = cleanups.pop();
      try {
        fn?.();
      } catch {}
    }
  });

  it("persists an ECDSA TLS identity and forwards only whitelisted /sync/* routes with bridge header", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-tls-gw-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const id1 = ensureSyncTlsIdentity(tmpDir);
    const id2 = ensureSyncTlsIdentity(tmpDir);
    expect(id1.pin).toMatch(/^sha256\/[A-Za-z0-9+/=]{43,}$/);
    expect(id2.pin).toBe(id1.pin);

    let lastBridgeHeader = "";
    let lastLoopbackPath = "";
    const mockNext = http.createServer((req, res) => {
      lastBridgeHeader = String(req.headers["x-mlocker-lan-bridge"] ?? "");
      lastLoopbackPath = req.url ?? "";
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => mockNext.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => mockNext.close());
    const nextPort = (mockNext.address() as { port: number }).port;

    const controller = createDesktopSyncController({
      userDataDir: tmpDir,
      getDbPath: () => path.join(tmpDir, "nonexistent.db"),
      getNextBaseUrl: () => `http://127.0.0.1:${nextPort}`,
      bridgeSecret: "boot-bridge-secret-123",
      logger: () => {},
    });
    cleanups.push(() => controller.stop());

    const info = await controller.reload({ forceLanStart: true });
    expect(info.active).toBe(true);
    expect(info.pin).toBe(id1.pin);

    // Allowed route forwards with bridge header and matching TLS pin
    const statusRes = await httpsRequest(info.port, "/sync/status");
    expect(statusRes.status).toBe(200);
    expect(statusRes.peerPin).toBe(id1.pin);
    expect(lastBridgeHeader).toBe("boot-bridge-secret-123");
    expect(lastLoopbackPath).toBe("/api/local-sync/status");

    // Non-whitelisted routes never reach loopback Next.js
    lastLoopbackPath = "";
    const blockedLogin = await httpsRequest(info.port, "/login");
    expect(blockedLogin.status).toBe(404);
    const blockedMedia = await httpsRequest(info.port, "/api/media");
    expect(blockedMedia.status).toBe(404);
    const blockedFolderTick = await httpsRequest(info.port, "/sync/folder-tick", "POST");
    expect(blockedFolderTick.status).toBe(404);
    expect(lastLoopbackPath).toBe("");
  });
});
