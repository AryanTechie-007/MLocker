/* global chrome */
/**
 * Media Locker browser companion: service worker.
 *
 * Watches only which tab is active, whether the browser window has focus and
 * whether the user is idle. When the active tab is on one of the user's
 * registered "where to watch / read / play" sites, it runs a timed session in
 * Media Locker using the same start/heartbeat protocol as the app. When Media
 * Locker is closed or unreachable, sessions buffer locally in extension
 * storage and sync automatically once the app opens. It never reads page
 * content, and URLs of other sites are neither stored nor sent (without host
 * access to a site, Chrome doesn't even show its URL to the extension).
 */
import { pickSource, originPatterns, hostOf, matchTitleInList } from "./lib/match.js";
import { guessTitleFromTab, guessMediaTypeFromTab } from "./lib/title-clean.js";
import {
  decide,
  afterEvent,
  fromStartedSession,
  createOfflineSession,
  offlinePulseCredit,
  finalizeOfflineSession,
  expireStaleOfflineSession,
  stepOffline,
  MAX_PENDING_SESSIONS,
} from "./lib/tracker.js";

const IDLE_SECONDS = 60;
const SOURCES_TTL_MS = 2 * 60 * 1000;
const POPUP_REFRESH_TTL_MS = 15 * 1000;
const TICK_MS = 15 * 1000;
const SYNC_RETRY_MS = 15 * 1000;
const REQUEST_TIMEOUT_MS = 10 * 1000;
const PROBE_TIMEOUT_MS = 3 * 1000;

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
  appOffline: false,
  lastSyncAttemptAt: 0,
  pendingSessions: [],
  offlineCurrent: null,
  revoked: false,
};

class HttpError extends Error {
  constructor(status, body) {
    super(body && body.error ? body.error : `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

const isNetworkError = (err) => !(err instanceof HttpError);

const getConfig = () => chrome.storage.local.get(DEFAULTS);
const setConfig = (patch) => chrome.storage.local.set(patch);
const getCurrent = async () => {
  const store = chrome.storage.session || chrome.storage.local;
  return (await store.get({ current: null })).current;
};
const setCurrent = async (current) => {
  const store = chrome.storage.session || chrome.storage.local;
  await store.set({ current });
  const offlineCopy = current && current.offline ? current : null;
  await setConfig({ offlineCurrent: offlineCopy });
};

async function api(cfg, path, init = {}) {
  const timeoutMs = cfg.appOffline ? PROBE_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
  const res = await fetch(`${cfg.serverUrl}${path}`, {
    ...init,
    cache: "no-store",
    credentials: "omit",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.token}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 401) {
    // Revoked in Media Locker (or the token is gone): stop and discard buffered state.
    await setConfig({
      token: null,
      revoked: true,
      appOffline: false,
      pendingSessions: [],
      offlineCurrent: null,
      lastError: "This browser was disconnected from Media Locker.",
    });
    const store = chrome.storage.session || chrome.storage.local;
    await store.set({ current: null });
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
    appOffline: false,
    lastError: null,
  };
  await setConfig(patch);
  return { ...cfg, ...patch };
}

async function appendPendingSessions(sessions) {
  if (!Array.isArray(sessions) || sessions.length === 0) return;
  const cfg = await getConfig();
  const existing = Array.isArray(cfg.pendingSessions) ? [...cfg.pendingSessions] : [];
  const seen = new Set(existing.map((s) => s.clientSessionId));
  for (const item of sessions) {
    if (item && item.clientSessionId && !seen.has(item.clientSessionId)) {
      seen.add(item.clientSessionId);
      existing.push(item);
    }
  }
  const trimmed = existing.length > MAX_PENDING_SESSIONS ? existing.slice(existing.length - MAX_PENDING_SESSIONS) : existing;
  await setConfig({ pendingSessions: trimmed });
}

/**
 * Flushes completed offline sessions to Media Locker in FIFO order.
 * Returns { cfg, reachable } so callers know whether the server responded.
 */
async function flushPendingSessions(cfg, force = false) {
  const pending = Array.isArray(cfg.pendingSessions) ? cfg.pendingSessions : [];
  if (!cfg.token || pending.length === 0) return { cfg, reachable: !cfg.appOffline };
  const now = Date.now();
  if (!force && cfg.appOffline && now - (cfg.lastSyncAttemptAt || 0) < SYNC_RETRY_MS) {
    return { cfg, reachable: false };
  }

  await setConfig({ lastSyncAttemptAt: now });
  const remaining = [...pending];
  let reachable = true;

  while (remaining.length > 0) {
    const item = remaining[0];
    try {
      const r = await api(cfg, "/api/sessions/offline", {
        method: "POST",
        body: JSON.stringify({
          clientSessionId: item.clientSessionId,
          userMediaId: item.userMediaId,
          sourceId: item.sourceId ?? null,
          startedAt: item.startedAt,
          endedAt: item.endedAt,
          activeSeconds: item.activeSeconds,
          status: "completed",
          closeReason: item.closeReason || "user_stop",
        }),
      });
      if (r.ok || r.status === 400 || r.status === 404) {
        // Synced (or permanently invalid/deleted item) — remove from queue.
        remaining.shift();
        continue;
      }
      if (r.status === 403 && r.body?.code === "TRACKING_DISABLED") {
        await setConfig({ trackingEnabled: false, pendingSessions: [], appOffline: false });
        return { cfg: await getConfig(), reachable: true };
      }
      if (r.status === 403 && r.body?.code === "TITLE_COMPLETED") {
        // Drop queued offline session for a completed title so it is never logged.
        remaining.shift();
        continue;
      }
      // 5xx or transient server error: keep remaining items queued.
      throw new HttpError(r.status, r.body);
    } catch (err) {
      if (isNetworkError(err)) {
        reachable = false;
        await setConfig({ pendingSessions: remaining, appOffline: true });
        return { cfg: await getConfig(), reachable: false };
      }
      if (err instanceof HttpError && err.status === 401) {
        return { cfg: await getConfig(), reachable: true };
      }
      await setConfig({
        pendingSessions: remaining,
        appOffline: false,
        lastError: err.message,
      });
      return { cfg: await getConfig(), reachable: true };
    }
  }

  await setConfig({ pendingSessions: [], appOffline: false, lastError: null });
  return { cfg: await getConfig(), reachable: true };
}

/**
 * Promotes an ongoing offline session into a live server session once Media Locker
 * becomes reachable again, preserving accumulated time and timestamps.
 */
async function promoteOfflineCurrent(cfg, current, force = false) {
  if (!cfg.token || !current || !current.offline) return { cfg, current, attempted: false };
  const now = Date.now();
  if (!force && cfg.appOffline && now - (cfg.lastSyncAttemptAt || 0) < SYNC_RETRY_MS) {
    return { cfg, current, attempted: false };
  }

  await setConfig({ lastSyncAttemptAt: now });
  const endMs = Math.max(now, (current.startedAt || now) + (current.activeSeconds || 0) * 1000);
  try {
    const r = await api(cfg, "/api/sessions/offline", {
      method: "POST",
      body: JSON.stringify({
        clientSessionId: current.clientSessionId,
        userMediaId: current.userMediaId,
        sourceId: current.sourceId ?? null,
        startedAt: new Date(current.startedAt || now).toISOString(),
        endedAt: new Date(endMs).toISOString(),
        activeSeconds: current.activeSeconds || 0,
        status: current.status === "paused" ? "paused" : "active",
      }),
    });
    if (r.ok && r.body?.session) {
      const promoted = fromStartedSession(
        r.body.session,
        { userMediaId: current.userMediaId, sourceId: current.sourceId ?? null, title: current.title },
        now
      );
      await setConfig({ appOffline: false, lastError: null });
      return { cfg: await getConfig(), current: promoted, attempted: true };
    }
    if (r.status === 403 && r.body?.code === "TRACKING_DISABLED") {
      await setConfig({ trackingEnabled: false, appOffline: false });
      return { cfg: await getConfig(), current: null, attempted: true };
    }
    if (r.status === 403 && r.body?.code === "TITLE_COMPLETED") {
      const refreshed = await refreshSources(cfg).catch(() => cfg);
      return { cfg: refreshed, current: null, attempted: true };
    }
    if (r.status === 404) {
      const refreshed = await refreshSources(cfg).catch(() => cfg);
      return { cfg: refreshed, current: null, attempted: true };
    }
    throw new HttpError(r.status, r.body);
  } catch (err) {
    if (isNetworkError(err)) {
      await setConfig({ appOffline: true });
      return { cfg: await getConfig(), current, attempted: true };
    }
    if (!(err instanceof HttpError && err.status === 401)) {
      await setConfig({ lastError: err.message });
    }
    return { cfg: await getConfig(), current: err instanceof HttpError && err.status === 401 ? null : current, attempted: true };
  }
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

async function runOnlineActions(cfg, current, actions) {
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const now = Date.now();

    if (action.type === "start") {
      try {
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
          await setConfig({ appOffline: false, lastError: null });
        } else if (r.status === 403 && r.body?.code === "TRACKING_DISABLED") {
          await setConfig({ trackingEnabled: false, appOffline: false });
          current = null;
        } else if (r.status === 403 && r.body?.code === "TITLE_COMPLETED") {
          await refreshSources(cfg).catch(() => {});
          current = null;
        } else if (r.status === 404) {
          await refreshSources(cfg).catch(() => {});
          current = null;
        } else {
          throw new HttpError(r.status, r.body);
        }
      } catch (err) {
        if (isNetworkError(err)) {
          current = createOfflineSession(action.match, now, 0, crypto.randomUUID(), "active");
          await setConfig({ appOffline: true, lastError: null, lastSyncAttemptAt: now });
          return current;
        }
        throw err;
      }
      continue;
    }

    if (!current) continue;
    try {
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
        await setConfig({ appOffline: false, lastError: null });
      } else if (r.status === 404 || r.status === 409) {
        // Out of step with the server (closed, or a pulse got lost). Forget it:
        // the next start picks the open session back up or begins a new one.
        current = null;
      } else {
        throw new HttpError(r.status, r.body);
      }
    } catch (err) {
      if (isNetworkError(err)) {
        // Desktop closed cleanly or became unreachable: the server already saved
        // everything up to the last acknowledged heartbeat, so buffer only the
        // new unacknowledged seconds locally as a fresh offline continuation.
        const credit =
          action.event === "HEARTBEAT" || action.event === "PAUSE" || action.event === "STOP"
            ? offlinePulseCredit(current, now)
            : 0;
        if (action.event === "STOP") {
          if (credit > 0) {
            const tail = createOfflineSession(
              { userMediaId: current.userMediaId, sourceId: current.sourceId, title: current.title },
              now,
              credit,
              crypto.randomUUID(),
              "active"
            );
            const sealed = finalizeOfflineSession(tail, now, "user_stop");
            if (sealed) await appendPendingSessions([sealed]);
          }
          current = null;
          // If a "start" action followed (switched title while server just went down), start it offline.
          const nextAction = actions[i + 1];
          if (nextAction && nextAction.type === "start") {
            current = createOfflineSession(nextAction.match, now, 0, crypto.randomUUID(), "active");
          }
        } else {
          current = createOfflineSession(
            { userMediaId: current.userMediaId, sourceId: current.sourceId, title: current.title },
            now,
            credit,
            crypto.randomUUID(),
            action.event === "PAUSE" ? "paused" : "active"
          );
        }
        await setConfig({ appOffline: true, lastError: null, lastSyncAttemptAt: now });
        return current;
      }
      throw err;
    }
  }
  return current;
}

async function updateBadge(cfg, obs, picked, current) {
  const pendingCount = Array.isArray(cfg.pendingSessions) ? cfg.pendingSessions.length : 0;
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
    title = pendingCount > 0 ? `Media Locker: tracking paused (${pendingCount} queued)` : "Media Locker: tracking paused";
  } else if (current && current.status === "active") {
    text = "ON";
    color = current.offline ? "#b45309" : "#15803d";
    title = current.offline
      ? `Media Locker (offline): tracking ${current.title} — queued until app opens`
      : `Media Locker: tracking ${current.title}`;
  } else if (picked && picked.kind === "ambiguous") {
    text = "?";
    color = "#b45309";
    title = "Media Locker: choose which title you're on";
  } else if (current && current.status === "paused") {
    text = "II";
    const reason = obs.idleState !== "active" ? "idle" : "not on its site";
    title = current.offline
      ? `Media Locker (offline): ${current.title} paused (${reason}) — queued`
      : `Media Locker: ${current.title} paused (${reason})`;
  } else if (pendingCount > 0) {
    text = String(Math.min(pendingCount, 99));
    color = "#b45309";
    title = `Media Locker: ${pendingCount} offline session${pendingCount === 1 ? "" : "s"} waiting to sync`;
  }
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setTitle({ title });
}

async function evaluate({ forceSync = false, sourcesMaxAgeMs = SOURCES_TTL_MS } = {}) {
  let cfg = await getConfig();
  let current = (await getCurrent()) ?? cfg.offlineCurrent ?? null;

  if (cfg.token) {
    if (forceSync || Date.now() - cfg.sourcesFetchedAt > sourcesMaxAgeMs) {
      try {
        cfg = await refreshSources(cfg);
      } catch (err) {
        if (isNetworkError(err)) {
          await setConfig({ appOffline: true });
          cfg = await getConfig();
        }
      }
    }

    if ((cfg.pendingSessions || []).length > 0) {
      const flushed = await flushPendingSessions(cfg, forceSync);
      cfg = flushed.cfg;
    }

    if (current && current.offline) {
      // Seal stale/abandoned offline sessions locally before attempting promotion.
      const expired = expireStaleOfflineSession(current, Date.now());
      if (expired.finalized) {
        await appendPendingSessions([expired.finalized]);
        current = expired.current;
        if ((await getConfig()).pendingSessions.length > 0) {
          const flushed = await flushPendingSessions(await getConfig(), forceSync);
          cfg = flushed.cfg;
        }
      } else {
        current = expired.current;
      }
      if (current && current.offline && !cfg.appOffline) {
        const promoted = await promoteOfflineCurrent(cfg, current, forceSync);
        cfg = promoted.cfg;
        current = promoted.current;
      } else if (current && current.offline && (forceSync || Date.now() - (cfg.lastSyncAttemptAt || 0) >= SYNC_RETRY_MS)) {
        const promoted = await promoteOfflineCurrent(cfg, current, forceSync);
        cfg = promoted.cfg;
        current = promoted.current;
      }
    }
  }

  const { obs, picked, url, tabTitle } = await observe(cfg);

  // If the title being tracked disappeared from freshly synced sources (e.g. marked
  // completed or dropped), stop the session immediately instead of keeping it lingering.
  if (
    current &&
    !current.offline &&
    cfg.sourcesFetchedAt > 0 &&
    !cfg.appOffline &&
    !cfg.sources.some((s) => s.userMediaId === current.userMediaId)
  ) {
    await runOnlineActions(cfg, current, [{ type: "event", event: "STOP", durationSeconds: 0 }]).catch(() => {});
    current = null;
  }

  try {
    if (current && current.offline) {
      const stepped = stepOffline(current, obs, () => crypto.randomUUID());
      if (stepped.finalized.length > 0) {
        await appendPendingSessions(stepped.finalized);
        const flushed = await flushPendingSessions(await getConfig(), false);
        cfg = flushed.cfg;
      }
      current = stepped.current;
    } else {
      current = await runOnlineActions(cfg, current, decide(current, obs));
      cfg = await getConfig();
    }
  } catch (error) {
    const message =
      error instanceof HttpError
        ? error.message
        : "Can't reach Media Locker. Is the app open?";
    if (!(error instanceof HttpError && error.status === 401)) {
      await setConfig({ lastError: message });
    }
    cfg = await getConfig();
  }

  if (!cfg.token) current = null;
  await setCurrent(current);
  cfg = await getConfig();
  await updateBadge(cfg, obs, picked, current);
  return { cfg, obs, picked, current, url, tabTitle };
}

// One evaluation at a time: events arrive in bursts (tab switch + focus change).
let queue = Promise.resolve();
function schedule(opts = {}) {
  const normalized = typeof opts === "boolean" ? { forceSync: opts } : opts;
  const run = queue.then(
    () => evaluate(normalized),
    () => evaluate(normalized)
  );
  queue = run.catch(() => {});
  return run;
}

async function endSession() {
  const cfg = await getConfig();
  const current = (await getCurrent()) ?? cfg.offlineCurrent ?? null;
  if (cfg.token && current) {
    const now = Date.now();
    if (current.offline) {
      const credit = current.status === "active" ? offlinePulseCredit(current, now) : 0;
      const updated = { ...current, activeSeconds: current.activeSeconds + credit };
      const sealed = finalizeOfflineSession(
        updated,
        current.status === "active" ? now : (current.pausedAt ?? current.lastPulseAt),
        "user_stop"
      );
      if (sealed) {
        await appendPendingSessions([sealed]);
        await flushPendingSessions(await getConfig(), true);
      }
    } else {
      const dur = current.status === "active" ? Math.min(60, Math.round((now - current.lastPulseAt) / 1000)) : 0;
      await runOnlineActions(cfg, current, [{ type: "event", event: "STOP", durationSeconds: dur }]).catch(() => {});
    }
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
    guessedTitle: guessTitleFromTab(tabTitle, domain),
    guessedMediaType: guessMediaTypeFromTab(url, tabTitle),
    domain,
    origins: originPatterns([{ domain }]),
    suggestedUserMediaId: suggested ? suggested.userMediaId : null,
  };
}

async function status(forceSync = false) {
  const { cfg, picked, current, url, tabTitle } = await schedule({
    forceSync,
    sourcesMaxAgeMs: POPUP_REFRESH_TTL_MS,
  });
  const origins = originPatterns(cfg.sources);
  const granted = origins.length ? await chrome.permissions.contains({ origins }) : true;
  const matched =
    picked && picked.kind === "match"
      ? {
          sourceId: picked.source.sourceId,
          userMediaId: picked.source.userMediaId,
          title: picked.source.title,
          domain: picked.source.domain,
        }
      : null;
  return {
    connected: Boolean(cfg.token),
    revoked: cfg.revoked,
    serverUrl: cfg.serverUrl,
    deviceName: cfg.deviceName,
    paused: cfg.paused,
    trackingEnabled: cfg.trackingEnabled,
    lastError: cfg.lastError,
    appOffline: Boolean(cfg.appOffline),
    pendingCount: Array.isArray(cfg.pendingSessions) ? cfg.pendingSessions.length : 0,
    sourceCount: cfg.sources.length,
    siteCount: new Set(cfg.sources.map((s) => s.domain)).size,
    origins,
    sitesGranted: granted,
    current,
    matched,
    ambiguous: picked && picked.kind === "ambiguous" ? { domain: picked.domain, options: picked.options.map((o) => ({ userMediaId: o.userMediaId, title: o.title })) } : null,
    activeTab: buildActiveTabInfo(cfg, url, tabTitle),
    libraryTitles: cfg.libraryTitles || [],
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handle = async () => {
    switch (message && message.type) {
      case "status":
        return status(Boolean(message.forceSync));
      case "sync":
        return status(true);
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
        let r;
        try {
          r = await api(cfg, "/api/extension/sources", {
            method: "POST",
            body: JSON.stringify({
              userMediaId: message.userMediaId,
              url: message.url,
              name: typeof message.name === "string" && message.name.trim() ? message.name.trim() : undefined,
            }),
          });
        } catch (err) {
          if (isNetworkError(err)) {
            await setConfig({ appOffline: true });
            throw new Error("Can't reach Media Locker. Open the app to link a new site.");
          }
          throw err;
        }
        if (!r.ok) throw new HttpError(r.status, r.body);
        const domain = hostOf(message.url);
        if (domain) {
          await setConfig({ choices: { ...cfg.choices, [domain]: message.userMediaId } });
        }
        const nextCfg = await getConfig();
        await refreshSources(nextCfg);
        return status();
      }
      case "quickAdd": {
        const cfg = await getConfig();
        if (!cfg.token) throw new Error("Not connected to Media Locker.");
        const title = typeof message.title === "string" ? message.title.trim() : "";
        if (!title) throw new Error("Enter a title before adding.");
        let r;
        try {
          r = await api(cfg, "/api/extension/quick-add", {
            method: "POST",
            body: JSON.stringify({
              title,
              mediaType: message.mediaType,
              status: message.status,
              url: typeof message.url === "string" ? message.url : undefined,
              name: typeof message.name === "string" && message.name.trim() ? message.name.trim() : undefined,
              attachSource: message.attachSource !== false,
            }),
          });
        } catch (err) {
          if (isNetworkError(err)) {
            await setConfig({ appOffline: true });
            throw new Error("Can't reach Media Locker. Open the app to quick-add a title.");
          }
          throw err;
        }
        if (!r.ok) throw new HttpError(r.status, r.body);
        const domain = typeof message.url === "string" ? hostOf(message.url) : null;
        if (domain && r.body?.sourceAttached && r.body?.media?.id) {
          await setConfig({ choices: { ...cfg.choices, [domain]: r.body.media.id } });
        }
        const nextCfg = await getConfig();
        await refreshSources(nextCfg);
        const nextStatus = await status();
        return {
          ...nextStatus,
          quickAddResult: {
            title: r.body?.media?.title || title,
            created: Boolean(r.body?.created),
            sourceAttached: Boolean(r.body?.sourceAttached),
            sourceReason: r.body?.sourceReason || null,
          },
        };
      }
      case "refresh": {
        const cfg = await getConfig();
        if (cfg.token) {
          try {
            await refreshSources(cfg);
          } catch (err) {
            if (isNetworkError(err)) {
              await setConfig({ appOffline: true, lastError: "Can't reach Media Locker. Is the app open?" });
            } else {
              await setConfig({ lastError: err.message });
            }
          }
        }
        return status(true);
      }
      case "stop":
        await endSession();
        return status();
      case "paired":
        await setConfig({ revoked: false, lastError: null, appOffline: false, sourcesFetchedAt: 0 });
        return status(true);
      case "disconnect":
        await endSession();
        await setConfig({
          token: null,
          sources: [],
          libraryTitles: [],
          choices: {},
          pendingSessions: [],
          offlineCurrent: null,
          appOffline: false,
          sourcesFetchedAt: 0,
          lastError: null,
        });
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
  schedule(true);
}

chrome.runtime.onStartup.addListener(boot);
chrome.runtime.onInstalled.addListener((details) => {
  boot();
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});
setInterval(() => schedule(), TICK_MS);
boot();
