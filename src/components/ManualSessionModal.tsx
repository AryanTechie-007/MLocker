"use client";

import React, { useState } from "react";
import { AlertCircle } from "lucide-react";
import { useToast } from "@/components/Toast";
import { Dialog } from "@/components/ui/Dialog";
import { apiFetch, getErrorMessage } from "@/lib/api-client";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  userMediaId: string;
  mediaTitle: string;
  mediaType: string;
  currentProgress?: number | null;
  onSessionCreated: () => void;
}

function toLocalISO(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export default function ManualSessionModal({
  isOpen,
  onClose,
  userMediaId,
  mediaTitle,
  mediaType,
  currentProgress = 0,
  onSessionCreated,
}: Props) {
  const { showToast } = useToast();

  const [startedAt, setStartedAt] = useState<string>(() => {
    const now = new Date();
    return toLocalISO(new Date(now.getTime() - 30 * 60 * 1000));
  });
  const [endedAt, setEndedAt] = useState<string>(() => toLocalISO(new Date()));
  const [activeMinutes, setActiveMinutes] = useState<number>(30);
  const [notes, setNotes] = useState<string>("");
  const [progressEnd, setProgressEnd] = useState<number | "">(
    currentProgress ? currentProgress + 1 : ""
  );
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Sync/reset form state during render whenever selected media item or modal open state changes
  const [prevItemId, setPrevItemId] = useState<string>(userMediaId);
  const [prevIsOpen, setPrevIsOpen] = useState<boolean>(isOpen);

  if (userMediaId !== prevItemId || (isOpen && !prevIsOpen)) {
    setPrevItemId(userMediaId);
    setPrevIsOpen(isOpen);
    const now = new Date();
    const thirtyMinsAgo = new Date(now.getTime() - 30 * 60 * 1000);
    setStartedAt(toLocalISO(thirtyMinsAgo));
    setEndedAt(toLocalISO(now));
    setActiveMinutes(30);
    setNotes("");
    setProgressEnd(currentProgress ? currentProgress + 1 : "");
    setError(null);
  } else if (!isOpen && prevIsOpen) {
    setPrevIsOpen(false);
  }

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const startDate = new Date(startedAt);
    const endDate = new Date(endedAt);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      setError("Please provide valid start and end dates/times.");
      return;
    }

    if (endDate < startDate) {
      setError("End date/time cannot be earlier than start date/time.");
      return;
    }

    const nowBuffer = Date.now() + 5 * 60 * 1000;
    if (endDate.getTime() > nowBuffer) {
      setError("Session cannot end in the future.");
      return;
    }

    const wallClockSecs = Math.floor((endDate.getTime() - startDate.getTime()) / 1000);
    const activeSecs = activeMinutes * 60;

    if (activeSecs <= 0) {
      setError("Active minutes must be greater than 0.");
      return;
    }

    if (activeSecs > wallClockSecs) {
      setError(
        `Active duration (${activeMinutes}m) cannot exceed total elapsed time (${Math.floor(
          wallClockSecs / 60
        )}m).`
      );
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch("/api/sessions", {
        method: "POST",
        body: {
          userMediaId,
          sourceType: "manual",
          startedAt: startDate.toISOString(),
          endedAt: endDate.toISOString(),
          activeSeconds: activeSecs,
          notes: notes.trim() || null,
          progressStart: currentProgress || null,
          progressEnd: progressEnd === "" ? null : Number(progressEnd),
        },
      });

      showToast("Manual session recorded", "success");
      onSessionCreated();
      onClose();
    } catch (err) {
      console.error("Record manual session error:", err);
      setError(getErrorMessage(err, "Failed to record manual session"));
    } finally {
      setSubmitting(false);
    }
  };

  const getProgressLabel = () => {
    if (mediaType === "anime" || mediaType === "tv") return "Episode Reached";
    if (mediaType === "manga" || mediaType === "novel") return "Chapter Reached";
    if (mediaType === "game") return "New Total Hours";
    return "Progress Reached";
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Log Manual Session"
      subtitle={mediaTitle}
      maxWidth="500px"
      disableClose={submitting}
    >
      <form
        onSubmit={handleSubmit}
        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
      >
        {error && (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: "var(--radius-control)",
              background: "var(--status-dropped-bg)",
              border: "1px solid var(--status-dropped-border)",
              color: "var(--status-dropped)",
              fontSize: "0.84rem",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: "12px",
          }}
        >
          <div>
            <label className="field-label">Started At</label>
            <input
              type="datetime-local"
              value={startedAt}
              onChange={(e) => setStartedAt(e.target.value)}
              required
              className="input-control"
            />
          </div>

          <div>
            <label className="field-label">Ended At</label>
            <input
              type="datetime-local"
              value={endedAt}
              onChange={(e) => setEndedAt(e.target.value)}
              required
              className="input-control"
            />
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: "12px",
          }}
        >
          <div>
            <label className="field-label">Observed Active Time (min)</label>
            <input
              type="number"
              min="1"
              max="1440"
              value={activeMinutes}
              onChange={(e) => setActiveMinutes(Number(e.target.value))}
              required
              className="input-control"
            />
          </div>

          <div>
            <label className="field-label">{getProgressLabel()} (Optional)</label>
            <input
              type="number"
              min="0"
              value={progressEnd}
              onChange={(e) =>
                setProgressEnd(e.target.value === "" ? "" : Number(e.target.value))
              }
              placeholder={currentProgress ? `Current: ${currentProgress}` : "e.g. 1"}
              className="input-control"
            />
          </div>
        </div>

        <div>
          <label className="field-label">Session Notes</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes about this session..."
            maxLength={2000}
            className="input-control"
            style={{ resize: "vertical" }}
          />
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: "10px",
            paddingTop: "14px",
            borderTop: "1px solid var(--border-subtle)",
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn-secondary btn-sm"
          >
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary btn-sm">
            {submitting ? "Saving..." : "Save Session"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
