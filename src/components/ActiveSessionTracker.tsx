"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Play,
  Pause,
  Square,
  Trash2,
  Clock,
  Eye,
  EyeOff,
} from "lucide-react";
import { MediaSourceItem, ActivitySessionItem } from "@/lib/api/types";
import { useToast } from "@/components/Toast";
import { apiFetch, ApiError, getErrorMessage } from "@/lib/api-client";
import { TRACKING_PREFS_EVENT, type TrackingPrefsEventDetail } from "@/lib/tracking-prefs-event";
import {
  PulseQueue,
  type PulseEventType,
  type PulseOutcome,
} from "@/lib/session-pulse-queue";
import { NOMINAL_HEARTBEAT_INTERVAL_SECONDS } from "@/lib/domain/session-engine";

interface Props {
  userMediaId: string;
  mediaTitle?: string;
  mediaType?: string;
  mediaStatus?: string;
  sources?: MediaSourceItem[];
  onSessionComplete?: (session: {
    id: string;
    activeSeconds: number;
    progressEnd?: number | null;
    /** Set when the server already added this session's time to a game's hours. */
    hoursAdded?: number;
    hoursPlayed?: number;
  }) => void;
}

const HEARTBEAT_INTERVAL_MS = NOMINAL_HEARTBEAT_INTERVAL_SECONDS * 1000;
/** Longest stretch a single timer tick may count, so a sleeping machine is never credited. */
const MAX_TICK_SECONDS = 5;
/** How long Stop waits for the server's confirmed total before finishing in the background. */
const STOP_CONFIRM_TIMEOUT_MS = 8000;
/** The heartbeat API accepts at most 60 seconds per pulse. */
const MAX_PULSE_SECONDS = 60;

function withTimeout(promise: Promise<PulseOutcome>, ms: number): Promise<PulseOutcome | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

function formatTime(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function ActiveSessionTracker({
  userMediaId,
  mediaStatus,
  sources = [],
  onSessionComplete,
}: Props) {
  const isCompletedTitle = mediaStatus === "completed";
  const { showToast } = useToast();

  const [session, setSession] = useState<ActivitySessionItem | null>(null);
  const [trackingState, setTrackingState] = useState<"idle" | "active" | "paused">("idle");
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
  const [isWindowFocused, setIsWindowFocused] = useState<boolean>(true);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  /** null while loading; false when the user turned tracking off in Settings. */
  const [trackingEnabled, setTrackingEnabled] = useState<boolean | null>(null);

  const sessionRef = useRef<ActivitySessionItem | null>(null);
  const trackingStateRef = useRef<"idle" | "active" | "paused">("idle");
  const isFocusedRef = useRef<boolean>(true);
  /** Focused seconds counted since the last pulse was queued. */
  const pendingSecondsRef = useRef<number>(0);
  const lastPulseAtRef = useRef<number>(0);
  const showToastRef = useRef(showToast);
  const queueRef = useRef<PulseQueue | null>(null);

  useEffect(() => {
    showToastRef.current = showToast;
  });

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  // Follow the "Session Tracking Enabled" switch, including changes made in
  // Settings while this page is open.
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ trackingPreferences: { enabled: boolean } }>("/api/tracking/toggle", {
      skipAuthRedirect: true,
    })
      .then((data) => {
        if (!cancelled) setTrackingEnabled(data.trackingPreferences.enabled !== false);
      })
      .catch(() => {
        // Leave it unknown: the server still refuses to start when tracking is off.
        if (!cancelled) setTrackingEnabled(true);
      });
    const onPrefs = (e: Event) => {
      const detail = (e as CustomEvent<TrackingPrefsEventDetail>).detail;
      if (detail) setTrackingEnabled(detail.enabled !== false);
    };
    window.addEventListener(TRACKING_PREFS_EVENT, onPrefs);
    return () => {
      cancelled = true;
      window.removeEventListener(TRACKING_PREFS_EVENT, onPrefs);
    };
  }, []);

  useEffect(() => {
    trackingStateRef.current = trackingState;
  }, [trackingState]);

  // One delivery queue per mounted tracker. It keeps delivering after the
  // session ends in the UI, so STOP / PAUSE / DISCARD are never thrown away.
  useEffect(() => {
    const queue = new PulseQueue({
      send: (body) =>
        apiFetch<{ activeSeconds?: number; status?: string }>("/api/sessions/heartbeat", {
          method: "POST",
          body,
          skipAuthRedirect: true,
        }),
      onSessionEnded: (sessionId, reason) => {
        if (sessionRef.current?.id !== sessionId) return;
        sessionRef.current = null;
        trackingStateRef.current = "idle";
        setSession(null);
        setTrackingState("idle");
        if (reason === "unauthorized") {
          showToastRef.current("Your login expired. Please sign in again.", "error");
        } else {
          showToastRef.current(
            "The server closed this session (no contact for over 5 minutes, or the 12-hour limit). Time up to that point was saved.",
            "info"
          );
        }
      },
    });
    queueRef.current = queue;

    const handleOnline = () => queue.retryNow();
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("online", handleOnline);
      // Leaving the page mid-session: stop it so it doesn't linger as "active".
      const current = sessionRef.current;
      if (current && trackingStateRef.current !== "idle") {
        const seconds = Math.min(MAX_PULSE_SECONDS, Math.round(pendingSecondsRef.current));
        pendingSecondsRef.current = 0;
        void queue.enqueue({
          sessionId: current.id,
          userMediaId: current.userMediaId,
          eventType: "STOP",
          durationSeconds: seconds,
          isFocused: seconds > 0,
          timestamp: new Date().toISOString(),
        });
        // The queue keeps draining after unmount; it is garbage-collected once empty.
      } else {
        queue.dispose();
      }
      queueRef.current = null;
    };
  }, []);

  // Closing the tab / window: fire a best-effort STOP that survives page unload.
  useEffect(() => {
    const handlePageHide = () => {
      const current = sessionRef.current;
      const queue = queueRef.current;
      if (!current || !queue || trackingStateRef.current === "idle") return;
      if (queue.hasPending(current.id)) return; // would arrive out of order
      if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") return;

      const seconds = Math.min(MAX_PULSE_SECONDS, Math.round(pendingSecondsRef.current));
      const body = {
        sessionId: current.id,
        userMediaId: current.userMediaId,
        sequenceNumber: queue.consumeSequence(current.id),
        clientNonce:
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `beacon_${Date.now()}`,
        timestamp: new Date().toISOString(),
        durationSeconds: seconds,
        isFocused: seconds > 0,
        eventType: "STOP",
      };
      navigator.sendBeacon(
        "/api/sessions/heartbeat",
        new Blob([JSON.stringify(body)], { type: "application/json" })
      );
      pendingSecondsRef.current = 0;
      sessionRef.current = null;
      trackingStateRef.current = "idle";
    };

    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, []);

  useEffect(() => {
    // Seed the ref only; the visible indicator updates on the next focus event
    // (a session is always started by a click, so the window is focused then).
    isFocusedRef.current =
      document.visibilityState === "visible" && document.hasFocus();

    const handleFocus = () => {
      setIsWindowFocused(true);
      isFocusedRef.current = true;
    };
    const handleBlur = () => {
      setIsWindowFocused(false);
      isFocusedRef.current = false;
    };
    const handleVisibilityChange = () => {
      const focused = document.visibilityState === "visible" && document.hasFocus();
      setIsWindowFocused(focused);
      isFocusedRef.current = focused;
    };

    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  /**
   * Queues a pulse carrying every focused second counted since the previous pulse.
   */
  const sendPulse = useCallback((eventType: PulseEventType): Promise<PulseOutcome> => {
    const current = sessionRef.current;
    const queue = queueRef.current;
    if (!current || !queue) {
      return Promise.resolve({ delivered: false, reason: "no_session" });
    }

    const isFinal = eventType !== "HEARTBEAT";
    const raw = pendingSecondsRef.current;
    const seconds = Math.min(MAX_PULSE_SECONDS, isFinal ? Math.round(raw) : Math.floor(raw));
    // Carry fractional seconds into the next heartbeat; flush everything on pause/stop.
    pendingSecondsRef.current = isFinal ? 0 : Math.max(0, raw - seconds);
    lastPulseAtRef.current = Date.now();

    return queue.enqueue({
      sessionId: current.id,
      userMediaId: current.userMediaId,
      eventType,
      durationSeconds: seconds,
      isFocused: seconds > 0,
      timestamp: new Date().toISOString(),
    });
  }, []);

  // Clock: counts focused seconds while active, and sends a pulse every 15 s of
  // wall time while active OR paused. Unfocused / paused pulses carry 0 seconds
  // but keep the session open on the server.
  useEffect(() => {
    if (trackingState === "idle") return;

    let lastTick = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const delta = Math.min(MAX_TICK_SECONDS, Math.max(0, (now - lastTick) / 1000));
      lastTick = now;

      if (trackingState === "active" && isFocusedRef.current) {
        pendingSecondsRef.current += delta;
        setElapsedSeconds((prev) => prev + delta);
      }

      if (now - lastPulseAtRef.current >= HEARTBEAT_INTERVAL_MS) {
        void sendPulse("HEARTBEAT");
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [trackingState, sendPulse]);

  const handleStart = async () => {
    setIsSubmitting(true);
    try {
      const data = await apiFetch<{ session: ActivitySessionItem }>("/api/sessions", {
        method: "POST",
        body: {
          userMediaId,
          sourceId: selectedSourceId || null,
          sourceType: "web",
        },
      });

      queueRef.current?.startSession(data.session.id, data.session.lastSequenceNumber ?? 0);
      sessionRef.current = data.session;
      trackingStateRef.current = "active";
      pendingSecondsRef.current = 0;
      lastPulseAtRef.current = Date.now();
      setSession(data.session);
      setElapsedSeconds(0);
      setTrackingState("active");
      showToast("Tracking session started", "success");
    } catch (err) {
      if (err instanceof ApiError && err.code === "TRACKING_DISABLED") {
        setTrackingEnabled(false);
        showToast("Session tracking is turned off in Settings.", "info");
        return;
      }
      if (err instanceof ApiError && err.code === "TITLE_COMPLETED") {
        showToast("Completed titles are not tracked. Change the status first.", "info");
        return;
      }
      console.error("Start session error:", err);
      showToast(getErrorMessage(err, "Failed to start tracking session"), "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePause = () => {
    void sendPulse("PAUSE");
    trackingStateRef.current = "paused";
    setTrackingState("paused");
    showToast("Session paused", "info");
  };

  const handleResume = () => {
    void sendPulse("RESUME");
    trackingStateRef.current = "active";
    setTrackingState("active");
    showToast("Session resumed", "info");
  };

  const endLocally = () => {
    sessionRef.current = null;
    trackingStateRef.current = "idle";
    setSession(null);
    setTrackingState("idle");
  };

  const handleStop = async () => {
    const completedSession = sessionRef.current;
    if (!completedSession) return;

    setIsSubmitting(true);
    const localSeconds = Math.floor(elapsedSeconds);
    const stopPromise = sendPulse("STOP");
    endLocally();

    try {
      const outcome = await withTimeout(stopPromise, STOP_CONFIRM_TIMEOUT_MS);

      if (outcome === null) {
        showToast(
          "Couldn't reach the app server yet. The session will be saved when the connection returns.",
          "info"
        );
        return;
      }
      if (!outcome.delivered) {
        showToast("This session had already been closed by the server.", "info");
        return;
      }

      const savedSeconds = outcome.activeSeconds ?? localSeconds;
      showToast(
        `Session completed: ${formatTime(savedSeconds)} active time recorded`,
        "success"
      );
      onSessionComplete?.({
        id: completedSession.id,
        activeSeconds: savedSeconds,
        hoursAdded: outcome.hoursAdded,
        hoursPlayed: outcome.hoursPlayed,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDiscard = () => {
    if (!sessionRef.current) return;
    void sendPulse("DISCARD");
    endLocally();
    setElapsedSeconds(0);
    showToast("Session discarded without recording time", "info");
  };

  return (
    <div className="surface-card" style={{ padding: "20px" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "16px",
          marginBottom: "14px",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <h3
              style={{
                fontSize: "1rem",
                fontWeight: 600,
                color: "var(--text-main)",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <Clock size={16} style={{ color: "var(--accent)" }} />
              Observed Active Time Tracker
            </h3>

            {trackingState === "active" && (
              <span className="badge badge-completed">Tracking</span>
            )}
            {trackingState === "paused" && (
              <span className="badge badge-on-hold">Paused</span>
            )}
            {trackingState === "idle" && (
              <span className="badge badge-plan">Idle</span>
            )}
          </div>

          <p
            style={{
              fontSize: "0.8rem",
              color: "var(--text-secondary)",
              marginTop: "4px",
            }}
          >
            Observed active engagement measured while this window is in focus. Not proof of watching.
          </p>
        </div>

        <div style={{ textAlign: "right" }}>
          <div
            style={{
              fontSize: "1.75rem",
              fontFamily: "var(--font-mono)",
              fontWeight: 600,
              color: "var(--text-main)",
              letterSpacing: "0.04em",
            }}
          >
            {formatTime(elapsedSeconds)}
          </div>
          {trackingState === "active" && !isWindowFocused && (
            <div
              style={{
                fontSize: "0.75rem",
                color: "var(--status-on-hold)",
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: "4px",
                marginTop: "2px",
              }}
            >
              <EyeOff size={12} />
              Window not focused: time not counted, session stays open
            </div>
          )}
          {trackingState === "active" && isWindowFocused && (
            <div
              style={{
                fontSize: "0.75rem",
                color: "var(--status-completed)",
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: "4px",
                marginTop: "2px",
              }}
            >
              <Eye size={12} />
              Active window focused
            </div>
          )}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          paddingTop: "14px",
          borderTop: "1px solid var(--border-subtle)",
        }}
      >
        {trackingState === "idle" && isCompletedTitle && (
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", margin: 0 }}>
            This title is marked Completed and is not automatically tracked. Change its status to resume tracking, or use Log Manual Session.
          </p>
        )}

        {trackingState === "idle" && !isCompletedTitle && trackingEnabled === false && (
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", margin: 0 }}>
            Session tracking is turned off. Turn it on in Settings, or use Log Manual Session.
          </p>
        )}

        {trackingState === "idle" && !isCompletedTitle && trackingEnabled !== false && (
          <>
            {sources.length > 0 && (
              <select
                value={selectedSourceId}
                onChange={(e) => setSelectedSourceId(e.target.value)}
                className="select-control"
                style={{ maxWidth: "320px" }}
              >
                <option value="">No external source (General session)</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.normalizedDomain})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleStart}
              disabled={isSubmitting || trackingEnabled === null}
              className="btn-primary btn-sm"
            >
              <Play size={13} fill="currentColor" />
              Start Session
            </button>
          </>
        )}

        {trackingState === "active" && (
          <>
            <button
              type="button"
              onClick={handlePause}
              disabled={isSubmitting}
              className="btn-secondary btn-sm"
            >
              <Pause size={13} />
              Pause
            </button>
            <button
              type="button"
              onClick={handleStop}
              disabled={isSubmitting}
              className="btn-primary btn-sm"
            >
              <Square size={13} fill="currentColor" />
              Stop &amp; Save
            </button>
            <button
              type="button"
              onClick={handleDiscard}
              disabled={isSubmitting}
              className="btn-danger btn-sm"
              style={{ marginLeft: "auto" }}
            >
              <Trash2 size={13} />
              Discard
            </button>
          </>
        )}

        {trackingState === "paused" && (
          <>
            <button
              type="button"
              onClick={handleResume}
              disabled={isSubmitting}
              className="btn-primary btn-sm"
            >
              <Play size={13} fill="currentColor" />
              Resume
            </button>
            <button
              type="button"
              onClick={handleStop}
              disabled={isSubmitting}
              className="btn-secondary btn-sm"
            >
              <Square size={13} />
              Stop &amp; Save
            </button>
            <button
              type="button"
              onClick={handleDiscard}
              disabled={isSubmitting}
              className="btn-danger btn-sm"
              style={{ marginLeft: "auto" }}
            >
              <Trash2 size={13} />
              Discard
            </button>
          </>
        )}
      </div>
    </div>
  );
}
