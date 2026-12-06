/**
 * The extension's session state machine, as a pure function: given what is
 * true right now, what should be sent to Media Locker? Mirrors the server's
 * session engine (src/lib/domain/session-engine.ts):
 *
 *  - tracked tab focused and the user active      -> START / RESUME, then HEARTBEAT every 15 s
 *  - tab changed, window lost focus, idle, paused -> PAUSE (the session can resume)
 *  - paused for ~5 minutes, or a different title  -> STOP (the session is closed)
 */

export const PULSE_SECONDS = 15;
/** The server closes a session paused for 300 s; stop a little earlier ourselves. */
export const PAUSE_STOP_SECONDS = 280;

/**
 * @typedef {{ sessionId: string, userMediaId: string, sourceId: string | null, title: string,
 *             seq: number, activeSeconds: number, status: "active" | "paused", lastPulseAt: number, pausedAt: number | null }} Current
 * @typedef {{ now: number, ready: boolean, paused: boolean, trackingEnabled: boolean,
 *             focused: boolean, idleState: string, match: null | { sourceId: string, userMediaId: string, title: string } }} Observation
 * @typedef {{ type: "start", match: object } | { type: "event", event: "HEARTBEAT" | "PAUSE" | "RESUME" | "STOP", durationSeconds: number }} Action
 */

/** Seconds since the last pulse, as the server expects them (0-60, normally ~15). */
export function elapsedSeconds(current, now) {
  return Math.max(0, Math.min(60, Math.round((now - current.lastPulseAt) / 1000)));
}

/** True when the extension should be counting time right now. */
export function shouldTrack(obs) {
  return Boolean(
    obs.ready && !obs.paused && obs.trackingEnabled && obs.focused && obs.idleState === "active" && obs.match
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
    seq: current.seq + 1,
    status: nextStatus,
    activeSeconds: response && typeof response.activeSeconds === "number" ? response.activeSeconds : current.activeSeconds,
    lastPulseAt: now,
    pausedAt: nextStatus === "paused" ? (current.status === "paused" ? current.pausedAt : now) : null,
  };
}

/** State for a session the server just started (or resumed after a restart). */
export function fromStartedSession(session, match, now) {
  return {
    sessionId: session.id,
    userMediaId: match.userMediaId,
    sourceId: match.sourceId ?? null,
    title: match.title,
    seq: Number(session.lastSequenceNumber) || 0,
    activeSeconds: Number(session.activeSeconds) || 0,
    status: session.status === "paused" ? "paused" : "active",
    lastPulseAt: now,
    pausedAt: session.status === "paused" ? now : null,
  };
}
