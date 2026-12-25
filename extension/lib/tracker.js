/**
 * The extension's session state machine, as a pure function: given what is
 * true right now, what should be sent to Media Locker? Mirrors the server's
 * session engine (src/lib/domain/session-engine.ts):
 *
 *  - tracked tab focused (even with no mouse/keyboard movement) -> START / RESUME, then HEARTBEAT every 15 s
 *  - tab changed, window lost focus, screen locked, paused      -> PAUSE (the session can resume)
 *  - paused for ~5 minutes, or a different title                -> STOP (the session is closed)
 *
 * When Media Locker is unreachable (closed), the offline state helper mirrors
 * the exact same rules locally (45 s active gap cutoff, 17 s max credit per
 * pulse, 300 s abandon cutoff, 12 h max duration) so sessions buffer safely and
 * sync once the app opens.
 */

export const PULSE_SECONDS = 15;
/** The server closes a session paused for 300 s; stop a little earlier ourselves. */
export const PAUSE_STOP_SECONDS = 280;
export const MAX_ACTIVE_GAP_SECONDS = 45;
export const ACTIVE_ABANDON_TIMEOUT_SECONDS = 300;
export const MAX_SINGLE_PULSE_CREDIT_SECONDS = 17;
export const MAX_SESSION_DURATION_SECONDS = 43200;
export const MAX_PENDING_SESSIONS = 200;

/**
 * @typedef {{ sessionId: string | null, clientSessionId?: string, offline?: boolean, startedAt?: number,
 *             userMediaId: string, sourceId: string | null, title: string,
 *             seq: number, activeSeconds: number, status: "active" | "paused", lastPulseAt: number, pausedAt: number | null }} Current
 * @typedef {{ now: number, ready: boolean, paused: boolean, trackingEnabled: boolean,
 *             focused: boolean, idleState: string, match: null | { sourceId: string, userMediaId: string, title: string } }} Observation
 * @typedef {{ type: "start", match: object } | { type: "event", event: "HEARTBEAT" | "PAUSE" | "RESUME" | "STOP", durationSeconds: number }} Action
 * @typedef {{ clientSessionId: string, userMediaId: string, sourceId: string | null, title: string,
 *             startedAt: string, endedAt: string, activeSeconds: number, status: "completed",
 *             closeReason: "user_stop" | "inactivity_timeout" | "max_duration" }} PendingOfflineSession
 */

/** Seconds since the last pulse, as the server expects them (0-60, normally ~15). */
export function elapsedSeconds(current, now) {
  return Math.max(0, Math.min(60, Math.round((now - current.lastPulseAt) / 1000)));
}

/**
 * True when the extension should be counting time right now.
 * As long as the registered tab is active & focused (and the screen is not
 * locked), logging continues even without mouse or keyboard input — so watching
 * a movie or show on Netflix logs accurately.
 */
export function shouldTrack(obs) {
  return Boolean(
    obs.ready && !obs.paused && obs.trackingEnabled && obs.focused && obs.idleState !== "locked" && obs.match
  );
}

/**
 * @param {Current | null} current
 * @param {Observation} obs
 * @returns {Action[]} in order
 */
export function decide(current, obs) {
  const now = obs.now;
  if (shouldTrack(obs)) {
    const match = obs.match;
    if (!current) return [{ type: "start", match }];

    const sameTitle = current.userMediaId === match.userMediaId && current.sourceId === match.sourceId;
    if (!sameTitle) {
      return [stop(current, now), { type: "start", match }];
    }
    if (current.status === "paused") {
      if (current.pausedAt !== null && now - current.pausedAt > PAUSE_STOP_SECONDS * 1000) {
        return [stop(current, now), { type: "start", match }];
      }
      return [{ type: "event", event: "RESUME", durationSeconds: 0 }];
    }
    if (now - current.lastPulseAt >= PULSE_SECONDS * 1000) {
      return [{ type: "event", event: "HEARTBEAT", durationSeconds: elapsedSeconds(current, now) }];
    }
    return [];
  }

  if (!current) return [];
  if (current.status === "active") {
    return [{ type: "event", event: "PAUSE", durationSeconds: elapsedSeconds(current, now) }];
  }
  if (current.pausedAt !== null && now - current.pausedAt > PAUSE_STOP_SECONDS * 1000) {
    return [stop(current, now)];
  }
  return [];
}

function stop(current, now) {
  return {
    type: "event",
    event: "STOP",
    durationSeconds: current.status === "active" ? elapsedSeconds(current, now) : 0,
  };
}

/** State after the server accepted an event. Null once the session is closed. */
export function afterEvent(current, event, response, now) {
  const status = response && typeof response.status === "string" ? response.status : null;
  if (event === "STOP" || (status && status !== "active" && status !== "paused")) return null;
  const nextStatus = status ?? (event === "PAUSE" ? "paused" : "active");
  return {
    ...current,
    offline: false,
    seq: current.seq + 1,
    status: nextStatus,
    activeSeconds: response && typeof response.activeSeconds === "number" ? response.activeSeconds : current.activeSeconds,
    lastPulseAt: now,
    pausedAt: nextStatus === "paused" ? (current.status === "paused" ? current.pausedAt : now) : null,
  };
}

/** State for a session the server just started (or resumed after a restart). */
export function fromStartedSession(session, match, now) {
  const startedAtMs = session.startedAt ? new Date(session.startedAt).getTime() : now;
  return {
    offline: false,
    sessionId: session.id,
    userMediaId: match.userMediaId,
    sourceId: match.sourceId ?? null,
    title: match.title,
    seq: Number(session.lastSequenceNumber) || 0,
    activeSeconds: Number(session.activeSeconds) || 0,
    status: session.status === "paused" ? "paused" : "active",
    startedAt: Number.isFinite(startedAtMs) ? startedAtMs : now,
    lastPulseAt: now,
    pausedAt: session.status === "paused" ? now : null,
  };
}

/**
 * Creates a local offline-buffered session when Media Locker is unreachable.
 * @param {{ userMediaId: string, sourceId?: string | null, title: string }} match
 * @param {number} now
 * @param {number} [initialSeconds]
 * @param {string} [clientSessionId]
 * @param {"active" | "paused"} [status]
 * @returns {Current}
 */
export function createOfflineSession(match, now, initialSeconds = 0, clientSessionId = "", status = "active") {
  const clampedSeconds = Math.max(0, Math.min(MAX_SESSION_DURATION_SECONDS, Math.floor(initialSeconds)));
  const startMs = now - clampedSeconds * 1000;
  return {
    offline: true,
    clientSessionId,
    sessionId: null,
    userMediaId: match.userMediaId,
    sourceId: match.sourceId ?? null,
    title: match.title,
    seq: 0,
    activeSeconds: clampedSeconds,
    status: status === "paused" ? "paused" : "active",
    startedAt: startMs,
    lastPulseAt: now,
    pausedAt: status === "paused" ? now : null,
  };
}

/** Credits active seconds using the same gap and per-pulse caps as the server engine. */
export function offlinePulseCredit(current, now) {
  if (!current || current.status !== "active") return 0;
  const elapsedSec = (now - current.lastPulseAt) / 1000;
  if (elapsedSec < 0 || elapsedSec > MAX_ACTIVE_GAP_SECONDS) return 0;
  const credit = Math.min(Math.round(elapsedSec), MAX_SINGLE_PULSE_CREDIT_SECONDS);
  const remaining = Math.max(0, MAX_SESSION_DURATION_SECONDS - (current.activeSeconds || 0));
  return Math.max(0, Math.min(credit, remaining));
}

/** Builds a finalized payload suitable for POST /api/sessions/offline (or null if 0s). */
export function finalizeOfflineSession(current, endAtMs, closeReason = "user_stop") {
  if (!current || !current.activeSeconds || current.activeSeconds < 1) return null;
  const startedAtMs = typeof current.startedAt === "number" ? current.startedAt : endAtMs - current.activeSeconds * 1000;
  const safeEndMs = Math.max(endAtMs, startedAtMs + current.activeSeconds * 1000);
  return {
    clientSessionId: current.clientSessionId,
    userMediaId: current.userMediaId,
    sourceId: current.sourceId ?? null,
    title: current.title,
    startedAt: new Date(startedAtMs).toISOString(),
    endedAt: new Date(safeEndMs).toISOString(),
    activeSeconds: current.activeSeconds,
    status: "completed",
    closeReason,
  };
}

/**
 * Closes an offline session if it sat un-ticked past the server's abandon/pause
 * timeout (e.g. browser was closed or computer slept) without pausing an
 * otherwise active session.
 */
export function expireStaleOfflineSession(current, now) {
  if (!current) return { current: null, finalized: null };
  if (
    current.status === "active" &&
    (now - current.lastPulseAt) / 1000 > ACTIVE_ABANDON_TIMEOUT_SECONDS
  ) {
    return {
      current: null,
      finalized: finalizeOfflineSession(current, current.lastPulseAt, "inactivity_timeout"),
    };
  }
  if (
    current.status === "paused" &&
    current.pausedAt !== null &&
    now - current.pausedAt > PAUSE_STOP_SECONDS * 1000
  ) {
    return {
      current: null,
      finalized: finalizeOfflineSession(current, current.pausedAt, "inactivity_timeout"),
    };
  }
  return { current, finalized: null };
}

/**
 * Advances an offline-buffered session purely according to the current observation.
 * Handles laptop sleep / service-worker suspension (> 300 s active gap or > 280 s pause)
 * and enforces the 12-hour max session duration.
 *
 * @param {Current | null} current
 * @param {Observation} obs
 * @param {() => string} makeId
 * @returns {{ current: Current | null, finalized: PendingOfflineSession[] }}
 */
export function stepOffline(current, obs, makeId) {
  const now = obs.now;
  /** @type {PendingOfflineSession[]} */
  const finalized = [];
  let state = current;

  if (
    state &&
    state.status === "active" &&
    (now - state.lastPulseAt) / 1000 > ACTIVE_ABANDON_TIMEOUT_SECONDS
  ) {
    const sealed = finalizeOfflineSession(state, state.lastPulseAt, "inactivity_timeout");
    if (sealed) finalized.push(sealed);
    state = null;
  }

  const actions = decide(state, obs);
  for (const action of actions) {
    if (action.type === "start") {
      state = createOfflineSession(action.match, now, 0, makeId(), "active");
      continue;
    }
    if (!state) continue;

    if (action.event === "HEARTBEAT") {
      const credit = offlinePulseCredit(state, now);
      const nextActive = state.activeSeconds + credit;
      state = {
        ...state,
        activeSeconds: nextActive,
        lastPulseAt: now,
      };
      if (nextActive >= MAX_SESSION_DURATION_SECONDS) {
        const sealed = finalizeOfflineSession(state, now, "max_duration");
        if (sealed) finalized.push(sealed);
        state = null;
      }
      continue;
    }

    if (action.event === "PAUSE") {
      const credit = offlinePulseCredit(state, now);
      state = {
        ...state,
        status: "paused",
        activeSeconds: state.activeSeconds + credit,
        lastPulseAt: now,
        pausedAt: now,
      };
      continue;
    }

    if (action.event === "RESUME") {
      state = {
        ...state,
        status: "active",
        lastPulseAt: now,
        pausedAt: null,
      };
      continue;
    }

    if (action.event === "STOP") {
      const wasPausedTimeout =
        state.status === "paused" &&
        state.pausedAt !== null &&
        now - state.pausedAt > PAUSE_STOP_SECONDS * 1000;
      const credit = state.status === "active" ? offlinePulseCredit(state, now) : 0;
      const endMs = state.status === "active" ? now : (state.pausedAt ?? state.lastPulseAt);
      const updated = {
        ...state,
        activeSeconds: state.activeSeconds + credit,
      };
      const sealed = finalizeOfflineSession(
        updated,
        endMs,
        wasPausedTimeout ? "inactivity_timeout" : "user_stop"
      );
      if (sealed) finalized.push(sealed);
      state = null;
    }
  }

  return { current: state, finalized };
}
