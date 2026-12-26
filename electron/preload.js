const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  platform: process.platform,
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  openInAppBrowser: (url, title) => ipcRenderer.invoke("open-in-app-browser", url, title),
  getAppVersion: () => ipcRenderer.invoke("get-app-version"),
  updates: {
    getStatus: () => ipcRenderer.invoke("updates:get-status"),
    check: () => ipcRenderer.invoke("updates:check"),
    install: () => ipcRenderer.invoke("updates:install"),
    // Only this one channel is forwarded; the callback gets a plain status object.
    onStatus: (callback) => {
      if (typeof callback !== "function") return () => {};
      const listener = (_event, status) => callback(status);
      ipcRenderer.on("updates:status", listener);
      return () => ipcRenderer.removeListener("updates:status", listener);
    },
  },
  sync: {
    pickFolder: () => ipcRenderer.invoke("sync:pick-folder"),
    getLanInfo: () => ipcRenderer.invoke("sync:get-lan-info"),
    reload: (opts) => ipcRenderer.invoke("sync:reload", opts),
    onUpdated: (callback) => {
      if (typeof callback !== "function") return () => {};
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on("sync:updated", listener);
      return () => ipcRenderer.removeListener("sync:updated", listener);
    },
  },
  desktop: {
    getPreferences: () => ipcRenderer.invoke("desktop:get-preferences"),
    setPreferences: (patch) => ipcRenderer.invoke("desktop:set-preferences", patch),
    toggleWidget: () => ipcRenderer.invoke("desktop:toggle-widget"),
    pickBackupDir: () => ipcRenderer.invoke("desktop:pick-backup-dir"),
    runAutoBackupNow: () => ipcRenderer.invoke("desktop:run-auto-backup"),
    onPreferencesChanged: (callback) => {
      if (typeof callback !== "function") return () => {};
      const listener = (_event, prefs) => callback(prefs);
      ipcRenderer.on("desktop:preferences-changed", listener);
      return () => ipcRenderer.removeListener("desktop:preferences-changed", listener);
    },
  },
});
