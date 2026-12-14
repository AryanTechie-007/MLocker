/**
 * Persistent desktop shell preferences stored in `app.getPath("userData")`.
 * Strictly validates keys and boolean values before reading or writing.
 */
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_DESKTOP_PREFS = Object.freeze({
  closeToTray: true,
  openAtLogin: false,
  trayHintShown: false,
});

function sanitizeDesktopPrefs(raw, base = DEFAULT_DESKTOP_PREFS) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    closeToTray: typeof input.closeToTray === "boolean" ? input.closeToTray : base.closeToTray,
    openAtLogin: typeof input.openAtLogin === "boolean" ? input.openAtLogin : base.openAtLogin,
    trayHintShown: typeof input.trayHintShown === "boolean" ? input.trayHintShown : base.trayHintShown,
  };
}

function validateDesktopPrefsPatch(patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return null;
  }
  const out = {};
  for (const key of ["closeToTray", "openAtLogin", "trayHintShown"]) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      if (typeof patch[key] !== "boolean") return null;
      out[key] = patch[key];
    }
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
