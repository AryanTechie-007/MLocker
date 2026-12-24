"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Play, Plus } from "lucide-react";
import { UserMediaItem } from "@/lib/types";
import { usePosterFallback } from "@/lib/use-poster-fallback";
import {
  getMediaProgress,
  getMediaTypeLabel,
  getQuickIncrementSpec,
  normalizeMediaType,
} from "@/lib/media-display";
import { getCategoryColor } from "@/lib/domain/themes";

interface SpotlightHeroProps {
  items: UserMediaItem[];
  onQuickIncrement: (item: UserMediaItem) => Promise<void> | void;
}

export default function SpotlightHero({ items, onQuickIncrement }: SpotlightHeroProps) {
  const slides = items.slice(0, 6);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [incrementing, setIncrementing] = useState(false);

  const safeIndex = slides.length > 0 ? index % slides.length : 0;
  const current = slides[safeIndex];

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [slides.length, paused]);

  const poster = usePosterFallback(current?.id ?? "none", current?.posterUrl ?? null);

  if (!current) return null;

  const mediaType = normalizeMediaType(current.mediaType);
  const catColor = getCategoryColor(mediaType);
  const progress = getMediaProgress(current);
  const incrementSpec = getQuickIncrementSpec(current);

  const handleQuick = async () => {
    if (!incrementSpec || incrementing) return;
    setIncrementing(true);
    try {
      await onQuickIncrement(current);
    } finally {
      setIncrementing(false);
    }
  };

  return (
    <section
      className="spotlight-hero"
      aria-label="Featured title"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {poster.src && (
        <div className="spotlight-hero-backdrop" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={poster.src} alt="" className="spotlight-hero-backdrop-img" />
        </div>
      )}
      <div className="spotlight-hero-scrim" aria-hidden="true" />

      <div className="spotlight-hero-content">
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontFamily: "var(--font-mono)",
              fontSize: "0.7rem",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: catColor,
              background: "color-mix(in srgb, var(--bg-card) 82%, transparent)",
              border: `1px solid color-mix(in srgb, ${catColor} 38%, transparent)`,
              padding: "3px 8px",
              borderRadius: "4px",
            }}
          >
            <span
              aria-hidden="true"
              style={{ width: "6px", height: "6px", borderRadius: "999px", background: catColor }}
            />
            {current.status === "in_progress" ? "Continue · " : "Featured · "}
            {getMediaTypeLabel(mediaType)}
          </span>
          {current.year && (
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
              {current.year}
            </span>
          )}
          {current.rating !== null && current.rating !== undefined && current.rating > 0 && (
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.76rem", color: "var(--accent)", fontWeight: 600 }}>
              ★ {current.rating}
            </span>
          )}
        </div>

        <h2
          style={{
            margin: 0,
            fontSize: "clamp(1.45rem, 1.15rem + 1.1vw, 2.15rem)",
            fontWeight: 800,
            lineHeight: 1.12,
            letterSpacing: "-0.025em",
            color: "var(--text-primary)",
            maxWidth: "24ch",
          }}
        >
          {current.title}
        </h2>

        {current.overview && (
          <p
            style={{
              margin: 0,
              fontSize: "0.9rem",
              lineHeight: 1.5,
              color: "var(--text-secondary)",
              maxWidth: "56ch",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {current.overview}
          </p>
        )}

        {progress.percent !== null && current.status !== "plan_to_consume" && (
          <div style={{ maxWidth: "320px", display: "flex", flexDirection: "column", gap: "4px" }}>
            <div className="progress-track" style={{ height: "4px" }}>
              <div
                className="progress-fill"
                style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%`, background: catColor }}
              />
            </div>
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-secondary)" }}>
              {progress.text}
            </span>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginTop: "4px" }}>
          <Link href={`/media/${current.id}`} className="btn-primary">
            <Play size={14} fill="currentColor" />
            {current.status === "in_progress" ? "Resume" : "Open Title"}
          </Link>
          {incrementSpec && (
            <button
              type="button"
              disabled={incrementing}
              onClick={handleQuick}
              className="btn-secondary"
            >
              <Plus size={14} />
              {incrementSpec.label}
            </button>
          )}
        </div>

        {slides.length > 1 && (
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "4px" }}>
            <div className="spotlight-dots" role="tablist" aria-label="Featured slides">
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeIndex}
                  aria-label={`Spotlight ${idx + 1}: ${s.title}`}
                  data-active={idx === safeIndex ? "true" : "false"}
                  className="spotlight-dot"
                  onClick={() => setIndex(idx)}
                />
              ))}
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: "4px", marginLeft: "6px" }}>
              <button
                type="button"
                className="card-action-btn"
                aria-label="Previous featured title"
                onClick={() => setIndex((prev) => (prev - 1 + slides.length) % slides.length)}
              >
                <ChevronLeft size={13} />
              </button>
              <button
                type="button"
                className="card-action-btn"
                aria-label="Next featured title"
                onClick={() => setIndex((prev) => (prev + 1) % slides.length)}
              >
                <ChevronRight size={13} />
              </button>
            </div>
          </div>
        )}
      </div>

      <Link href={`/media/${current.id}`} className="spotlight-hero-poster" aria-label={`Open ${current.title}`}>
        {poster.src ? (
          <Image
            key={poster.src}
            src={poster.src}
            alt={current.title}
            fill
            priority
            sizes="204px"
            style={{ objectFit: "cover" }}
            onError={poster.onError}
          />
        ) : (
          <div className="media-card-fallback">
            <span style={{ fontSize: "0.82rem", fontWeight: 600 }}>{current.title}</span>
          </div>
        )}
      </Link>
    </section>
  );
}
