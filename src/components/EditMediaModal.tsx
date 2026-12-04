"use client";

import { useState } from "react";
import { Save, Trash2, Loader2 } from "lucide-react";
import Image from "next/image";
import { useToast } from "@/components/Toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { UserMediaItem } from "@/lib/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { getMediaTypeLabel } from "@/lib/media-display";

interface EditMediaModalProps {
  item: UserMediaItem | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated: () => void;
  onDeleted?: () => void;
}

export default function EditMediaModal({
  item,
  isOpen,
  onClose,
  onUpdated,
  onDeleted,
}: EditMediaModalProps) {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  const [status, setStatus] = useState<string>(item?.status || "plan_to_consume");
  const [rating, setRating] = useState<number | "">(
    item?.rating !== null && item?.rating !== undefined ? item.rating : ""
  );
  const [review, setReview] = useState(item?.review || "");
  const [watchedEpisodes, setWatchedEpisodes] = useState(
    item?.watchedEpisodes !== null && item?.watchedEpisodes !== undefined
      ? String(item.watchedEpisodes)
      : ""
  );
  const [readChapters, setReadChapters] = useState(
    item?.readChapters !== null && item?.readChapters !== undefined
      ? String(item.readChapters)
      : ""
  );
  const [hoursPlayed, setHoursPlayed] = useState(
    item?.hoursPlayed !== null && item?.hoursPlayed !== undefined
      ? String(item.hoursPlayed)
      : ""
  );

  // Reset/sync form state during render whenever selected item changes
  const [prevItemId, setPrevItemId] = useState<string | null>(item?.id || null);
  if (item && item.id !== prevItemId) {
    setPrevItemId(item.id);
    setStatus(item.status || "plan_to_consume");
    setRating(
      item.rating !== null && item.rating !== undefined ? item.rating : ""
    );
    setReview(item.review || "");
    setWatchedEpisodes(
      item.watchedEpisodes !== null && item.watchedEpisodes !== undefined
        ? String(item.watchedEpisodes)
        : ""
    );
    setReadChapters(
      item.readChapters !== null && item.readChapters !== undefined
        ? String(item.readChapters)
        : ""
    );
    setHoursPlayed(
      item.hoursPlayed !== null && item.hoursPlayed !== undefined
        ? String(item.hoursPlayed)
        : ""
    );
  }

  if (!isOpen || !item) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload: Record<string, unknown> = {
        status,
        rating: rating !== "" ? Number(rating) : null,
        review: review.trim() || null,
      };

      if (watchedEpisodes !== "")
        payload.watchedEpisodes = parseInt(watchedEpisodes, 10);
      if (readChapters !== "") payload.readChapters = parseInt(readChapters, 10);
      if (hoursPlayed !== "") payload.hoursPlayed = parseFloat(hoursPlayed);

      await apiFetch(`/api/media/${item.id}`, {
        method: "PATCH",
        body: payload,
      });

      showToast(`Updated "${item.title}"`, "success");
      onUpdated();
      onClose();
    } catch (err) {
      console.error("Update media error:", err);
      showToast(getErrorMessage(err, "Failed to update media item"), "error");
    } finally {
      setLoading(false);
    }
  };

  const executeDelete = async () => {
    setDeleting(true);
    try {
      await apiFetch(`/api/media/${item.id}`, {
        method: "DELETE",
      });
      showToast(`Removed "${item.title}" from your library`, "info");
      if (onDeleted) onDeleted();
      else onUpdated();
      setIsConfirmOpen(false);
      onClose();
    } catch (err) {
      console.error("Delete media error:", err);
      showToast(getErrorMessage(err, "Failed to remove media item"), "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Dialog
        isOpen={isOpen}
        onClose={onClose}
        title={item.title}
        subtitle={`${getMediaTypeLabel(item.mediaType)}${item.year ? ` · ${item.year}` : ""}`}
        maxWidth="520px"
        disableClose={loading || deleting}
      >
        {item.posterUrl && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              marginBottom: "16px",
              padding: "10px",
              borderRadius: "var(--radius-control)",
              background: "var(--bg-subtle)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div
              style={{
                position: "relative",
                width: "46px",
                aspectRatio: "2 / 3",
                borderRadius: "4px",
                overflow: "hidden",
                flexShrink: 0,
              }}
            >
              <Image
                src={item.posterUrl}
                alt={item.title}
                fill
                sizes="46px"
                style={{ objectFit: "cover" }}
              />
            </div>
            <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
              Update tracking status, score, progress, or notes.
            </div>
          </div>
        )}

        <form
          onSubmit={handleSave}
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <div>
              <label className="field-label">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="select-control"
              >
                <option value="in_progress">
                  {item.mediaType === "game"
                    ? "Playing"
                    : item.mediaType === "manga" || item.mediaType === "novel"
                    ? "Reading"
                    : "Watching"}
                </option>
                <option value="completed">Completed</option>
                <option value="plan_to_consume">
                  {item.mediaType === "game"
                    ? "Plan to Play"
                    : item.mediaType === "manga" || item.mediaType === "novel"
                    ? "Plan to Read"
                    : "Plan to Watch"}
                </option>
                <option value="on_hold">On Hold</option>
                <option value="dropped">Dropped</option>
              </select>
            </div>

            <div>
              <label className="field-label">Rating (1–10)</label>
              <input
                type="number"
                min="1"
                max="10"
                step="0.1"
                placeholder="Unrated"
                value={rating}
                onChange={(e) =>
                  setRating(e.target.value === "" ? "" : Number(e.target.value))
                }
                className="input-control"
              />
            </div>
          </div>

          {item.mediaType === "game" && (
            <div>
              <label className="field-label">Hours Played</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={hoursPlayed}
                onChange={(e) => setHoursPlayed(e.target.value)}
                className="input-control"
              />
            </div>
          )}

          {(item.mediaType === "anime" || item.mediaType === "tv") && (
            <div>
              <label className="field-label">
                Episodes Watched {item.totalEpisodes ? `/ ${item.totalEpisodes}` : ""}
              </label>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="number"
                  min="0"
                  max={item.totalEpisodes || undefined}
                  value={watchedEpisodes}
                  onChange={(e) => setWatchedEpisodes(e.target.value)}
                  className="input-control"
                />
                <button
                  type="button"
                  onClick={() =>
                    setWatchedEpisodes(
                      String((parseInt(watchedEpisodes || "0", 10) || 0) + 1)
                    )
                  }
                  className="btn-secondary"
                >
                  +1 Ep
                </button>
              </div>
            </div>
          )}

          {(item.mediaType === "manga" || item.mediaType === "novel") && (
            <div>
              <label className="field-label">
                Chapters Read {item.totalChapters ? `/ ${item.totalChapters}` : ""}
              </label>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="number"
                  min="0"
                  max={item.totalChapters || undefined}
                  value={readChapters}
                  onChange={(e) => setReadChapters(e.target.value)}
                  className="input-control"
                />
                <button
                  type="button"
                  onClick={() =>
                    setReadChapters(
                      String((parseInt(readChapters || "0", 10) || 0) + 1)
                    )
                  }
                  className="btn-secondary"
                >
                  +1 Ch
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="field-label">Notes &amp; Review</label>
            <textarea
              rows={3}
              value={review}
              onChange={(e) => setReview(e.target.value)}
              className="input-control"
              style={{ resize: "vertical" }}
            />
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: "6px",
              paddingTop: "14px",
              borderTop: "1px solid var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() => setIsConfirmOpen(true)}
              disabled={deleting}
              className="btn-danger btn-sm"
            >
              <Trash2 size={14} />
              {deleting ? "Removing..." : "Remove"}
            </button>

            <div style={{ display: "flex", gap: "10px" }}>
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary btn-sm"
                disabled={loading}
              >
                Cancel
              </button>
              <button type="submit" disabled={loading} className="btn-primary btn-sm">
                {loading ? <Loader2 size={14} className="spinner" /> : <Save size={14} />}
                {loading ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        title={`Remove "${item.title}"?`}
        message="This removes the title and its associated session logs from your library. This action cannot be undone."
        confirmText={deleting ? "Removing..." : "Remove Title"}
        cancelText="Cancel"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={executeDelete}
        onCancel={() => setIsConfirmOpen(false)}
      />
    </>
  );
}
