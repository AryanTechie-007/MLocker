/* global chrome */
/**
 * Media Locker browser companion: service worker.
 *
 * Watches only which tab is active, whether the browser window has focus and
 * whether the user is idle. When the active tab is on one of the user's
 * registered "where to watch / read / play" sites, it runs a timed session in
 * Media Locker using the same start/heartbeat protocol as the app. It never
 * reads page content, and URLs of other sites are neither stored nor sent
 * (without host access to a site, Chrome doesn't even show its URL to the
 * extension).
 */
import { pickSource, originPatterns, hostOf, matchTitleInList } from "./lib/match.js";
import { decide, afterEvent, fromStartedSession } from "./lib/tracker.js";

const IDLE_SECONDS = 60;
const SOURCES_TTL_MS = 2 * 60 * 1000;
const POPUP_REFRESH_TTL_MS = 15 * 1000;
const TICK_MS = 15 * 1000;
const REQUEST_TIMEOUT_MS = 10 * 1000;

const DEFAULTS = {
  serverUrl: null,
  token: null,
  deviceName: null,
  paused: false,
  choices: {},
  sources: [],
  libraryTitles: [],
  trackingEnabled: true,
  sourcesFetchedAt: 0,
  lastError: null,
  revoked: false,
};

class HttpError extends Error {
  constructor(status, body) {
    super(body && body.error ? body.error : `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

const getConfig = () => chrome.storage.local.get(DEFAULTS);
const setConfig = (patch) => chrome.storage.local.set(patch);
const getCurrent = async () => (await chrome.storage.session.get({ current: null })).current;
const setCurrent = (current) => chrome.storage.session.set({ current });

async function api(cfg, path, init = {}) {
  const res = await fetch(`${cfg.serverUrl}${path}`, {
    ...init,
    cache: "no-store",
    credentials: "omit",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.token}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 401) {
    // Revoked in Media Locker (or the token is gone): stop and say so.
    await setConfig({ token: null, revoked: true, lastError: "This browser was disconnected from Media Locker." });
    await setCurrent(null);
    throw new HttpError(401, body);
  }
  return { ok: res.ok, status: res.status, body };
}

async function refreshSources(cfg) {
  const r = await api(cfg, "/api/extension/sources");
  if (!r.ok) throw new HttpError(r.status, r.body);
  const sources = Array.isArray(r.body?.sources) ? r.body.sources : [];
  const libraryTitles = Array.isArray(r.body?.titles) ? r.body.titles : [];
  const patch = {
    sources,
    libraryTitles,
    trackingEnabled: r.body?.tracking?.enabled !== false,
    sourcesFetchedAt: Date.now(),
    lastError: null,
  };
  await setConfig(patch);
  return { ...cfg, ...patch };
}

async function observe(cfg) {
  const now = Date.now();
  const ready = Boolean(cfg.serverUrl && cfg.token);
  let focused = false;
  let url = null;
  let tabTitle = "";
  const win = await chrome.windows.getLastFocused().catch(() => null);
  if (win && win.focused) {
    focused = true;
    const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
    // tab.url / tab.title are only present for approved sites, or activeTab on popup click.
    url = tab && tab.url ? tab.url : null;
    tabTitle = tab && tab.title ? tab.title : "";
  }
  const idleState = await chrome.idle.queryState(IDLE_SECONDS);
  const picked = ready && url ? pickSource(url, cfg.sources, cfg.choices, tabTitle) : null;
  const match =
    picked && picked.kind === "match"
      ? { sourceId: picked.source.sourceId, userMediaId: picked.source.userMediaId, title: picked.source.title }
      : null;
  return {
    obs: { now, ready, paused: cfg.paused, trackingEnabled: cfg.trackingEnabled, focused, idleState, match },
    picked,
    url,
    tabTitle,
  };
}

async function runActions(cfg, current, actions) {
  for (const action of actions) {
    if (action.type === "start") {
      const r = await api(cfg, "/api/sessions", {
        method: "POST",
        body: JSON.stringify({
          userMediaId: action.match.userMediaId,
          sourceId: action.match.sourceId,
          sourceType: "extension",
        }),
      });
      if (r.ok && r.body?.session) {
        current = fromStartedSession(r.body.session, action.match, Date.now());
      } else if (r.status === 403 && r.body?.code === "TRACKING_DISABLED") {
        await setConfig({ trackingEnabled: false });
        current = null;
      } else if (r.status === 404) {
        // The title or link was removed in Media Locker.
        await refreshSources(cfg).catch(() => {});
        current = null;
      } else {
        throw new HttpError(r.status, r.body);
      }
      continue;
    }

    if (!current) continue;
    const r = await api(cfg, "/api/sessions/heartbeat", {
      method: "POST",
      body: JSON.stringify({
        sessionId: current.sessionId,
        userMediaId: current.userMediaId,
        sequenceNumber: current.seq + 1,
        clientNonce: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        durationSeconds: action.durationSeconds,
        isFocused: true,
        eventType: action.event,
      }),
    });
    if (r.ok) {
      current = afterEvent(current, action.event, r.body, Date.now());
    } else if (r.status === 404 || r.status === 409) {
      // Out of step with the server (closed, or a pulse got lost). Forget it:
      // the next start picks the open session back up or begins a new one.
      current = null;
    } else {
      throw new HttpError(r.status, r.body);
    }
  }
  return current;
}

async function updateBadge(cfg, obs, picked, current) {
  let text = "";
  let color = "#6b7280";
  let title = "Media Locker";
  if (!cfg.token) {
    title = cfg.revoked ? "Media Locker: disconnected. Open the extension to pair again." : "Media Locker: not connected";
  } else if (cfg.lastError) {
    text = "!";
    color = "#b91c1c";
    title = `Media Locker: ${cfg.lastError}`;
  } else if (cfg.paused) {
    text = "II";
    title = "Media Locker: tracking paused";
  } else if (current && current.status === "active") {
    text = "ON";
    color = "#15803d";
    title = `Media Locker: tracking ${current.title}`;
  } else if (picked && picked.kind === "ambiguous") {
    text = "?";
    color = "#b45309";
    title = "Media Locker: choose which title you're on";
  } else if (current && current.status === "paused") {
    text = "II";
    title = `Media Locker: ${current.title} paused (${obs.idleState !== "active" ? "idle" : "not on its site"})`;
  }
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setTitle({ title });
}

async function evaluate() {
  let cfg = await getConfig();
  if (cfg.token && Date.now() - cfg.sourcesFetchedAt > SOURCES_TTL_MS) {
    cfg = await refreshSources(cfg).catch(() => cfg);
  }
  const { obs, picked, url, tabTitle } = await observe(cfg);
  let current = await getCurrent();
  try {
    current = await runActions(cfg, current, decide(current, obs));
    if (cfg.lastError) await setConfig({ lastError: null });
    cfg = await getConfig();
  } catch (error) {
    const message =
      error instanceof HttpError
        ? error.message
        : "Can't reach Media Locker. Is the app open?";
    if (!(error instanceof HttpError && error.status === 401)) await setConfig({ lastError: message });
    cfg = await getConfig();
  }
  if (!cfg.token) current = null;
  await setCurrent(current);
  await updateBadge(cfg, obs, picked, current);
  return { cfg, obs, picked, current, url, tabTitle };
}

// One evaluation at a time: events arrive in bursts (tab switch + focus change).
let queue = Promise.resolve();
function schedule() {
  const run = queue.then(evaluate, evaluate);
  queue = run.catch(() => {});
  return run;
}

async function endSession() {
  const cfg = await getConfig();
  const current = await getCurrent();
  if (cfg.token && current) {
    await runActions(cfg, current, [{ type: "event", event: "STOP", durationSeconds: current.status === "active" ? Math.min(60, Math.round((Date.now() - current.lastPulseAt) / 1000)) : 0 }]).catch(() => {});
  }
  await setCurrent(null);
}

function buildActiveTabInfo(cfg, url, tabTitle) {
  if (!cfg.token || !url) return null;
  const domain = hostOf(url);
  if (!domain) return null;
  try {
    if (cfg.serverUrl && new URL(url).origin === cfg.serverUrl) return null;
  } catch {
    return null;
  }
  const suggested = matchTitleInList(tabTitle, cfg.libraryTitles || []);
  return {
    url,
    title: tabTitle || domain,
    domain,
    origins: originPatterns([{ domain }]),
    suggestedUserMediaId: suggested ? suggested.userMediaId : null,
  };
}

async function status() {
  const existingCfg = await getConfig();
  if (existingCfg.token && Date.now() - existingCfg.sourcesFetchedAt > POPUP_REFRESH_TTL_MS) {
    await refreshSources(existingCfg).catch(() => {});
  }
  const { cfg, picked, current, url, tabTitle } = await schedule();
  const origins = originPatterns(cfg.sources);
  const granted = origins.length ? await chrome.permissions.contains({ origins }) : true;
  return {
    connected: Boolean(cfg.token),
    revoked: cfg.revoked,
    serverUrl: cfg.serverUrl,
    deviceName: cfg.deviceName,
    paused: cfg.paused,
    trackingEnabled: cfg.trackingEnabled,
    lastError: cfg.lastError,
    sourceCount: cfg.sources.length,
    siteCount: new Set(cfg.sources.map((s) => s.domain)).size,
    origins,
    sitesGranted: granted,
    current,
    ambiguous: picked && picked.kind === "ambiguous" ? { domain: picked.domain, options: picked.options.map((o) => ({ userMediaId: o.userMediaId, title: o.title })) } : null,
    activeTab: buildActiveTabInfo(cfg, url, tabTitle),
    libraryTitles: cfg.libraryTitles || [],
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handle = async () => {
    switch (message && message.type) {
      case "status":
        return status();
      case "setPaused":
        await setConfig({ paused: Boolean(message.paused) });
        return status();
      case "choose": {
        const cfg = await getConfig();
        if (typeof message.domain === "string" && typeof message.userMediaId === "string") {
          await setConfig({ choices: { ...cfg.choices, [message.domain]: message.userMediaId } });
        }
        return status();
      }
      case "linkSource": {
        const cfg = await getConfig();
        if (!cfg.token) throw new Error("Not connected to Media Locker.");
        if (typeof message.userMediaId !== "string" || typeof message.url !== "string") {
          throw new Error("Choose a title and valid site URL.");
        }
        const r = await api(cfg, "/api/extension/sources", {
          method: "POST",
          body: JSON.stringify({
            userMediaId: message.userMediaId,
            url: message.url,
            name: typeof message.name === "string" && message.name.trim() ? message.name.trim() : undefined,
          }),
        });
        if (!r.ok) throw new HttpError(r.status, r.body);
        const domain = hostOf(message.url);
        if (domain) {
          await setConfig({ choices: { ...cfg.choices, [domain]: message.userMediaId } });
        }
        const nextCfg = await getConfig();
        await refreshSources(nextCfg);
        return status();
      }
      case "refresh": {
        const cfg = await getConfig();
        if (cfg.token) await refreshSources(cfg).catch((e) => setConfig({ lastError: e.message }));
        return status();
      }
      case "stop":
        await endSession();
        return status();
      case "paired":
        await setConfig({ revoked: false, lastError: null, sourcesFetchedAt: 0 });
        return status();
      case "disconnect":
        await endSession();
        await setConfig({ token: null, sources: [], libraryTitles: [], choices: {}, sourcesFetchedAt: 0, lastError: null });
        return status();
      default:
        return null;
    }
  };
  handle().then(sendResponse, (e) => sendResponse({ error: String(e && e.message ? e.message : e) }));
  return true; // async response
});

chrome.tabs.onActivated.addListener(() => schedule());
chrome.tabs.onUpdated.addListener((_id, info) => {
  if (info.url || info.status === "complete") schedule();
});
chrome.tabs.onRemoved.addListener(() => schedule());
chrome.windows.onFocusChanged.addListener(() => schedule());
chrome.idle.onStateChanged.addListener(() => schedule());
chrome.permissions.onAdded.addListener(() => schedule());
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.paused || changes.choices || changes.token)) schedule();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "tick") schedule();
});

function boot() {
  chrome.idle.setDetectionInterval(IDLE_SECONDS);
  // Alarms wake the worker if Chrome stopped it; the interval keeps 15 s
  // pulses while it is running (each pulse uses extension APIs, which keeps
  // the worker alive while a session is being tracked).
  chrome.alarms.create("tick", { periodInMinutes: 0.5 });
  schedule();
}

chrome.runtime.onStartup.addListener(boot);
chrome.runtime.onInstalled.addListener((details) => {
  boot();
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});
setInterval(() => schedule(), TICK_MS);
boot();
