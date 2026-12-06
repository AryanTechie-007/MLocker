"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  History,
  Trash2,
  Edit2,
  Clock,
  Calendar,
  FileText,
  Loader2,
} from "lucide-react";
import { ActivitySessionItem } from "@/lib/api/types";
import { useToast } from "@/components/Toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import { apiFetch, getErrorMessage } from "@/lib/api-client";

interface Props {
  userMediaId: string;
  mediaTitle?: string;
  refreshTrigger?: number;
}

export default function SessionHistory({
  userMediaId,
  refreshTrigger = 0,
}: Props) {
  const { showToast } = useToast();

  const [sessions, setSessions] = useState<ActivitySessionItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [serverTotalSeconds, setServerTotalSeconds] = useState<number | null>(null);
  const [sessionToDelete, setSessionToDelete] = useState<ActivitySessionItem | null>(null);

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingNotes, setEditingNotes] = useState<string>("");
  const [savingEdit, setSavingEdit] = useState<boolean>(false);

  const fetchSessions = useCallback(async () => {
    try {
      const data = await apiFetch<{ sessions: ActivitySessionItem[]; total: number; totalActiveSeconds?: number }>(
        `/api/media/${userMediaId}/sessions?limit=50`
      );
      setSessions(data.sessions || []);
      setTotalCount(data.total || 0);
      setServerTotalSeconds(data.totalActiveSeconds ?? null);
    } catch (err) {
      console.error("Fetch sessions error:", err);
      showToast(getErrorMessage(err, "Failed to load session history"), "error");
    } finally {
      setLoading(false);
    }
  }, [userMediaId, showToast]);

  useEffect(() => {
    let ignore = false;
    apiFetch<{ sessions: ActivitySessionItem[]; total: number; totalActiveSeconds?: number }>(
      `/api/media/${userMediaId}/sessions?limit=50`
    )
      .then((data) => {
        if (!ignore) {
          setSessions(data.sessions || []);
          setTotalCount(data.total || 0);
          setServerTotalSeconds(data.totalActiveSeconds ?? null);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!ignore) {
          console.error("Initial session fetch error:", err);
          showToast(getErrorMessage(err, "Failed to load session history"), "error");
          setLoading(false);
        }
      });

    return () => {
      ignore = true;
    };
  }, [userMediaId, refreshTrigger, showToast]);

  const formatDuration = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
    if (hrs > 0) return `${hrs}h`;
    if (mins > 0) return `${mins}m`;
    return `${secs}s`;
  };

  const formatDate = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "numeric",
      }).format(d);
    } catch {
      return isoString;
    }
  };

  const getStatusBadge = (session: ActivitySessionItem) => {
    if (session.isManual) {
      return <span className="badge badge-on-hold">Manual Entry</span>;
    }

    switch (session.status) {
      case "active":
        return <span className="badge badge-completed">Active</span>;
      case "paused":
        return <span className="badge badge-on-hold">Paused</span>;
      case "recovered":
        return <span className="badge badge-progress">Recovered</span>;
      case "abandoned":
        return <span className="badge badge-dropped">Discarded</span>;
      case "completed":
      default:
        return <span className="badge badge-completed">Completed</span>;
    }
  };

  const getReasonLabel = (reason: string | null) => {
    if (!reason) return null;
    switch (reason) {
      case "clean_shutdown":
        return "App Shutdown";
      case "crash_recovery":
        return "Crash Recovery";
      case "inactivity_timeout":
        return "Inactivity Timeout";
      case "active_gap":
        return "Active Gap Exceeded";
      case "max_duration":
        return "Max 12h Duration";
      case "unrecoverable_sequence_gap":
        return "Sequence Gap Rollover";
      case "manual_entry":
        return "Retroactive Entry";
      case "user_stop":
        return "Manual Stop";
      case "user_discard":
        return "Discarded";
      default:
        return reason;
    }
  };

  const handleStartEdit = (session: ActivitySessionItem) => {
    setEditingSessionId(session.id);
    setEditingNotes(session.notes || "");
  };

  const handleSaveEdit = async (sessionId: string) => {
    setSavingEdit(true);
    try {
      await apiFetch(`/api/sessions/${sessionId}`, {
        method: "PATCH",
        body: { notes: editingNotes.trim() || null },
      });

      showToast("Session notes updated", "success");
      setEditingSessionId(null);
      fetchSessions();
    } catch (err) {
      console.error("Save edit session error:", err);
      showToast(getErrorMessage(err, "Failed to update session notes"), "error");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!sessionToDelete) return;

    try {
      await apiFetch(`/api/sessions/${sessionToDelete.id}`, {
        method: "DELETE",
      });

      showToast("Session deleted", "success");
      setSessionToDelete(null);
      fetchSessions();
    } catch (err) {
      console.error("Delete session error:", err);
      showToast(getErrorMessage(err, "Failed to delete session"), "error");
    }
  };

  // Prefer the server's all-time total; the list only holds the latest 50 sessions.
  const totalActiveSeconds =
    serverTotalSeconds ??
    sessions.filter((s) => s.status !== "abandoned").reduce((acc, s) => acc + s.activeSeconds, 0);

  return (
    <div className="surface-card" style={{ padding: "20px" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          paddingBottom: "14px",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div>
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
            <History size={16} style={{ color: "var(--text-secondary)" }} />
            Session History
          </h3>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "2px" }}>
            Recorded active sessions and manual entries.
          </p>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "14px",
            fontFamily: "var(--font-mono)",
            fontSize: "0.78rem",
            color: "var(--text-secondary)",
          }}
        >
          <span>
            <strong style={{ color: "var(--text-main)" }}>
              {formatDuration(totalActiveSeconds)}
            </strong>{" "}
            observed
          </span>
          <span style={{ color: "var(--divider)" }}>·</span>
          <span>
            <strong style={{ color: "var(--text-main)" }}>{totalCount}</strong>{" "}
            {totalCount === 1 ? "session" : "sessions"}
          </span>
        </div>
      </div>

      <div style={{ marginTop: "14px" }}>
        {loading && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "32px 0",
              color: "var(--text-secondary)",
              fontSize: "0.875rem",
            }}
          >
            <Loader2 size={17} className="spinner" style={{ marginRight: "8px", color: "var(--accent)" }} />
            Loading session history...
          </div>
        )}

        {!loading && sessions.length === 0 && (
          <div style={{ textAlign: "center", padding: "28px 16px", color: "var(--text-muted)" }}>
            <Clock size={26} style={{ margin: "0 auto 8px", opacity: 0.6 }} />
            <p style={{ fontSize: "0.875rem", fontWeight: 500, color: "var(--text-secondary)" }}>
              No recorded sessions yet
            </p>
            <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "4px" }}>
              Start an active session or log a manual entry above.
            </p>
          </div>
        )}

        {!loading && sessions.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {sessions.map((s) => (
              <div
                key={s.id}
                className="surface-elevated"
                style={{ padding: "12px 14px" }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "8px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    {getStatusBadge(s)}
                    <span
                      style={{
                        fontSize: "0.875rem",
                        fontWeight: 600,
                        fontFamily: "var(--font-mono)",
                        color: "var(--text-main)",
                      }}
                    >
                      {formatDuration(s.activeSeconds)}
                    </span>
                    {s.closeReason && (
                      <span
                        style={{
                          fontSize: "0.72rem",
                          color: "var(--text-muted)",
                          background: "var(--bg-subtle)",
                          border: "1px solid var(--border-subtle)",
                          padding: "2px 6px",
                          borderRadius: "4px",
                        }}
                      >
                        {getReasonLabel(s.closeReason)}
                      </span>
                    )}
                    {s.progressEnd !== null && s.progressEnd !== undefined && (
                      <span
                        style={{
                          fontSize: "0.72rem",
                          color: "var(--accent)",
                          fontFamily: "var(--font-mono)",
                          background: "var(--accent-soft)",
                          border: "1px solid var(--accent-border)",
                          padding: "2px 6px",
                          borderRadius: "4px",
                        }}
                      >
                        #{s.progressEnd}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      fontSize: "0.78rem",
                      color: "var(--text-muted)",
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                      <Calendar size={12} />
                      {formatDate(s.startedAt)}
                    </span>

                    <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                      <button
                        type="button"
                        onClick={() => handleStartEdit(s)}
                        title="Edit session notes"
                        aria-label="Edit session notes"
                        className="btn-icon"
                        style={{ width: "26px", height: "26px" }}
                      >
                        <Edit2 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSessionToDelete(s)}
                        title="Delete session"
                        aria-label="Delete session"
                        className="btn-icon"
                        style={{ width: "26px", height: "26px", color: "var(--status-dropped)" }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>

                {editingSessionId === s.id ? (
                  <div
                    style={{
                      marginTop: "10px",
                      paddingTop: "10px",
                      borderTop: "1px solid var(--border-subtle)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <textarea
                      value={editingNotes}
                      onChange={(e) => setEditingNotes(e.target.value)}
                      placeholder="Add notes for this session..."
                      rows={2}
                      className="input-control"
                      style={{ resize: "vertical" }}
                    />
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "8px" }}>
                      <button
                        type="button"
                        onClick={() => setEditingSessionId(null)}
                        disabled={savingEdit}
                        className="btn-secondary btn-sm"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(s.id)}
                        disabled={savingEdit}
                        className="btn-primary btn-sm"
                      >
                        {savingEdit ? "Saving..." : "Save Notes"}
                      </button>
                    </div>
                  </div>
                ) : (
                  s.notes && (
                    <div
                      style={{
                        marginTop: "8px",
                        paddingTop: "8px",
                        borderTop: "1px solid var(--border-subtle)",
                        fontSize: "0.8rem",
                        color: "var(--text-secondary)",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "6px",
                      }}
                    >
                      <FileText size={12} style={{ color: "var(--text-muted)", flexShrink: 0, marginTop: "3px" }} />
                      <span>{s.notes}</span>
                    </div>
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(sessionToDelete)}
        title="Delete Session Record"
        message="Are you sure you want to delete this activity session? This action cannot be undone."
        confirmText="Delete Session"
        cancelText="Cancel"
        onConfirm={handleDeleteConfirm}
        onCancel={() => setSessionToDelete(null)}
      />
    </div>
  );
}
