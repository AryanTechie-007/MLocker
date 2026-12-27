"use client";

import { useState, use } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Heart,
  Save,
  Trash2,
  Film,
  ExternalLink,
  PlusCircle,
  Minus,
  Plus,
  AlertCircle,
} from "lucide-react";
import StatusBadge from "@/components/StatusBadge";
import ConfirmDialog from "@/components/ConfirmDialog";
import ExternalSourceManager from "@/components/ExternalSourceManager";
import ProgressHistoryPanel from "@/components/ProgressHistoryPanel";
import MediaHistoryPanel from "@/components/MediaHistoryPanel";
import ActiveSessionTracker from "@/components/ActiveSessionTracker";
import ManualSessionModal from "@/components/ManualSessionModal";
import SessionHistory from "@/components/SessionHistory";
import JournalAndRatingsSection from "@/components/JournalAndRatingsSection";
import RateOnPlatforms from "@/components/RateOnPlatforms";
import WatchProviderBadge, {
  getQuickSearchProviders,
} from "@/components/WatchProviderBadge";
import { useToast } from "@/components/Toast";
import { Skeleton } from "@/components/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { UserMediaItem, Collection } from "@/lib/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { usePosterFallback } from "@/lib/use-poster-fallback";
import {
  extractStoredProviders,
  getMediaTypeLabel,
  normalizeMediaType,
  parseGenres,
} from "@/lib/media-display";
import { getCategoryColor } from "@/lib/domain/themes";

function DetailPoster({ item }: { item: UserMediaItem }) {
  const poster = usePosterFallback(item.id, item.posterUrl);
  if (!poster.src) {
    return (
      <div className="media-card-fallback">
        <Film size={32} />
        <span style={{ fontSize: "0.8rem", fontWeight: 600 }}>{item.title}</span>
      </div>
    );
  }
  return (
    <Image
      key={poster.src}
      src={poster.src}
      alt={item.title}
      fill
      priority
      sizes="(max-width: 720px) 210px, 240px"
      style={{ objectFit: "cover" }}
      onError={poster.onError}
    />
  );
}

export default function MediaDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const { id } = use(params);
  const { showToast } = useToast();

  const [item, setItem] = useState<UserMediaItem | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  // Form State
  const [status, setStatus] = useState("plan_to_consume");
  const [rating, setRating] = useState<number | "">("");
  const [review, setReview] = useState("");
  const [isFavorite, setIsFavorite] = useState(false);
  const [watchedEpisodes, setWatchedEpisodes] = useState<number>(0);
  const [totalEpisodes, setTotalEpisodes] = useState<number | null>(null);
  const [readChapters, setReadChapters] = useState<number>(0);
  const [totalChapters, setTotalChapters] = useState<number | null>(null);
  const [hoursPlayed, setHoursPlayed] = useState<number>(0);

  // Session & Tracking State
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [historyRefreshTrigger, setHistoryRefreshTrigger] = useState(0);
  const [completedSessionPrompt, setCompletedSessionPrompt] = useState<{
    id: string;
    activeSeconds: number;
  } | null>(null);
  const [isProgressPromptOpen, setIsProgressPromptOpen] = useState(false);

  const handleActiveSessionComplete = (session: {
    id: string;
    activeSeconds: number;
    hoursAdded?: number;
    hoursPlayed?: number;
  }) => {
    setHistoryRefreshTrigger((prev) => prev + 1);
    if (typeof session.hoursAdded === "number" && typeof session.hoursPlayed === "number") {
      // Auto-accumulate is on: the server already added the time.
      setHoursPlayed(Number(session.hoursPlayed.toFixed(2)));
      showToast(`Added ${session.hoursAdded} h to Hours Played`, "success");
      return;
    }
    if (session.activeSeconds >= 60) {
      setCompletedSessionPrompt(session);
      setIsProgressPromptOpen(true);
    }
  };

  const getProgressPromptMessage = () => {
    if (!completedSessionPrompt || !item) return "";
    const mins = Math.round(completedSessionPrompt.activeSeconds / 60);

    if (item.mediaType === "anime" || item.mediaType === "tv") {
      const nextEp = (watchedEpisodes || 0) + 1;
      return `You completed an observed active session of ${mins} min(s). Would you like to mark Episode ${nextEp} as watched (+1 Ep)?`;
    }
    if (item.mediaType === "manga") {
      const nextCh = (readChapters || 0) + 1;
      return `You completed an observed active session of ${mins} min(s). Would you like to mark Chapter ${nextCh} as read (+1 Ch)?`;
    }
    if (item.mediaType === "game") {
      const hrs = Number((completedSessionPrompt.activeSeconds / 3600).toFixed(1));
      return `You completed an observed active session of ${mins} min(s). Would you like to add ${hrs} hr(s) to your total playtime?`;
    }
    return `You completed an observed active session of ${mins} min(s). Would you like to update your progress?`;
  };

  const handleConfirmProgressIncrement = async () => {
    if (!completedSessionPrompt || !item) return;

    let updatedWatched = watchedEpisodes;
    let updatedRead = readChapters;
    let updatedHours = hoursPlayed;

    if (item.mediaType === "anime" || item.mediaType === "tv") {
      updatedWatched = (watchedEpisodes || 0) + 1;
      setWatchedEpisodes(updatedWatched);
    } else if (item.mediaType === "manga") {
      updatedRead = (readChapters || 0) + 1;
      setReadChapters(updatedRead);
    } else if (item.mediaType === "game") {
      const added = Number((completedSessionPrompt.activeSeconds / 3600).toFixed(1));
      updatedHours = Number(((hoursPlayed || 0) + added).toFixed(1));
      setHoursPlayed(updatedHours);
    }

    try {
      await apiFetch(`/api/media/${id}`, {
        method: "PATCH",
        body: {
          watchedEpisodes: updatedWatched,
          readChapters: updatedRead,
          hoursPlayed: updatedHours,
        },
      });
      showToast("Media progress updated", "success");
    } catch (err) {
      console.error("Progress save error:", err);
      showToast(getErrorMessage(err, "Failed to save progress update"), "error");
    } finally {
      setIsProgressPromptOpen(false);
      setCompletedSessionPrompt(null);
    }
  };

  const {
    loading,
    error,
    errorMessage,
    refetch: fetchData,
  } = useApi<{ item: UserMediaItem; collections: Collection[] }>(
    async (signal) => {
      const [mediaData, collectionsData] = await Promise.all([
        apiFetch<{ item: UserMediaItem }>(`/api/media/${id}`, { signal }),
        apiFetch<{ collections: Collection[] }>("/api/collections", { signal }),
      ]);
      return {
        item: mediaData.item,
        collections: collectionsData.collections || [],
      };
    },
    [id],
    {
      onSuccess: (data) => {
        const m = data.item;
        setItem(m);
        setStatus(m.status);
        setRating(m.rating !== null && m.rating !== undefined ? m.rating : "");
        setReview(m.review || "");
        setIsFavorite(Boolean(m.isFavorite));
        setWatchedEpisodes(m.watchedEpisodes || 0);
        setTotalEpisodes(m.totalEpisodes || null);
        setReadChapters(m.readChapters || 0);
        setTotalChapters(m.totalChapters || null);
        setHoursPlayed(m.hoursPlayed || 0);
        setCollections(data.collections);
      },
      onError: (err) => {
        console.error("Fetch media details error:", err);
      },
    }
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const data = await apiFetch<{ item: UserMediaItem }>(`/api/media/${id}`, {
        method: "PATCH",
        body: {
          status,
          rating: rating !== "" ? Number(rating) : null,
          review: review.trim() || null,
          isFavorite,
          watchedEpisodes,
          totalEpisodes,
          readChapters,
          totalChapters,
          hoursPlayed,
        },
      });
      setItem(data.item);
      showToast("Changes saved", "success");
    } catch (err) {
      console.error("Save media error:", err);
      showToast(getErrorMessage(err, "Failed to save changes"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFavorite = async () => {
    const nextFavorite = !isFavorite;
    setIsFavorite(nextFavorite);
    try {
      const data = await apiFetch<{ item: UserMediaItem }>(`/api/media/${id}`, {
        method: "PATCH",
        body: { isFavorite: nextFavorite },
      });
      setItem(data.item);
      showToast(
        nextFavorite ? "Added to favorites" : "Removed from favorites",
        "info"
      );
    } catch (err) {
      console.error("Toggle favorite error:", err);
      setIsFavorite(!nextFavorite);
      showToast(getErrorMessage(err, "Failed to update favorite status"), "error");
    }
  };

  const executeDelete = async () => {
    setDeleting(true);
    try {
      await apiFetch(`/api/media/${id}`, { method: "DELETE" });
      showToast(`Removed "${item?.title}" from your library`, "info");
      router.push("/library");
    } catch (err) {
      console.error("Delete media error:", err);
      showToast(getErrorMessage(err, "Failed to remove media item"), "error");
    } finally {
      setDeleting(false);
      setIsConfirmOpen(false);
    }
  };

  const handleToggleCollection = async (collectionId: string, isInCollection: boolean) => {
    try {
      await apiFetch(`/api/collections/${collectionId}`, {
        method: "POST",
        body: {
          userMediaId: id,
          action: isInCollection ? "remove" : "add",
        },
      });
      showToast(
        isInCollection ? "Removed from collection" : "Added to collection",
        "success"
      );
      fetchData();
    } catch (err) {
      console.error("Toggle collection error:", err);
      showToast(getErrorMessage(err, "Failed to update collection"), "error");
    }
  };

  if (loading && !item) {
    return (
      <div className="page-shell-narrow">
        <Skeleton width="120px" height="20px" style={{ marginBottom: "20px" }} />
        <div className="detail-hero">
          <div className="detail-poster-frame skeleton" />
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <Skeleton height="20px" width="160px" />
            <Skeleton height="36px" width="60%" />
            <Skeleton height="72px" width="100%" />
            <div style={{ marginTop: "auto", display: "flex", gap: "10px" }}>
              <Skeleton height="36px" width="140px" />
              <Skeleton height="36px" width="150px" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error && !item) {
    return (
      <div className="page-shell-narrow">
        <Link
          href="/library"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            color: "var(--text-secondary)",
            textDecoration: "none",
            fontSize: "0.875rem",
            marginBottom: "20px",
          }}
        >
          <ArrowLeft size={15} /> Back to Library
        </Link>
        <EmptyState
          icon={<AlertCircle size={20} style={{ color: "var(--status-dropped)" }} />}
          title="Could not load media item"
          description={errorMessage || "Unable to fetch details for this entry."}
          action={
            <button type="button" onClick={() => fetchData()} className="btn-secondary">
              Retry
            </button>
          }
        />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="page-shell-narrow" style={{ paddingTop: "40px" }}>
        <EmptyState
          icon={<Film size={20} />}
          title="Media Not Found"
          description="This item may have been removed from your library."
          action={
            <Link href="/library" className="btn-primary">
              Back to Library
            </Link>
          }
        />
      </div>
    );
  }

  const normalizedType = normalizeMediaType(item.mediaType);
  const categoryColor = getCategoryColor(normalizedType);
  const genres = parseGenres(item.genres);
  const storedProviders = extractStoredProviders(item);
  const quickSearchProviders = getQuickSearchProviders(item.title, normalizedType);
  const safeAmbientPoster =
    item.posterUrl && /^(https?:\/\/|\/)/.test(item.posterUrl) ? item.posterUrl : null;

  return (
    <div className="page-shell-narrow">
      <Link
        href="/library"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          color: "var(--text-secondary)",
          textDecoration: "none",
          fontSize: "0.85rem",
          fontWeight: 500,
          marginBottom: "20px",
        }}
      >
        <ArrowLeft size={15} /> Back to Library
      </Link>

      {/* Hero Artwork + Ambient Poster Wash + Information */}
      <section className="detail-hero">
        {safeAmbientPoster && (
          <div className="detail-hero-ambient" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={safeAmbientPoster} alt="" />
          </div>
        )}
        <div className="detail-hero-scrim" aria-hidden="true" />

        <div className="detail-poster-frame">
          <DetailPoster item={item} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "10px" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontFamily: "var(--font-mono)",
                fontSize: "0.74rem",
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                color: categoryColor,
                background: "color-mix(in srgb, var(--bg-elevated) 84%, transparent)",
                border: `1px solid color-mix(in srgb, ${categoryColor} 38%, transparent)`,
                padding: "2px 8px",
                borderRadius: "4px",
              }}
            >
              <span aria-hidden="true" style={{ width: "6px", height: "6px", borderRadius: "999px", background: categoryColor }} />
              {getMediaTypeLabel(normalizedType)}
            </span>
            {item.year && (
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.82rem",
                  color: "var(--text-secondary)",
                }}
              >
                {item.year}
              </span>
            )}
            <StatusBadge status={status} />
            {rating !== "" && Number(rating) > 0 && (
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.82rem",
                  color: "var(--accent)",
                  fontWeight: 600,
                }}
              >
                ★ {rating}
              </span>
            )}
          </div>

          <h1
            style={{
              fontSize: "clamp(1.5rem, 1.3rem + 0.9vw, 2.1rem)",
              fontWeight: 700,
              color: "var(--text-main)",
              lineHeight: 1.2,
              marginBottom: "10px",
            }}
          >
            {item.title}
          </h1>

          {genres.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "16px" }}>
              {genres.map((g) => (
                <span
                  key={g}
                  style={{
                    fontSize: "0.75rem",
                    color: "var(--text-secondary)",
                    background: "var(--bg-elevated)",
                    border: "1px solid var(--border-subtle)",
                    padding: "3px 9px",
                    borderRadius: "4px",
                  }}
                >
                  {g}
                </span>
              ))}
            </div>
          )}

          {item.overview && (
            <p
              style={{
                fontSize: "0.9rem",
                lineHeight: 1.6,
                color: "var(--text-secondary)",
                marginBottom: "20px",
                maxWidth: "68ch",
              }}
            >
              {item.overview}
            </p>
          )}

          {/* Stored Providers (only rendered if saved on this item) */}
          {storedProviders.length > 0 && (
            <div style={{ marginBottom: "16px" }}>
              <span
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 600,
                  color: "var(--text-muted)",
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  display: "block",
                  marginBottom: "6px",
                }}
              >
                Saved Providers
              </span>
              <WatchProviderBadge
                providers={storedProviders}
                title={item.title}
                mediaType={normalizedType}
                showQuickSearch={false}
              />
            </div>
          )}

          {/* Direct Storefront / Streaming Searches */}
          <div style={{ marginBottom: "20px" }}>
            <span
              style={{
                fontSize: "0.74rem",
                fontWeight: 600,
                color: "var(--text-muted)",
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                display: "block",
                marginBottom: "8px",
              }}
            >
              {normalizedType === "game"
                ? "Search Storefronts"
                : normalizedType === "manga" || normalizedType === "novel"
                ? "Search Catalogs & Storefronts"
                : "Search Streaming Services"}
            </span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {quickSearchProviders.map((provider) => (
                <a
                  key={provider.name}
                  href={provider.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary btn-sm"
                  style={{ fontSize: "0.78rem", padding: "5px 10px" }}
                >
                  <span>{provider.label}</span>
                  <ExternalLink size={11} style={{ color: "var(--text-muted)" }} />
                </a>
              ))}
            </div>
          </div>

          <div
            style={{
              marginTop: "auto",
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
              paddingTop: "14px",
              borderTop: "1px solid var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={handleToggleFavorite}
              className="btn-secondary btn-sm"
              style={
                isFavorite
                  ? {
                      color: "var(--accent)",
                      borderColor: "var(--accent-border)",
                      background: "var(--accent-soft)",
                    }
                  : undefined
              }
            >
              <Heart size={14} fill={isFavorite ? "currentColor" : "none"} />
              {isFavorite ? "Favorited" : "Add to Favorites"}
            </button>

            <button
              type="button"
              onClick={() => setIsConfirmOpen(true)}
              className="btn-danger btn-sm"
            >
              <Trash2 size={14} /> Remove from Library
            </button>
          </div>
        </div>
      </section>

      {/* Personal Tracking & Journal */}
      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: "20px",
          marginBottom: "28px",
        }}
      >
        {/* Status, Rating & Media-Specific Progress */}
        <div className="surface-card" style={{ padding: "22px" }}>
          <h2 style={{ fontSize: "1.0625rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "16px" }}>
            Personal Tracking
          </h2>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div>
              <label className="field-label">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="select-control"
              >
                <option value="plan_to_consume">
                  {normalizedType === "game"
                    ? "Plan to Play"
                    : normalizedType === "manga" || normalizedType === "novel"
                    ? "Plan to Read"
                    : "Plan to Watch"}
                </option>
                <option value="in_progress">
                  {normalizedType === "game"
                    ? "Playing"
                    : normalizedType === "manga" || normalizedType === "novel"
                    ? "Reading"
                    : "Watching"}
                </option>
                <option value="completed">
                  {normalizedType === "movie" ? "Watched" : "Completed"}
                </option>
                <option value="on_hold">On Hold</option>
                <option value="dropped">Dropped</option>
              </select>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                <label className="field-label" style={{ marginBottom: 0 }}>
                  Personal Rating
                </label>
                <span
                  style={{
                    fontSize: "0.85rem",
                    fontFamily: "var(--font-mono)",
                    fontWeight: 600,
                    color: rating !== "" ? "var(--accent)" : "var(--text-muted)",
                  }}
                >
                  {rating !== "" ? `★ ${rating} / 10` : "Not rated"}
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                step="0.1"
                value={rating === "" ? 0 : rating}
                onChange={(e) =>
                  setRating(Number(e.target.value) === 0 ? "" : Number(e.target.value))
                }
                style={{ width: "100%", accentColor: "var(--accent)", cursor: "pointer" }}
              />
              <div style={{ marginTop: "10px" }}>
                <RateOnPlatforms
                  mediaId={item.id}
                  title={item.title}
                  mediaType={normalizedType}
                  externalSource={item.externalSource}
                  externalId={item.externalId}
                />
              </div>
            </div>

            {/* Media-specific progress controls */}
            {normalizedType === "movie" && (
              <p
                style={{
                  fontSize: "0.82rem",
                  color: "var(--text-secondary)",
                  padding: "10px 12px",
                  background: "var(--bg-main)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "var(--radius-control)",
                }}
              >
                Movies are tracked by completion status (`Watched` / `Plan to Watch`) and optional active watch sessions below.
              </p>
            )}

            {normalizedType === "game" && (
              <div>
                <label className="field-label">Total Hours Played</label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={hoursPlayed}
                    onChange={(e) => setHoursPlayed(parseFloat(e.target.value) || 0)}
                    className="input-control"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setHoursPlayed(Math.round((hoursPlayed + 1) * 10) / 10)
                    }
                    className="btn-secondary btn-sm"
                  >
                    +1h
                  </button>
                </div>
              </div>
            )}

            {(normalizedType === "anime" || normalizedType === "tv") && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label className="field-label">Episodes Watched</label>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      onClick={() => setWatchedEpisodes(Math.max(0, watchedEpisodes - 1))}
                      className="btn-icon"
                      aria-label="Decrease watched episodes"
                    >
                      <Minus size={14} />
                    </button>
                    <input
                      type="number"
                      min="0"
                      max={totalEpisodes || undefined}
                      value={watchedEpisodes}
                      onChange={(e) =>
                        setWatchedEpisodes(parseInt(e.target.value, 10) || 0)
                      }
                      className="input-control"
                    />
                    <button
                      type="button"
                      onClick={() => setWatchedEpisodes(watchedEpisodes + 1)}
                      className="btn-icon"
                      aria-label="Increase watched episodes"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="field-label">Total Episodes</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Unknown"
                    value={totalEpisodes ?? ""}
                    onChange={(e) =>
                      setTotalEpisodes(
                        e.target.value === "" ? null : parseInt(e.target.value, 10) || null
                      )
                    }
                    className="input-control"
                  />
                </div>
              </div>
            )}

            {normalizedType === "manga" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label className="field-label">Chapters Read</label>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      onClick={() => setReadChapters(Math.max(0, readChapters - 1))}
                      className="btn-icon"
                      aria-label="Decrease read chapters"
                    >
                      <Minus size={14} />
                    </button>
                    <input
                      type="number"
                      min="0"
                      max={totalChapters || undefined}
                      value={readChapters}
                      onChange={(e) =>
                        setReadChapters(parseInt(e.target.value, 10) || 0)
                      }
                      className="input-control"
                    />
                    <button
                      type="button"
                      onClick={() => setReadChapters(readChapters + 1)}
                      className="btn-icon"
                      aria-label="Increase read chapters"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="field-label">Total Chapters</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Unknown"
                    value={totalChapters ?? ""}
                    onChange={(e) =>
                      setTotalChapters(
                        e.target.value === "" ? null : parseInt(e.target.value, 10) || null
                      )
                    }
                    className="input-control"
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="btn-primary"
              style={{ justifyContent: "center", marginTop: "4px" }}
            >
              <Save size={15} />
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </div>

        {/* Review & Collections */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div className="surface-card" style={{ padding: "22px", flex: 1, display: "flex", flexDirection: "column" }}>
            <h2 style={{ fontSize: "1.0625rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "12px" }}>
              Notes &amp; Review
            </h2>
            <textarea
              rows={5}
              placeholder="Write notes, quotes, or review impressions..."
              value={review}
              onChange={(e) => setReview(e.target.value)}
              className="input-control"
              style={{ resize: "vertical", lineHeight: 1.5, marginBottom: "14px", flex: 1 }}
            />
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="btn-secondary"
              style={{ width: "100%", justifyContent: "center" }}
            >
              <Save size={15} /> Save Notes
            </button>
          </div>

          <div className="surface-card" style={{ padding: "20px" }}>
            <h3 style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "10px" }}>
              Collections
            </h3>
            {collections.length > 0 ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {collections.map((col) => {
                  const isIn = Boolean(col.items?.some((ci) => ci.userMediaId === id));
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => handleToggleCollection(col.id, isIn)}
                      className="card-action-btn"
                      data-active={isIn ? "true" : "false"}
                      style={{ height: "30px", padding: "0 10px", fontSize: "0.8rem" }}
                    >
                      {col.name} {isIn ? "✓" : "+"}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                No collections created yet. Create one in Collections to organize titles.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* External Sources */}
      <ExternalSourceManager
        mediaId={item.id}
        mediaTitle={item.title}
        initialSources={item.sources || []}
      />

      {/* Session Tracking & History */}
      <section style={{ display: "flex", flexDirection: "column", gap: "18px", marginBottom: "28px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2 style={{ fontSize: "1.0625rem", fontWeight: 600, color: "var(--text-main)" }}>
              Activity Tracking
            </h2>
            <p style={{ fontSize: "0.8125rem", color: "var(--text-secondary)", marginTop: "2px" }}>
              Track active focus time or record a retroactive session.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsManualModalOpen(true)}
            className="btn-secondary btn-sm"
          >
            <PlusCircle size={14} /> Log Manual Session
          </button>
        </div>

        <ActiveSessionTracker
          userMediaId={item.id}
          mediaTitle={item.title}
          mediaType={item.mediaType}
          mediaStatus={item.status}
          sources={item.sources || []}
          onSessionComplete={handleActiveSessionComplete}
        />

        <MediaHistoryPanel
          mediaId={item.id}
          mediaType={item.mediaType}
          onChanged={() => {
            setHistoryRefreshTrigger((prev) => prev + 1);
            fetchData();
          }}
        />

        <ProgressHistoryPanel userMediaId={item.id} refreshKey={historyRefreshTrigger} />

      <SessionHistory
          userMediaId={item.id}
          mediaTitle={item.title}
          refreshTrigger={historyRefreshTrigger}
        />

        <JournalAndRatingsSection
          mediaId={item.id}
          mediaType={item.mediaType}
          structuredRatingsRaw={(item as unknown as { structuredRatings?: string | null }).structuredRatings}
          formatTag={(item as unknown as { formatTag?: string | null }).formatTag}
        />
      </section>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Remove from Library"
        message={`Are you sure you want to remove "${item.title}" from your library? All associated ratings, notes, and session logs will be deleted.`}
        confirmText="Remove Title"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={executeDelete}
        onCancel={() => setIsConfirmOpen(false)}
      />

      <ManualSessionModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        userMediaId={item.id}
        mediaTitle={item.title}
        mediaType={item.mediaType}
        currentProgress={
          item.mediaType === "anime" || item.mediaType === "tv"
            ? watchedEpisodes
            : item.mediaType === "manga"
            ? readChapters
            : hoursPlayed
        }
        onSessionCreated={() => setHistoryRefreshTrigger((prev) => prev + 1)}
      />

      <ConfirmDialog
        isOpen={isProgressPromptOpen && Boolean(completedSessionPrompt)}
        title="Update Media Progress?"
        message={getProgressPromptMessage()}
        confirmText="Confirm Update"
        cancelText="Keep Unchanged"
        confirmVariant="primary"
        onConfirm={handleConfirmProgressIncrement}
        onCancel={() => {
          setIsProgressPromptOpen(false);
          setCompletedSessionPrompt(null);
        }}
      />
    </div>
  );
}
