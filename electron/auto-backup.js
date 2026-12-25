/**
 * Scheduled automatic rolling local .zip backups for the Desktop SQLite DB.
 * Uses only Node.js built-ins (fs, path, zlib) so it runs in packaged Electron
 * with zero extra dependencies.
 */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { DatabaseSync } = require("node:sqlite");

const BACKUP_PREFIX = "mlocker-auto-backup-";
const INTERVAL_MS = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

// Standard CRC-32 table for valid .zip archives
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Builds a standards-compliant single-file deflated .zip archive buffer. */
function buildSingleFileZip(entryName, dataBuf) {
  const nameBuf = Buffer.from(entryName, "utf8");
  const compressed = zlib.deflateRawSync(dataBuf, { level: 6 });
  const crc = crc32(dataBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt16LE(0, 10);
  localHeader.writeUInt16LE(0, 12);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(dataBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0, 8);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0, 14);
  centralHeader.writeUInt32LE(crc, 16);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(dataBuf.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const cdOffset = localHeader.length + compressed.length;
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(1, 8);
  endRecord.writeUInt16LE(1, 10);
  endRecord.writeUInt32LE(centralHeader.length, 12);
  endRecord.writeUInt32LE(cdOffset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([localHeader, compressed, centralHeader, endRecord]);
}

function createAutoBackupController({
  getPrefs,
  updatePrefs,
  getDbPath,
  defaultDir,
  logger = () => {},
}) {
  let timer = null;

  function pruneOldBackups(dir, keepCount) {
    const safeKeep = Math.max(1, Math.min(30, Number(keepCount) || 5));
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.startsWith(BACKUP_PREFIX) && f.endsWith(".zip"))
        .map((f) => ({
          name: f,
          full: path.join(dir, f),
          mtimeMs: fs.statSync(path.join(dir, f)).mtimeMs,
        }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const extra of files.slice(safeKeep)) {
        fs.unlinkSync(extra.full);
      }
    } catch (err) {
      logger(`[MLocker AutoBackup] Prune warning: ${err?.message || err}`);
    }
  }

  function runBackup({ force = false } = {}) {
    const prefs = getPrefs();
    if (!force && !prefs.autoBackupEnabled) return { skipped: true, reason: "disabled" };

    const dbPath = getDbPath();
    if (!dbPath || !fs.existsSync(dbPath)) {
      return { skipped: true, reason: "no_database" };
    }

    const now = Date.now();
    const intervalMs = INTERVAL_MS[prefs.autoBackupInterval] || INTERVAL_MS.daily;
    if (!force && prefs.lastAutoBackupAt) {
      const lastMs = Date.parse(prefs.lastAutoBackupAt);
      if (Number.isFinite(lastMs) && now - lastMs < intervalMs) {
        return { skipped: true, reason: "not_due" };
      }
    }

    const targetDir = prefs.autoBackupDir || defaultDir;
    fs.mkdirSync(targetDir, { recursive: true });

    // Best-effort WAL checkpoint before snapshot for consistency
    try {
      const conn = new DatabaseSync(dbPath);
      try {
        conn.exec("PRAGMA wal_checkpoint(PASSIVE);");
      } finally {
        conn.close();
      }
    } catch (err) {
      logger(`[MLocker AutoBackup] Checkpoint warning: ${err?.message || err}`);
    }

    const dbBytes = fs.readFileSync(dbPath);
    const stamp = new Date(now).toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const zipName = `${BACKUP_PREFIX}${stamp}.zip`;
    const zipPath = path.join(targetDir, zipName);
    const zipBuf = buildSingleFileZip("mlocker.db", dbBytes);
    fs.writeFileSync(zipPath, zipBuf);

    pruneOldBackups(targetDir, prefs.autoBackupKeepCount || 5);
    const iso = new Date(now).toISOString();
    updatePrefs({ lastAutoBackupAt: iso });
    logger(`[MLocker AutoBackup] Created ${zipPath} (${(zipBuf.length / 1024).toFixed(1)} KB)`);
    return { skipped: false, path: zipPath, createdAt: iso, sizeBytes: zipBuf.length };
  }

  function start() {
    stop();
    try {
      runBackup({ force: false });
    } catch (err) {
      logger(`[MLocker AutoBackup] Startup run error: ${err?.message || err}`);
    }
    // Check hourly whether a daily/weekly snapshot is due
    timer = setInterval(() => {
      try {
        runBackup({ force: false });
      } catch (err) {
        logger(`[MLocker AutoBackup] Scheduled run error: ${err?.message || err}`);
      }
    }, 60 * 60 * 1000);
    if (typeof timer.unref === "function") timer.unref();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { start, stop, runBackup };
}

module.exports = { createAutoBackupController, buildSingleFileZip, crc32 };
