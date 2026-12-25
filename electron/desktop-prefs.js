/**
 * Persistent desktop shell preferences stored in `app.getPath("userData")`.
 * Strictly validates keys and value types before reading or writing.
 */
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_DESKTOP_PREFS = Object.freeze({
  closeToTray: true,
  openAtLogin: false,
  trayHintShown: false,
  quickLogHotkeyEnabled: true,
  autoBackupEnabled: false,
  autoBackupInterval: "daily",
  autoBackupDir: null,
  autoBackupKeepCount: 7,
  lastAutoBackupAt: null,
});

function sanitizeDesktopPrefs(raw, base = DEFAULT_DESKTOP_PREFS) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const interval =
    input.autoBackupInterval === "daily" || input.autoBackupInterval === "weekly"
      ? input.autoBackupInterval
      : base.autoBackupInterval;
  const keepCount =
    typeof input.autoBackupKeepCount === "number" && Number.isFinite(input.autoBackupKeepCount)
      ? Math.max(1, Math.min(30, Math.round(input.autoBackupKeepCount)))
      : base.autoBackupKeepCount;
  const backupDir =
    input.autoBackupDir === null
      ? null
      : typeof input.autoBackupDir === "string" && input.autoBackupDir.trim().length > 0 && input.autoBackupDir.length <= 500
      ? input.autoBackupDir.trim()
      : base.autoBackupDir;
  const lastBackup =
    input.lastAutoBackupAt === null
      ? null
      : typeof input.lastAutoBackupAt === "string"
      ? input.lastAutoBackupAt
      : base.lastAutoBackupAt;

  return {
    closeToTray: typeof input.closeToTray === "boolean" ? input.closeToTray : base.closeToTray,
    openAtLogin: typeof input.openAtLogin === "boolean" ? input.openAtLogin : base.openAtLogin,
    trayHintShown: typeof input.trayHintShown === "boolean" ? input.trayHintShown : base.trayHintShown,
    quickLogHotkeyEnabled:
      typeof input.quickLogHotkeyEnabled === "boolean"
        ? input.quickLogHotkeyEnabled
        : base.quickLogHotkeyEnabled,
    autoBackupEnabled:
      typeof input.autoBackupEnabled === "boolean"
        ? input.autoBackupEnabled
        : base.autoBackupEnabled,
    autoBackupInterval: interval,
    autoBackupDir: backupDir,
    autoBackupKeepCount: keepCount,
    lastAutoBackupAt: lastBackup,
  };
}

function validateDesktopPrefsPatch(patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return null;
  }
  const out = {};
  for (const key of ["closeToTray", "openAtLogin", "trayHintShown", "quickLogHotkeyEnabled", "autoBackupEnabled"]) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      if (typeof patch[key] !== "boolean") return null;
      out[key] = patch[key];
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "autoBackupInterval")) {
    if (patch.autoBackupInterval !== "daily" && patch.autoBackupInterval !== "weekly") return null;
    out.autoBackupInterval = patch.autoBackupInterval;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "autoBackupDir")) {
    if (patch.autoBackupDir !== null && (typeof patch.autoBackupDir !== "string" || patch.autoBackupDir.length > 500)) {
      return null;
    }
    out.autoBackupDir = patch.autoBackupDir ? patch.autoBackupDir.trim() || null : null;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "autoBackupKeepCount")) {
    const n = Number(patch.autoBackupKeepCount);
    if (!Number.isFinite(n) || n < 1 || n > 30) return null;
    out.autoBackupKeepCount = Math.round(n);
  }
  if (Object.prototype.hasOwnProperty.call(patch, "lastAutoBackupAt")) {
    if (patch.lastAutoBackupAt !== null && typeof patch.lastAutoBackupAt !== "string") return null;
    out.lastAutoBackupAt = patch.lastAutoBackupAt;
  }
  return out;
}

function createDesktopPrefsStore(userDataDir) {
  const filePath = path.join(userDataDir, "desktop-prefs.json");
  let cached = null;

  function load() {
    if (cached) return { ...cached };
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        cached = sanitizeDesktopPrefs(parsed);
        return { ...cached };
      }
    } catch {
      // Fall back to safe defaults if file is missing or unreadable.
    }
    cached = { ...DEFAULT_DESKTOP_PREFS };
    return { ...cached };
  }

  function update(patch) {
    const validated = validateDesktopPrefsPatch(patch);
    if (!validated) {
      throw new Error("Invalid desktop preferences payload");
    }
    const next = sanitizeDesktopPrefs(validated, load());
    cached = next;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(next, null, 2), { encoding: "utf8" });
    } catch {
      // Keep in-memory state even if disk write fails transiently.
    }
    return { ...next };
  }

  return { load, update, filePath };
}

module.exports = {
  DEFAULT_DESKTOP_PREFS,
  sanitizeDesktopPrefs,
  validateDesktopPrefsPatch,
  createDesktopPrefsStore,
};
