"use client";

import { useEffect, useState } from "react";
import {
  APPEARANCE_CHANGED_EVENT,
  DEFAULT_APPEARANCE,
  applyAppearanceToDocument,
  loadAppearanceSettings,
  loadBackdropImageDataUrl,
  resolveAppearanceTextColors,
  resolveTintColor,
  type AppearanceSettings,
} from "@/lib/appearance";

export default function AppearanceBackdrop() {
  const [settings, setSettings] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const sync = () => {
      const next = loadAppearanceSettings();
      if (!active) return;
      setSettings(next);
      applyAppearanceToDocument(next);
      if (next.hasImage) {
        void loadBackdropImageDataUrl().then((url) => {
          if (active) setImageUrl(url);
        });
      } else {
        setImageUrl(null);
      }
    };
    sync();
    window.addEventListener(APPEARANCE_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      active = false;
      window.removeEventListener(APPEARANCE_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const tintColor = resolveTintColor(settings);
  const hasImage = settings.hasImage && Boolean(imageUrl);
  if (!hasImage && !tintColor) return null;

  const blurPx = (settings.frost * 0.16).toFixed(1);
  const satPct = Math.round(settings.saturation * 1.8);
  const tintOpacity = (settings.tint / 100).toFixed(2);
  const isLightGlass = resolveAppearanceTextColors(settings).polarity === "light";

  return (
    <div className="mlocker-backdrop-root" aria-hidden="true">
      {hasImage && imageUrl && (
        <div
          className="mlocker-backdrop-img"
          style={{
            backgroundImage: `url("${imageUrl.replace(/"/g, "")}")`,
            filter: `blur(${blurPx}px) saturate(${satPct}%)`,
            transform: Number(blurPx) > 0 ? "scale(1.04)" : undefined,
          }}
        />
      )}
      <div
        className="mlocker-backdrop-tint"
        style={{
          background: tintColor ?? (isLightGlass ? "#F8FAFC" : "#0B0D14"),
          opacity: hasImage
            ? Number(tintOpacity) * (settings.glassmorphism ? 0.48 : 0.68)
            : Number(tintOpacity) * 0.42,
        }}
      />
      {hasImage && settings.glassmorphism && (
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
