"use client";

import { useEffect, useState } from "react";
import {
  APPEARANCE_CHANGED_EVENT,
  DEFAULT_APPEARANCE,
  applyAppearanceToDocument,
  loadAppearanceSettings,
  loadBackdropImageDataUrl,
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
          background: tintColor ?? "var(--bg-primary)",
          opacity: hasImage ? Number(tintOpacity) * 0.72 : Number(tintOpacity) * 0.42,
        }}
      />
    </div>
  );
}
