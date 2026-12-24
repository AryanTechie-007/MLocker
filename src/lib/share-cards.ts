"use client";

import type { TasteProfileResult } from "@/lib/domain/taste-profile";
import { getCategoryColor, getThemePalette } from "@/lib/domain/themes";
import type { UserMediaItem } from "@/lib/types";
import { getMediaTypeLabel } from "@/lib/media-display";

export type ShareCardFormat = "square" | "story";

function getActivePalette() {
  if (typeof document === "undefined") return getThemePalette("midnight-amber");
  return getThemePalette(document.documentElement.dataset.theme);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    } else {
      current = test;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines && words.length > 0) {
    const joined = lines.join(" ");
    if (joined.length < text.length) {
      lines[maxLines - 1] = lines[maxLines - 1].replace(/\.*$/, "") + "…";
    }
  }
  return lines;
}

function loadPosterCors(url: string | null): Promise<HTMLImageElement | null> {
  if (!url || !/^https?:\/\//.test(url)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function triggerDownload(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("Could not encode PNG image"));
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        resolve();
      }, "image/png");
    } catch (err) {
      reject(err);
    }
  });
}

export async function downloadTasteCardPng(
  profile: TasteProfileResult,
  format: ShareCardFormat,
  displayName?: string | null
): Promise<void> {
  const palette = getActivePalette();
  const width = 1080;
  const height = format === "story" ? 1920 : 1080;
  const pad = format === "story" ? 84 : 72;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  // Background
  ctx.fillStyle = palette.bgPrimary;
  ctx.fillRect(0, 0, width, height);

  // Outer editorial frame
  roundRect(ctx, 36, 36, width - 72, height - 72, 24);
  ctx.fillStyle = palette.bgCard;
  ctx.fill();
  ctx.strokeStyle = palette.borderSubtle;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Subtle brass accent bar at top
  ctx.fillStyle = palette.accent;
  roundRect(ctx, pad, format === "story" ? 110 : 88, 72, 6, 3);
  ctx.fill();

  let y = format === "story" ? 156 : 128;

  ctx.fillStyle = palette.accent;
  ctx.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `MEDIA PERSONALITY · ${profile.totalTitles} TITLES${displayName ? ` · @${displayName.toUpperCase()}` : ""}`,
    pad,
    y
  );

  y += format === "story" ? 86 : 70;
  ctx.fillStyle = palette.textPrimary;
  ctx.font = `800 ${format === "story" ? 68 : 56}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.fillText(profile.archetype.name, pad, y);

  y += format === "story" ? 56 : 44;
  ctx.fillStyle = palette.textSecondary;
  ctx.font = `400 ${format === "story" ? 30 : 25}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const descLines = wrapText(ctx, profile.archetype.description, width - pad * 2, 3);
  for (const line of descLines) {
    ctx.fillText(line, pad, y);
    y += format === "story" ? 42 : 34;
  }

  y += format === "story" ? 48 : 26;
  ctx.fillStyle = palette.textMuted;
  ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("GENRE DNA", pad, y);
  y += format === "story" ? 36 : 28;

  const maxGenres = format === "story" ? 8 : 6;
  const barW = width - pad * 2;
  const rowGap = format === "story" ? 86 : 62;
  for (const g of profile.genreDna.slice(0, maxGenres)) {
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `600 ${format === "story" ? 28 : 23}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(g.label, pad, y);

    ctx.fillStyle = palette.accent;
    ctx.font = `600 ${format === "story" ? 26 : 22}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const pctText = `${g.sharePercent}%`;
    const tw = ctx.measureText(pctText).width;
    ctx.fillText(pctText, width - pad - tw, y);

    roundRect(ctx, pad, y + 14, barW, format === "story" ? 16 : 12, 6);
    ctx.fillStyle = palette.bgPrimary;
    ctx.fill();

    const fillW = Math.max(12, Math.round((Math.min(100, g.barPercent) / 100) * barW));
    roundRect(ctx, pad, y + 14, fillW, format === "story" ? 16 : 12, 6);
    ctx.fillStyle = palette.accent;
    ctx.fill();

    y += rowGap;
  }

  // Footer meta pill
  const footerBoxY = height - (format === "story" ? 270 : 196);
  roundRect(ctx, pad, footerBoxY, width - pad * 2, 92, 14);
  ctx.fillStyle = palette.bgElevated;
  ctx.fill();
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = palette.textSecondary;
  ctx.font = "500 22px -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif";
  const avg = profile.ratingPersonality.average !== null ? ` (${profile.ratingPersonality.average}/10)` : "";
  ctx.fillText(
    `Rating Style: ${profile.ratingPersonality.label}${avg}`,
    pad + 28,
    footerBoxY + 54
  );

  const favLabel = `Favourite: ${(profile.favouriteMedium ?? "Mixed").toUpperCase()}`;
  ctx.fillStyle = palette.accent;
  ctx.font = "600 20px ui-monospace, SFMono-Regular, Menlo, monospace";
  const fw = ctx.measureText(favLabel).width;
  ctx.fillText(favLabel, width - pad - 28 - fw, footerBoxY + 54);

  // Subtle MLocker brand mark footer
  ctx.fillStyle = palette.textMuted;
  ctx.font = "600 20px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("MLocker · Local-First Media Archive", pad, height - 74);

  const name = `mlocker-taste-${format}.png`;
  await triggerDownload(canvas, name);
}

export async function downloadTopTenCardPng(
  items: UserMediaItem[],
  format: ShareCardFormat,
  displayName?: string | null
): Promise<void> {
  const top = items.slice(0, 10);
  if (top.length === 0) throw new Error("Add or rate titles before exporting Top 10");

  const palette = getActivePalette();
  const width = 1080;
  const height = format === "story" ? 1920 : 1080;
  const pad = format === "story" ? 68 : 56;

  const posters = await Promise.all(top.map((item) => loadPosterCors(item.posterUrl)));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  ctx.fillStyle = palette.bgPrimary;
  ctx.fillRect(0, 0, width, height);

  roundRect(ctx, 28, 28, width - 56, height - 56, 22);
  ctx.fillStyle = palette.bgCard;
  ctx.fill();
  ctx.strokeStyle = palette.borderSubtle;
  ctx.lineWidth = 2;
  ctx.stroke();

  let y = format === "story" ? 108 : 88;
  ctx.fillStyle = palette.accent;
  ctx.font = "600 20px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `TOP ${top.length} FAVOURITES${displayName ? ` · @${displayName.toUpperCase()}` : ""}`,
    pad,
    y
  );

  y += format === "story" ? 68 : 54;
  ctx.fillStyle = palette.textPrimary;
  ctx.font = `800 ${format === "story" ? 56 : 44}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.fillText("My Archive Hall of Fame", pad, y);

  y += format === "story" ? 48 : 34;

  // 2-column × 5-row editorial list (works cleanly for both Square & Story!)
  const cols = 2;
  const gapX = 22;
  const gapY = format === "story" ? 26 : 16;
  const availW = width - pad * 2;
  const availH = height - y - (format === "story" ? 130 : 100);
  const cardW = Math.floor((availW - gapX) / cols);
  const cardH = Math.floor((availH - gapY * 4) / 5);

  for (let i = 0; i < top.length; i++) {
    const item = top[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cardW + gapX);
    const cy = y + row * (cardH + gapY);
    const catColor = getCategoryColor(item.mediaType);

    roundRect(ctx, x, cy, cardW, cardH, 12);
    ctx.fillStyle = palette.bgElevated;
    ctx.fill();
    ctx.strokeStyle = palette.borderSubtle;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Poster thumb
    const thumbH = cardH - 20;
    const thumbW = Math.round(thumbH * (2 / 3));
    const tx = x + 10;
    const ty = cy + 10;

    ctx.save();
    roundRect(ctx, tx, ty, thumbW, thumbH, 8);
    ctx.clip();
    const img = posters[i];
    if (img) {
      ctx.drawImage(img, tx, ty, thumbW, thumbH);
    } else {
      const grad = ctx.createLinearGradient(tx, ty, tx + thumbW, ty + thumbH);
      grad.addColorStop(0, palette.bgHover);
      grad.addColorStop(1, palette.bgPrimary);
      ctx.fillStyle = grad;
      ctx.fillRect(tx, ty, thumbW, thumbH);
      ctx.fillStyle = catColor;
      ctx.font = "700 28px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(`#${i + 1}`, tx + 12, ty + thumbH / 2 + 10);
    }
    ctx.restore();

    // Text column
    const textX = tx + thumbW + 16;
    const maxTextW = cardW - thumbW - 36;

    ctx.fillStyle = palette.accent;
    ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(`#${i + 1}`, textX, cy + 34);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 ${format === "story" ? 23 : 20}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    const titleLines = wrapText(ctx, item.title, maxTextW, 2);
    let lineY = cy + (format === "story" ? 68 : 60);
    for (const tl of titleLines) {
      ctx.fillText(tl, textX, lineY);
      lineY += format === "story" ? 29 : 25;
    }

    ctx.fillStyle = catColor;
    ctx.font = "600 16px ui-monospace, SFMono-Regular, Menlo, monospace";
    const meta = [getMediaTypeLabel(item.mediaType), item.rating ? `★ ${item.rating}` : null]
      .filter(Boolean)
      .join(" · ");
    ctx.fillText(meta, textX, cy + cardH - 18);
  }

  ctx.fillStyle = palette.textMuted;
  ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("MLocker · Local-First Media Archive", pad, height - 58);

  await triggerDownload(canvas, `mlocker-top10-${format}.png`);
}
