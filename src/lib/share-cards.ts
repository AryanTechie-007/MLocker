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
    `MEDIA PERSONALITY · ${profile.totalTitles} TITLES${displayName ? ` · ${displayName.toUpperCase()}` : ""}`,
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
    `TOP ${top.length} FAVOURITES${displayName ? ` · ${displayName.toUpperCase()}` : ""}`,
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

function drawBookmarkMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  accent: string,
  bg: string
) {
  const s = size / 256;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  roundRect(ctx, 8, 8, 240, 240, 56);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(68, 42);
  ctx.lineTo(188, 42);
  ctx.lineTo(188, 214);
  ctx.lineTo(128, 172);
  ctx.lineTo(68, 214);
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(85, 150);
  ctx.lineTo(85, 66);
  ctx.lineTo(106, 66);
  ctx.lineTo(128, 106);
  ctx.lineTo(150, 66);
  ctx.lineTo(171, 66);
  ctx.lineTo(171, 150);
  ctx.lineTo(150, 150);
  ctx.lineTo(150, 102);
  ctx.lineTo(128, 139);
  ctx.lineTo(106, 102);
  ctx.lineTo(106, 150);
  ctx.closePath();
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.restore();
}

export interface CollectionCardInput {
  name: string;
  description?: string | null;
  items: {
    title: string;
    mediaType: string;
    rating?: number | null;
    posterUrl?: string | null;
  }[];
}

export async function downloadCollectionCardPng(
  collection: CollectionCardInput,
  format: ShareCardFormat,
  displayName?: string | null
): Promise<void> {
  const palette = getActivePalette();
  const width = 1080;
  const height = format === "story" ? 1920 : 1080;
  const pad = format === "story" ? 80 : 68;
  const maxItems = format === "story" ? 10 : 8;
  const listed = collection.items.slice(0, maxItems);

  const posters = await Promise.all(
    listed.map((i) => loadPosterCors(i.posterUrl ?? null))
  );

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  ctx.fillStyle = palette.bgPrimary;
  ctx.fillRect(0, 0, width, height);
  roundRect(ctx, pad - 24, pad - 24, width - (pad - 24) * 2, height - (pad - 24) * 2, 24);
  ctx.fillStyle = palette.bgCard;
  ctx.fill();
  ctx.strokeStyle = palette.borderSubtle;
  ctx.lineWidth = 2;
  ctx.stroke();

  drawBookmarkMark(ctx, pad, pad - 6, 44, palette.accent, palette.bgSidebar);
  ctx.fillStyle = palette.accent;
  ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `RANKED COLLECTION${displayName ? ` · ${displayName}` : ""}`,
    pad + 58,
    pad + 24
  );

  let y = pad + 88;
  ctx.fillStyle = palette.textPrimary;
  ctx.font = '800 50px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const nameLines = wrapText(ctx, collection.name, width - pad * 2, 2);
  for (const line of nameLines) {
    ctx.fillText(line, pad, y);
    y += 58;
  }

  if (collection.description?.trim()) {
    ctx.fillStyle = palette.textSecondary;
    ctx.font = '400 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    for (const line of wrapText(ctx, collection.description.trim(), width - pad * 2, 2)) {
      ctx.fillText(line, pad, y + 6);
      y += 32;
    }
  }

  y += 26;
  const cols = 2;
  const rows = Math.max(1, Math.ceil(listed.length / cols));
  const gapX = 20;
  const gapY = 18;
  const cardW = (width - pad * 2 - gapX) / cols;
  const availH = height - y - 108;
  const cardH = Math.min(165, Math.floor((availH - gapY * (rows - 1)) / rows));

  for (let i = 0; i < listed.length; i++) {
    const item = listed[i];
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

    const thumbH = cardH - 18;
    const thumbW = Math.round(thumbH * (2 / 3));
    ctx.save();
    roundRect(ctx, x + 9, cy + 9, thumbW, thumbH, 7);
    ctx.clip();
    const img = posters[i];
    if (img) {
      ctx.drawImage(img, x + 9, cy + 9, thumbW, thumbH);
    } else {
      ctx.fillStyle = palette.bgHover;
      ctx.fillRect(x + 9, cy + 9, thumbW, thumbH);
      ctx.fillStyle = catColor;
      ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(`#${i + 1}`, x + 18, cy + thumbH / 2 + 12);
    }
    ctx.restore();

    const tx = x + thumbW + 22;
    const maxW = cardW - thumbW - 34;
    ctx.fillStyle = palette.accent;
    ctx.font = "700 17px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(`#${i + 1}`, tx, cy + 32);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = '700 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    let ly = cy + 60;
    for (const tl of wrapText(ctx, item.title, maxW, 2)) {
      ctx.fillText(tl, tx, ly);
      ly += 24;
    }

    ctx.fillStyle = catColor;
    ctx.font = "600 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(
      [getMediaTypeLabel(item.mediaType), item.rating ? `★ ${item.rating}` : null]
        .filter(Boolean)
        .join(" · "),
      tx,
      cy + cardH - 16
    );
  }

  ctx.fillStyle = palette.textMuted;
  ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `${collection.items.length} ${collection.items.length === 1 ? "title" : "titles"} · MLocker v2.0`,
    pad,
    height - 56
  );

  const safeSlug = collection.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32) || "list";
  await triggerDownload(canvas, `mlocker-list-${safeSlug}-${format}.png`);
}

export interface RecapCardInput {
  periodLabel: string; // e.g. "December 2026" or "2026 Year in Review"
  totalTitles: number;
  completedCount: number;
  activeHours: number;
  averageRating: number | null;
  topGenre?: string | null;
  highlights: { title: string; mediaType: string; rating?: number | null }[];
}

export async function downloadRecapCardPng(
  recap: RecapCardInput,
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

  ctx.fillStyle = palette.bgPrimary;
  ctx.fillRect(0, 0, width, height);
  roundRect(ctx, pad - 24, pad - 24, width - (pad - 24) * 2, height - (pad - 24) * 2, 24);
  ctx.fillStyle = palette.bgCard;
  ctx.fill();
  ctx.strokeStyle = palette.borderSubtle;
  ctx.lineWidth = 2;
  ctx.stroke();

  drawBookmarkMark(ctx, pad, pad - 6, 48, palette.accent, palette.bgSidebar);
  ctx.fillStyle = palette.accent;
  ctx.font = "700 21px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `MLOCKER RECAP${displayName ? ` · ${displayName}` : ""}`,
    pad + 64,
    pad + 26
  );

  let y = pad + 108;
  ctx.fillStyle = palette.textPrimary;
  ctx.font = '800 58px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(recap.periodLabel, pad, y);
  y += 46;

  if (recap.topGenre) {
    ctx.fillStyle = palette.textSecondary;
    ctx.font = '500 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(`Signature genre: ${recap.topGenre}`, pad, y);
    y += 42;
  }

  // 2×2 KPI grid
  const kpis = [
    { label: "LIBRARY TITLES", value: String(recap.totalTitles), color: palette.textPrimary },
    { label: "COMPLETED", value: String(recap.completedCount), color: palette.success },
    { label: "TRACKED HOURS", value: `${recap.activeHours.toFixed(1)}h`, color: palette.accent },
    {
      label: "AVG RATING",
      value: recap.averageRating !== null ? `${recap.averageRating.toFixed(1)} / 10` : "—",
      color: palette.warning,
    },
  ];
  const gap = 20;
  const kW = (width - pad * 2 - gap) / 2;
  const kH = format === "story" ? 168 : 138;
  kpis.forEach((k, idx) => {
    const cx = pad + (idx % 2) * (kW + gap);
    const cy = y + Math.floor(idx / 2) * (kH + gap);
    roundRect(ctx, cx, cy, kW, kH, 16);
    ctx.fillStyle = palette.bgElevated;
    ctx.fill();
    ctx.strokeStyle = palette.borderSubtle;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = palette.textMuted;
    ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(k.label, cx + 26, cy + 44);
    ctx.fillStyle = k.color;
    ctx.font = `800 ${format === "story" ? 56 : 48}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(k.value, cx + 26, cy + (format === "story" ? 120 : 102));
  });

  y += kH * 2 + gap + 52;
  ctx.fillStyle = palette.textMuted;
  ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("STANDOUT HIGHLIGHTS", pad, y);
  y += 22;

  const shown = recap.highlights.slice(0, format === "story" ? 6 : 4);
  shown.forEach((h, idx) => {
    const rowH = format === "story" ? 78 : 60;
    roundRect(ctx, pad, y, width - pad * 2, rowH, 12);
    ctx.fillStyle = palette.bgSidebar;
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(`0${idx + 1}`, pad + 20, y + rowH / 2 + 8);
    ctx.fillStyle = palette.textPrimary;
    ctx.font = '600 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const [t] = wrapText(ctx, h.title, width - pad * 2 - 220, 1);
    ctx.fillText(t, pad + 68, y + rowH / 2 + 8);
    ctx.fillStyle = getCategoryColor(h.mediaType);
    ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
    const meta = h.rating ? `★ ${h.rating}` : getMediaTypeLabel(h.mediaType);
    const mw = ctx.measureText(meta).width;
    ctx.fillText(meta, width - pad - mw - 20, y + rowH / 2 + 6);
    y += rowH + 14;
  });

  ctx.fillStyle = palette.textMuted;
  ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("MLocker · 100% Local-First Media Archive", pad, height - 58);

  const safePeriod = recap.periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  await triggerDownload(canvas, `mlocker-recap-${safePeriod}-${format}.png`);
}

export interface ShareableBadgeInput {
  id: string;
  name: string;
  description: string;
  tier: "bronze" | "silver" | "gold" | "legend";
  level: number;
  xp: number;
  username?: string;
}

const BADGE_TIER_COLORS: Record<ShareableBadgeInput["tier"], string> = {
  bronze: "#C58B61",
  silver: "#B5C0CC",
  gold: "#E2BE68",
  legend: "#C792EA",
};

/**
 * Exports a crisp 1080×1080 shareable achievement badge PNG card using the active theme.
 */
export async function exportAchievementBadgePng(
  badge: ShareableBadgeInput,
  paletteId?: string
): Promise<void> {
  const palette = getThemePalette(paletteId);
  const tierColor = BADGE_TIER_COLORS[badge.tier];
  const width = 1080;
  const height = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.bgPrimary);
  grad.addColorStop(1, palette.bgSidebar);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative glow ring behind emblem
  const glow = ctx.createRadialGradient(width / 2, 390, 40, width / 2, 390, 320);
  glow.addColorStop(0, `${tierColor}44`);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer card frame
  roundRect(ctx, 56, 56, width - 112, height - 112, 36);
  ctx.strokeStyle = `${tierColor}88`;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Header label
  ctx.fillStyle = palette.textMuted;
  ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
  const topLabel = badge.username
    ? `ACHIEVEMENT UNLOCKED · ${badge.username}`
    : "ACHIEVEMENT UNLOCKED";
  ctx.textAlign = "center";
  ctx.fillText(topLabel, width / 2, 140);

  // Badge hexagon/circle medallion
  ctx.beginPath();
  ctx.arc(width / 2, 390, 150, 0, Math.PI * 2);
  ctx.fillStyle = palette.bgCard;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = tierColor;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(width / 2, 390, 120, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = `${tierColor}66`;
  ctx.stroke();

  // Star glyph inside medallion
  ctx.fillStyle = tierColor;
  ctx.font = "800 112px -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif";
  ctx.fillText("★", width / 2, 430);

  // Tier pill
  const tierText = badge.tier.toUpperCase();
  roundRect(ctx, width / 2 - 96, 578, 192, 48, 24);
  ctx.fillStyle = `${tierColor}28`;
  ctx.fill();
  ctx.strokeStyle = tierColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = tierColor;
  ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(tierText, width / 2, 610);

  // Achievement Name & Description
  ctx.fillStyle = palette.textPrimary;
  ctx.font = "800 62px -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif";
  ctx.fillText(badge.name, width / 2, 712);

  ctx.fillStyle = palette.textSecondary;
  ctx.font = "500 30px -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif";
  const descLines = wrapText(ctx, badge.description, width - 220, 2);
  descLines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, 774 + idx * 42);
  });

  // Footer level & XP bar
  ctx.fillStyle = palette.accent;
  ctx.font = "700 24px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(`LEVEL ${badge.level} · ${badge.xp} XP`, width / 2, 920);

  ctx.fillStyle = palette.textMuted;
  ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("MLocker · Personal Media Archive", width / 2, 976);
  ctx.textAlign = "left";

  const safeId = badge.id.replace(/[^a-z0-9_-]/gi, "-");
  await triggerDownload(canvas, `mlocker-badge-${safeId}.png`);
}
