"use client";

import { useState } from "react";
import { Plus, Loader2 } from "lucide-react";
import Image from "next/image";
import { useToast } from "@/components/Toast";
import WatchProviderBadge from "@/components/WatchProviderBadge";
import { Dialog } from "@/components/ui/Dialog";
import { MediaSearchResult } from "@/lib/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";

interface AddMediaModalProps {
  isOpen: boolean;
  onClose: () => void;
  mediaItem?: Partial<MediaSearchResult>;
  onSuccess?: () => void;
  defaultType?: string;
}

export default function AddMediaModal({
  isOpen,
  onClose,
  mediaItem,
  onSuccess,
  defaultType = "movie",
}: AddMediaModalProps) {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);

  const resolveInitialType = (type?: string) => {
    if (!type) return "movie";
    return type === "book" ? "novel" : type;
  };

  // Form State
  const [mediaType, setMediaType] = useState(
    resolveInitialType(mediaItem?.mediaType || defaultType)
  );
  const [title, setTitle] = useState(mediaItem?.title || "");
  const [posterUrl, setPosterUrl] = useState(mediaItem?.posterUrl || "");
  const [year, setYear] = useState(mediaItem?.year ? String(mediaItem.year) : "");
  const [manualGenres, setManualGenres] = useState("");
  const [status, setStatus] = useState("plan_to_consume");
  const [rating, setRating] = useState<number | "">("");
  const [review, setReview] = useState("");
  const [watchedEpisodes, setWatchedEpisodes] = useState("");
  const [totalEpisodes, setTotalEpisodes] = useState(
    mediaItem?.totalEpisodes ? String(mediaItem.totalEpisodes) : ""
  );
  const [readChapters, setReadChapters] = useState("");
  const [totalChapters, setTotalChapters] = useState(
    mediaItem?.totalChapters ? String(mediaItem.totalChapters) : ""
  );
  const [hoursPlayed, setHoursPlayed] = useState("");

  // Reset form during render when modal opens or selected item changes
  const [prevKey, setPrevKey] = useState<string>("");
  const currentKey = `${mediaItem?.externalId || mediaItem?.title || "manual"}-${isOpen}`;
  if (isOpen && currentKey !== prevKey) {
    setPrevKey(currentKey);
    setMediaType(resolveInitialType(mediaItem?.mediaType || defaultType));
    setTitle(mediaItem?.title || "");
    setPosterUrl(mediaItem?.posterUrl || "");
    setYear(mediaItem?.year ? String(mediaItem.year) : "");
    setManualGenres("");
    setStatus("plan_to_consume");
    setRating("");
    setReview("");
    setWatchedEpisodes("");
    setTotalEpisodes(mediaItem?.totalEpisodes ? String(mediaItem.totalEpisodes) : "");
    setReadChapters("");
    setTotalChapters(mediaItem?.totalChapters ? String(mediaItem.totalChapters) : "");
    setHoursPlayed("");
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    setLoading(true);
    try {
      const parsedGenres = mediaItem?.genres?.length
        ? mediaItem.genres
        : manualGenres
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean);

      const payload = {
        mediaType: resolveInitialType(mediaType),
        externalId: mediaItem?.externalId || null,
        externalSource: mediaItem?.externalSource || "manual",
        title: title.trim(),
        posterUrl: posterUrl.trim() || null,
        year: year ? parseInt(year, 10) : null,
        genres: parsedGenres,
        overview: mediaItem?.overview || "",
        status,
        rating: rating !== "" ? Number(rating) : null,
        review: review.trim() || null,
        tags: mediaItem?.watchProviders?.length
          ? mediaItem.watchProviders.map((p) => p.name)
          : null,
        watchedEpisodes: watchedEpisodes ? parseInt(watchedEpisodes, 10) : 0,
        totalEpisodes: totalEpisodes ? parseInt(totalEpisodes, 10) : null,
        readChapters: readChapters ? parseInt(readChapters, 10) : 0,
        totalChapters: totalChapters ? parseInt(totalChapters, 10) : null,
        hoursPlayed: hoursPlayed ? parseFloat(hoursPlayed) : 0,
      };

      await apiFetch("/api/media", {
        method: "POST",
        body: payload,
      });

      showToast(`Added "${title.trim()}" to your library`, "success");
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      console.error("Add media error:", err);
      showToast(getErrorMessage(err, "Failed to add media item"), "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={mediaItem ? "Add to Library" : "Add Media"}
      subtitle={
        mediaItem
          ? "Set initial tracking status and personal rating."
          : "Create a manual entry for any movie, series, anime, manga, game, or book."
      }
      maxWidth="540px"
      disableClose={loading}
    >
      {/* Media Preview if prefilled from search */}
      {mediaItem && (
        <div
          style={{
            display: "flex",
            gap: "14px",
            padding: "12px",
            background: "var(--bg-subtle)",
            borderRadius: "var(--radius-control)",
            marginBottom: "18px",
            border: "1px solid var(--border-subtle)",
          }}
        >
          {mediaItem.posterUrl && (
            <div
              style={{
                position: "relative",
                width: "54px",
                aspectRatio: "2 / 3",
                flexShrink: 0,
                borderRadius: "4px",
                overflow: "hidden",
                background: "var(--bg-main)",
              }}
            >
              <Image
                src={mediaItem.posterUrl}
                alt={mediaItem.title || "Poster"}
                fill
                sizes="54px"
                style={{ objectFit: "cover" }}
              />
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", minWidth: 0 }}>
            <span
              style={{
                fontWeight: 600,
                fontSize: "0.95rem",
                color: "var(--text-main)",
              }}
            >
              {mediaItem.title}
            </span>
            <span
              style={{
                fontSize: "0.78rem",
                color: "var(--text-secondary)",
                textTransform: "capitalize",
                marginTop: "2px",
              }}
            >
              {mediaItem.mediaType === "novel" ? "Book" : mediaItem.mediaType}
              {mediaItem.year ? ` · ${mediaItem.year}` : ""}
              {mediaItem.externalRating ? ` · ★ ${mediaItem.externalRating}` : ""}
            </span>
            {mediaItem.watchProviders && mediaItem.watchProviders.length > 0 && (
              <div style={{ marginTop: "6px" }}>
                <WatchProviderBadge
                  providers={mediaItem.watchProviders}
                  compact
                  title={mediaItem.title}
                  showQuickSearch={false}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
      >
        {!mediaItem && (
          <>
            <div>
              <label className="field-label">Category</label>
              <select
                value={mediaType}
                onChange={(e) => setMediaType(resolveInitialType(e.target.value))}
                className="select-control"
              >
                <option value="movie">Movie</option>
                <option value="tv">TV Series</option>
                <option value="anime">Anime (Crunchyroll, TV, Movie)</option>
                <option value="manga">Manga</option>
                <option value="game">Video Game (PC, Steam, Epic)</option>
                <option value="novel">Novels & Books</option>
              </select>
            </div>

            <div>
              <label className="field-label">Title *</label>
              <input
                type="text"
                required
                placeholder="e.g. Elden Ring, Dune, Attack on Titan"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="input-control"
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "12px" }}>
              <div>
                <label className="field-label">Poster URL (Optional)</label>
                <input
                  type="url"
                  placeholder="https://..."
                  value={posterUrl}
                  onChange={(e) => setPosterUrl(e.target.value)}
                  className="input-control"
                />
              </div>
              <div>
                <label className="field-label">Year</label>
                <input
                  type="number"
                  placeholder="2024"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="input-control"
                />
              </div>
            </div>

            <div>
              <label className="field-label">Genres (Comma-separated)</label>
              <input
                type="text"
                placeholder="e.g. Action, Drama, Sci-Fi"
                value={manualGenres}
                onChange={(e) => setManualGenres(e.target.value)}
                className="input-control"
              />
            </div>
          </>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <div>
            <label className="field-label">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="select-control"
            >
              <option value="plan_to_consume">Planned</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="on_hold">On Hold</option>
              <option value="dropped">Dropped</option>
            </select>
          </div>

          <div>
            <label className="field-label">Personal Rating (1–10)</label>
            <input
              type="number"
              min="1"
              max="10"
              step="0.1"
              placeholder="Optional"
              value={rating}
              onChange={(e) =>
                setRating(e.target.value === "" ? "" : Number(e.target.value))
              }
              className="input-control"
            />
          </div>
        </div>

        {mediaType === "game" && (
          <div>
            <label className="field-label">Hours Played</label>
            <input
              type="number"
              step="0.5"
              min="0"
              placeholder="e.g. 12.5"
              value={hoursPlayed}
              onChange={(e) => setHoursPlayed(e.target.value)}
              className="input-control"
            />
          </div>
        )}

        {(mediaType === "anime" || mediaType === "tv") && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <div>
              <label className="field-label">Watched Episodes</label>
              <input
                type="number"
                min="0"
                placeholder="0"
                value={watchedEpisodes}
                onChange={(e) => setWatchedEpisodes(e.target.value)}
                className="input-control"
              />
            </div>
            <div>
              <label className="field-label">Total Episodes</label>
              <input
                type="number"
                min="1"
                placeholder="Unknown"
                value={totalEpisodes}
                onChange={(e) => setTotalEpisodes(e.target.value)}
                className="input-control"
              />
            </div>
          </div>
        )}

        {(mediaType === "manga" || mediaType === "novel") && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <div>
              <label className="field-label">Read Chapters</label>
              <input
                type="number"
                min="0"
                placeholder="0"
                value={readChapters}
                onChange={(e) => setReadChapters(e.target.value)}
                className="input-control"
              />
            </div>
            <div>
              <label className="field-label">Total Chapters</label>
              <input
                type="number"
                min="1"
                placeholder="Unknown"
                value={totalChapters}
                onChange={(e) => setTotalChapters(e.target.value)}
                className="input-control"
              />
            </div>
          </div>
        )}

        <div>
          <label className="field-label">Notes (Optional)</label>
          <textarea
            rows={3}
            placeholder="Personal notes or thoughts..."
            value={review}
            onChange={(e) => setReview(e.target.value)}
            className="input-control"
            style={{ resize: "vertical" }}
          />
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: "10px",
            marginTop: "6px",
            paddingTop: "14px",
            borderTop: "1px solid var(--border-subtle)",
          }}
        >
          <button type="button" onClick={onClose} className="btn-secondary" disabled={loading}>
            Cancel
          </button>
          <button type="submit" disabled={loading} className="btn-primary">
            {loading ? <Loader2 size={15} className="spinner" /> : <Plus size={15} />}
            {loading ? "Adding..." : "Add to Library"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
