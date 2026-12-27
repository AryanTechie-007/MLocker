"use client";

import { useEffect, useRef, useState } from "react";
import {
  APPEARANCE_CHANGED_EVENT,
  APPEARANCE_MEDIA_CHANGED_EVENT,
  DEFAULT_APPEARANCE,
  applyAppearanceToDocument,
  inferBackdropMediaKind,
  loadAppearanceSettings,
  loadBackdropMedia,
  resolveAppearanceTextColors,
  resolveTintColor,
  type AppearanceSettings,
  type LoadedBackdropMedia,
} from "@/lib/appearance";

export default function AppearanceBackdrop() {
  const [settings, setSettings] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [media, setMedia] = useState<LoadedBackdropMedia | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const currentObjectUrlRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    let active = true;

    const releaseObjectUrl = (url: string | null) => {
      if (url) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke failures on already-released URLs.
        }
      }
    };

    const loadMedia = () => {
      const next = loadAppearanceSettings();
      const seq = ++loadSeqRef.current;
      if (!next.hasImage) {
        releaseObjectUrl(currentObjectUrlRef.current);
        currentObjectUrlRef.current = null;
        setMedia(null);
        return;
      }
      void loadBackdropMedia().then((loaded) => {
        if (!active || seq !== loadSeqRef.current) {
          if (loaded?.revoke) releaseObjectUrl(loaded.url);
          return;
        }
        const prevUrl = currentObjectUrlRef.current;
        currentObjectUrlRef.current = loaded?.revoke ? loaded.url : null;
        if (prevUrl && prevUrl !== currentObjectUrlRef.current) {
          releaseObjectUrl(prevUrl);
        }
        setMedia(loaded);
      });
    };

    const syncSettings = () => {
      const next = loadAppearanceSettings();
      if (!active) return;
      setSettings(next);
      applyAppearanceToDocument(next);
    };

    const handleStorage = () => {
      syncSettings();
      loadMedia();
    };

    syncSettings();
    loadMedia();

    window.addEventListener(APPEARANCE_CHANGED_EVENT, syncSettings);
    window.addEventListener(APPEARANCE_MEDIA_CHANGED_EVENT, loadMedia);
    window.addEventListener("storage", handleStorage);
    return () => {
      active = false;
      loadSeqRef.current += 1;
      releaseObjectUrl(currentObjectUrlRef.current);
      currentObjectUrlRef.current = null;
      window.removeEventListener(APPEARANCE_CHANGED_EVENT, syncSettings);
      window.removeEventListener(APPEARANCE_MEDIA_CHANGED_EVENT, loadMedia);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const tintColor = resolveTintColor(settings);
  const hasMedia = settings.hasImage && Boolean(media?.url);
  const effectiveKind =
    media?.kind ??
    (settings.mediaKind !== "image"
      ? settings.mediaKind
      : inferBackdropMediaKind(null, settings.imageName) ?? "image");
  const isVideo = hasMedia && effectiveKind === "video";

  // Pause video automatically when paused by user, window is hidden, or reduced motion is preferred.
  useEffect(() => {
    if (!isVideo) return;
    const el = videoRef.current;
    if (!el) return;

    const motionQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    const applyPlayback = () => {
      const shouldPause =
        settings.videoPaused ||
        document.hidden ||
        Boolean(motionQuery?.matches);
      if (shouldPause) {
        el.pause();
      } else {
        void el.play().catch(() => {
          // Autoplay may be blocked transiently before media metadata loads.
        });
      }
    };

    applyPlayback();
    document.addEventListener("visibilitychange", applyPlayback);
    if (motionQuery) {
      motionQuery.addEventListener("change", applyPlayback);
    }
    return () => {
      document.removeEventListener("visibilitychange", applyPlayback);
      if (motionQuery) {
        motionQuery.removeEventListener("change", applyPlayback);
      }
    };
  }, [isVideo, media?.url, settings.videoPaused]);

  if (!hasMedia && !tintColor) return null;

  const blurPx = (settings.frost * 0.16).toFixed(1);
  const satPct = Math.round(settings.saturation * 1.8);
  const tintOpacity = (settings.tint / 100).toFixed(2);
  const isLightGlass = resolveAppearanceTextColors(settings).polarity === "light";
  const mediaFilter = `blur(${blurPx}px) saturate(${satPct}%)`;
  const mediaTransform = Number(blurPx) > 0 ? "scale(1.04)" : undefined;

  return (
    <div className="mlocker-backdrop-root" aria-hidden="true">
      {hasMedia && media && (
        isVideo ? (
          <video
            ref={videoRef}
            key={media.url}
            src={media.url}
            className="mlocker-backdrop-video"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            style={{
              filter: mediaFilter,
              transform: mediaTransform,
            }}
          />
        ) : (
          <div
            className="mlocker-backdrop-img"
            style={{
              backgroundImage: `url("${media.url.replace(/"/g, "")}")`,
              filter: mediaFilter,
              transform: mediaTransform,
            }}
          />
        )
      )}
      <div
        className="mlocker-backdrop-tint"
        style={{
          background: tintColor ?? (isLightGlass ? "#F8FAFC" : "#0B0D14"),
          opacity: hasMedia
            ? Number(tintOpacity) * (settings.glassmorphism ? 0.48 : 0.68)
            : Number(tintOpacity) * 0.42,
        }}
      />
      {hasMedia && settings.glassmorphism && (
        <div
          className="mlocker-backdrop-vignette"
          style={{
            background: isLightGlass
              ? "radial-gradient(ellipse at 50% 20%, rgba(255,255,255,0.18) 0%, rgba(241,245,249,0.42) 100%)"
              : "radial-gradient(ellipse at 50% 20%, rgba(8,10,16,0.16) 0%, rgba(8,10,16,0.52) 100%)",
          }}
        />
      )}
    </div>
  );
}
