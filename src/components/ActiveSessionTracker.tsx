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

interface Props {
  userMediaId: string;
  mediaTitle?: string;
  mediaType?: string;
  sources?: MediaSourceItem[];
  onSessionComplete?: (session: {
    id: string;
    activeSeconds: number;
    progressEnd?: number | null;
  }) => void;
}

interface QueuedPulse {
  sequenceNumber: number;
  clientNonce: string;
  timestamp: string;
  durationSeconds: number;
  isFocused: boolean;
  eventType?: "HEARTBEAT" | "PAUSE" | "RESUME" | "STOP" | "DISCARD";
}

export default function ActiveSessionTracker({
  userMediaId,
  sources = [],
  onSessionComplete,
}: Props) {
  const { showToast } = useToast();

  const [session, setSession] = useState<ActivitySessionItem | null>(null);
  const [trackingState, setTrackingState] = useState<"idle" | "active" | "paused">("idle");
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
  const [isWindowFocused, setIsWindowFocused] = useState<boolean>(true);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const queueRef = useRef<QueuedPulse[]>([]);
  const isTransmittingRef = useRef<boolean>(false);
  const sequenceCounterRef = useRef<number>(0);
  const sessionRef = useRef<ActivitySessionItem | null>(null);
  const isFocusedRef = useRef<boolean>(true);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    const handleFocus = () => {
      setIsWindowFocused(true);
      isFocusedRef.current = true;
    };
    const handleBlur = () => {
      setIsWindowFocused(false);
      isFocusedRef.current = false;
    };
    const handleVisibilityChange = () => {
      const focused = document.visibilityState === "visible";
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

  const formatTime = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const recoverNewSession = useCallback(
    async (oldSessionId: string) => {
      try {
        const data = await apiFetch<{ session: ActivitySessionItem }>("/api/sessions", {
          method: "POST",
          body: {
            userMediaId,
            sourceType: "web",
            supersededSessionId: oldSessionId,
          },
        });
        setSession(data.session);
        sequenceCounterRef.current = 0;
        setElapsedSeconds(0);
        setTrackingState("active");
      } catch (err) {
        console.error("Recover session error:", err);
      }
    },
    [userMediaId]
  );

  const processQueue = async () => {
    if (isTransmittingRef.current || queueRef.current.length === 0) {
      return;
    }

    const currentSession = sessionRef.current;
    if (!currentSession) {
      queueRef.current = [];
      return;
    }

    isTransmittingRef.current = true;
    const pulse = queueRef.current[0];

    try {
      const data = await apiFetch<{ activeSeconds?: number }>("/api/sessions/heartbeat", {
        method: "POST",
        body: {
          sessionId: currentSession.id,
          userMediaId,
          sequenceNumber: pulse.sequenceNumber,
          clientNonce: pulse.clientNonce,
          timestamp: pulse.timestamp,
          durationSeconds: pulse.durationSeconds,
          isFocused: pulse.isFocused,
          eventType: pulse.eventType ?? "HEARTBEAT",
        },
      });

      queueRef.current.shift();
      if (data.activeSeconds !== undefined) {
        setElapsedSeconds(data.activeSeconds);
      }
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          showToast("Session expired. Please log in again.", "error");
          setTrackingState("idle");
          setSession(null);
          queueRef.current = [];
        } else if (err.status === 409) {
          const errorDetails = err.details as { expectedSequence?: number } | undefined;
          if (err.code === "SEQUENCE_GAP") {
            const expectedSeq = errorDetails?.expectedSequence;
            const foundIndex = queueRef.current.findIndex(
              (p) => p.sequenceNumber === expectedSeq
            );

            if (foundIndex > 0) {
              const missingPulse = queueRef.current.splice(foundIndex, 1)[0];
              queueRef.current.unshift(missingPulse);
            } else {
              showToast(
                "Sequence gap unrecoverable; rolling into fresh session",
                "error"
              );
              await recoverNewSession(currentSession.id);
              queueRef.current = [];
            }
          } else if (err.code === "SESSION_SEALED") {
            showToast("Session was sealed due to timeout or shutdown", "info");
            setTrackingState("idle");
            setSession(null);
            queueRef.current = [];
          } else {
            queueRef.current.shift();
          }
        } else {
          console.error("Heartbeat server error:", err);
          queueRef.current.shift();
        }
      } else {
        console.warn("Heartbeat network delivery failure, will retry:", err);
      }
    } finally {
      isTransmittingRef.current = false;
      if (queueRef.current.length > 0) {
        setTimeout(processQueue, 50);
      }
    }
  };

  const enqueuePulse = (
    durationSeconds = 15,
    eventType:
      | "HEARTBEAT"
      | "PAUSE"
      | "RESUME"
      | "STOP"
      | "DISCARD" = "HEARTBEAT"
  ) => {
    sequenceCounterRef.current += 1;
    const pulse: QueuedPulse = {
      sequenceNumber: sequenceCounterRef.current,
      clientNonce:
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `client_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      timestamp: new Date().toISOString(),
      durationSeconds,
      isFocused: isFocusedRef.current,
      eventType,
    };

    queueRef.current.push(pulse);
    processQueue();
  };

  const enqueuePulseRef = useRef(enqueuePulse);
  useEffect(() => {
    enqueuePulseRef.current = enqueuePulse;
  });

  useEffect(() => {
    if (trackingState !== "active") return;

    let pulseAccumulator = 0;

    const timer = setInterval(() => {
      if (isFocusedRef.current) {
        setElapsedSeconds((prev) => prev + 1);
        pulseAccumulator += 1;
      }

      if (pulseAccumulator >= 15) {
        enqueuePulseRef.current(15, "HEARTBEAT");
        pulseAccumulator = 0;
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [trackingState]);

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

      setSession(data.session);
      sequenceCounterRef.current = 0;
      queueRef.current = [];
      setElapsedSeconds(0);
      setTrackingState("active");
      showToast("Tracking session started", "success");
    } catch (err) {
      console.error("Start session error:", err);
      showToast(getErrorMessage(err, "Failed to start tracking session"), "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePause = () => {
    enqueuePulse(0, "PAUSE");
    setTrackingState("paused");
    showToast("Session paused", "info");
  };

  const handleResume = () => {
    enqueuePulse(0, "RESUME");
    setTrackingState("active");
    showToast("Session resumed", "info");
  };

  const handleStop = async () => {
    setIsSubmitting(true);
    try {
      enqueuePulse(0, "STOP");
      const completedSecs = elapsedSeconds;
      const completedSessionId = session?.id;

      setTrackingState("idle");
      setSession(null);
      queueRef.current = [];

      showToast(
        `Session completed: ${formatTime(completedSecs)} active time recorded`,
        "success"
      );

      if (onSessionComplete && completedSessionId) {
        onSessionComplete({
          id: completedSessionId,
          activeSeconds: completedSecs,
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDiscard = async () => {
    enqueuePulse(0, "DISCARD");
    setTrackingState("idle");
    setSession(null);
    queueRef.current = [];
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
            Observed active engagement measured while window is in focus. Not proof of watching.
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
              Window unfocused (pulse paused)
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
        {trackingState === "idle" && (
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
              disabled={isSubmitting}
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
