"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import {
  Heart,
  Film,
  Tv,
  Sparkles,
  Gamepad2,
  BookOpen,
  BookMarked,
  Edit2,
  Check,
} from "lucide-react";
import { useToast } from "./Toast";
import { ProgressIndicator } from "@/components/ui/ProgressIndicator";
import { UserMediaItem } from "@/lib/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { usePosterFallback } from "@/lib/use-poster-fallback";
import {
  extractStoredProviders,
  formatMediaCardMeta,
  getMediaProgress,
  getMediaTypeLabel,
  getQuickIncrementSpec,
  normalizeMediaType,
} from "@/lib/media-display";
import { getCategoryColor } from "@/lib/domain/themes";

interface MediaCardProps {
  item: UserMediaItem;
  onEdit?: (item: UserMediaItem) => void;
  onToggleFavorite?: (id: string, current: boolean) => void;
  onQuickIncrement?: (item: UserMediaItem) => Promise<void> | void;
  showTypeTag?: boolean;
  /** Bulk-selection mode: clicking the card toggles selection instead of opening it. */
  selection?: { selected: boolean; onToggle: (id: string) => void };
}

export default function MediaCard({
  item,
  onEdit,
  onToggleFavorite,
  onQuickIncrement,
  showTypeTag = false,
  selection,
}: MediaCardProps) {
  const { showToast } = useToast();
  const poster = usePosterFallback(item.id, item.posterUrl);
  const [favorite, setFavorite] = useState(Boolean(item.isFavorite));
  const [prevPropFav, setPrevPropFav] = useState(Boolean(item.isFavorite));
  const [incrementing, setIncrementing] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  if (Boolean(item.isFavorite) !== prevPropFav) {
    setPrevPropFav(Boolean(item.isFavorite));
    setFavorite(Boolean(item.isFavorite));
  }

  const normalizedType = normalizeMediaType(item.mediaType);
  const categoryColor = getCategoryColor(normalizedType);
  const progress = getMediaProgress(item);
  const metaLine = formatMediaCardMeta(item);
  const storedProviders = extractStoredProviders(item);
  const incrementSpec = onQuickIncrement ? getQuickIncrementSpec(item) : null;

  const renderTypeIcon = (size = 18) => {
    switch (normalizedType) {
      case "movie":
        return <Film size={size} />;
      case "tv":
        return <Tv size={size} />;
      case "anime":
        return <Sparkles size={size} />;
      case "manga":
        return <BookMarked size={size} />;
      case "game":
        return <Gamepad2 size={size} />;
      case "novel":
      default:
        return <BookOpen size={size} />;
    }
  };

  const handleFavoriteClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const nextVal = !favorite;
    setFavorite(nextVal);
    if (onToggleFavorite) {
      onToggleFavorite(item.id, !nextVal);
    } else {
      try {
        await apiFetch(`/api/media/${item.id}`, {
          method: "PATCH",
          body: { isFavorite: nextVal },
        });
        showToast(
          nextVal
            ? `Added "${item.title}" to favorites`
            : `Removed "${item.title}" from favorites`,
          "info"
        );
      } catch (err) {
        console.error("Toggle favorite in card error:", err);
        setFavorite(!nextVal);
        showToast(getErrorMessage(err, "Failed to update favorite status"), "error");
      }
    }
  };

  const handleQuickIncrementClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!onQuickIncrement || incrementing) return;
    setIncrementing(true);
    try {
      await onQuickIncrement(item);
    } finally {
      setIncrementing(false);
    }
  };

  return (
    <article
      className="media-card"
      data-selectable={selection ? "true" : undefined}
      data-selected={selection?.selected ? "true" : undefined}
    >
      {selection && (
        <button
          type="button"
          className="media-card-select"
          role="checkbox"
          aria-checked={selection.selected}
          aria-label={`Select ${item.title}`}
          onClick={() => selection.onToggle(item.id)}
        >
          <span className="media-card-select-box" aria-hidden="true">
            {selection.selected ? <Check size={14} strokeWidth={3} /> : null}
          </span>
        </button>
      )}
      {/* Artwork-first Poster Link (zero overlays or floating controls) */}
      <Link
        href={`/media/${item.id}`}
        className="media-card-poster-link"
        aria-label={`Open ${item.title}`}
      >
        {poster.src ? (
          <>
            <Image
              key={poster.src}
              src={poster.src}
              alt={item.title}
              fill
              sizes="(max-width: 640px) 46vw, (max-width: 1024px) 28vw, 190px"
              className="media-card-poster-img"
              data-loaded={imgLoaded ? "true" : "false"}
              onLoad={() => setImgLoaded(true)}
              onError={poster.onError}
            />
            {item.status === "in_progress" && progress.percent !== null && progress.percent > 0 && (
              <div className="media-card-poster-progress" aria-hidden="true">
                <div
                  className="media-card-poster-progress-fill"
                  style={{ width: `${Math.min(100, progress.percent)}%`, background: categoryColor }}
                />
              </div>
            )}
            <div className="media-card-hover-peek" aria-hidden="true">
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.66rem",
                  textTransform: "uppercase",
                  color: categoryColor,
                  letterSpacing: "0.04em",
                }}
              >
                {getMediaTypeLabel(normalizedType)}
              </span>
              {item.rating !== null && item.rating !== undefined && item.rating > 0 && (
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.68rem",
                    color: "var(--accent)",
                    fontWeight: 600,
                  }}
                >
                  ★ {item.rating}
                </span>
              )}
              {(item.repeatCount ?? 0) > 0 && (
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.64rem",
                    color: "var(--accent)",
                    fontWeight: 600,
                  }}
                >
                  ×{(item.repeatCount ?? 0) + 1}
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="media-card-fallback">
            <span style={{ color: "var(--text-muted)" }}>{renderTypeIcon(22)}</span>
            <span
              style={{
                fontSize: "0.78rem",
                fontWeight: 600,
                color: "var(--text-secondary)",
                display: "-webkit-box",
                WebkitLineClamp: 3,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {item.title}
            </span>
            <span
              style={{
                fontSize: "0.68rem",
                color: "var(--text-muted)",
                fontFamily: "var(--font-mono)",
                textTransform: "uppercase",
              }}
            >
              {getMediaTypeLabel(normalizedType)}
            </span>
          </div>
        )}
      </Link>

      {/* Card Body: Title, Compact Metadata Line, Thin Progress, Deliberate Action Area */}
      <div className="media-card-body">
        <Link
          href={`/media/${item.id}`}
          className="media-card-title"
          title={item.title}
        >
          {item.title}
        </Link>

        <div className="media-card-meta" title={metaLine} style={{ display: "flex", alignItems: "center", gap: "5px" }}>
          {showTypeTag && (
            <span
              aria-hidden="true"
              style={{
                width: "6px",
                height: "6px",
                borderRadius: "999px",
                background: categoryColor,
                flexShrink: 0,
              }}
            />
          )}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {showTypeTag ? `${getMediaTypeLabel(normalizedType)} · ${metaLine}` : metaLine}
          </span>
        </div>

        {/* Display stored provider name ONLY if actually saved on this item */}
        {storedProviders.length > 0 && (
          <div
            style={{
              fontSize: "0.7rem",
              color: "var(--text-muted)",
              fontFamily: "var(--font-mono)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
            title={storedProviders.map((p) => p.name).join(", ")}
          >
            {storedProviders[0].name}
          </div>
        )}

        {/* Thin Progress Indicator */}
        {progress.percent !== null &&
          progress.percent > 0 &&
          item.status !== "plan_to_consume" && (
            <div style={{ marginTop: "2px" }}>
              <ProgressIndicator
                percent={progress.percent}
                label={`${item.title} progress: ${progress.percent}%`}
              />
            </div>
          )}

        {/* Deliberate Lower Action Area */}
        <div className="media-card-actions">
          <div>
            {incrementSpec && (
              <button
                type="button"
                onClick={handleQuickIncrementClick}
                disabled={incrementing}
                className="card-action-btn"
                title={incrementSpec.title}
              >
                {incrementSpec.label}
              </button>
            )}
          </div>

          <div className="media-card-secondary-actions">
            <button
              type="button"
              onClick={handleFavoriteClick}
              className="card-action-btn"
              data-active={favorite ? "true" : "false"}
              title={favorite ? "Remove from Favorites" : "Add to Favorites"}
              aria-label={favorite ? "Remove from Favorites" : "Add to Favorites"}
              aria-pressed={favorite}
            >
              <Heart size={13} fill={favorite ? "currentColor" : "none"} />
            </button>

            {onEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onEdit(item);
                }}
                className="card-action-btn"
                title="Quick update"
                aria-label={`Quick update ${item.title}`}
              >
                <Edit2 size={13} />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
