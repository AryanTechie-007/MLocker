/**
 * Pure domain exporters for ranked Collections / Lists (Markdown & XSS-safe HTML).
 * Zero Next.js, Electron, or Prisma imports.
 */

export interface CollectionExportItem {
  order: number;
  title: string;
  mediaType: string;
  year?: number | null;
  rating?: number | null;
  status?: string | null;
  overview?: string | null;
}

export interface CollectionExportInput {
  name: string;
  description?: string | null;
  items: CollectionExportItem[];
  generatedAt?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatType(mediaType: string): string {
  const lower = mediaType.toLowerCase();
  if (lower === "tv") return "TV Show";
  if (lower === "novel" || lower === "book") return "Book";
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function slugifyCollectionName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "mlocker-collection"
  );
}

export function exportCollectionMarkdown(input: CollectionExportInput): string {
  const lines: string[] = [];
  lines.push(`# ${input.name}`);
  if (input.description?.trim()) {
    lines.push("", input.description.trim());
  }
  lines.push("", `_${input.items.length} ${input.items.length === 1 ? "title" : "titles"} · Exported from MLocker_`, "");

  input.items.forEach((item, idx) => {
    const meta: string[] = [formatType(item.mediaType)];
    if (item.year) meta.push(String(item.year));
    if (typeof item.rating === "number" && item.rating > 0) meta.push(`★ ${item.rating}/10`);
    if (item.status) meta.push(item.status.replace(/_/g, " "));
    lines.push(`${idx + 1}. **${item.title}** — ${meta.join(" · ")}`);
  });

  lines.push("");
  return lines.join("\n");
}

export function exportCollectionHtml(input: CollectionExportInput): string {
  const rows = input.items
    .map((item, idx) => {
      const metaParts = [formatType(item.mediaType)];
      if (item.year) metaParts.push(String(item.year));
      if (typeof item.rating === "number" && item.rating > 0) metaParts.push(`★ ${item.rating}/10`);
      if (item.status) metaParts.push(item.status.replace(/_/g, " "));
      return `      <li>
        <span class="rank">${idx + 1}</span>
        <div class="info">
          <div class="title">${escapeHtml(item.title)}</div>
          <div class="meta">${escapeHtml(metaParts.join(" · "))}</div>
        </div>
      </li>`;
    })
    .join("\n");

  const desc = input.description?.trim()
    ? `<p class="desc">${escapeHtml(input.description.trim())}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(input.name)} — MLocker</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #171614; color: #EAE5DB; padding: 36px 20px; }
    main { max-width: 720px; margin: 0 auto; }
    .brand { font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: #C9A66B; font-weight: 700; margin-bottom: 8px; }
    h1 { margin: 0 0 8px; font-size: 32px; letter-spacing: -0.02em; }
    .desc { color: #A49D91; margin: 0 0 22px; line-height: 1.5; }
    ol { list-style: none; padding: 0; margin: 22px 0 0; display: grid; gap: 10px; }
    li { display: flex; gap: 14px; align-items: center; background: #24221F; border: 1px solid #38352F; border-radius: 10px; padding: 12px 16px; }
    .rank { font-family: ui-monospace, monospace; font-weight: 700; color: #C9A66B; width: 28px; text-align: right; flex-shrink: 0; }
    .title { font-weight: 600; font-size: 15px; }
    .meta { font-size: 12px; color: #A49D91; margin-top: 2px; text-transform: capitalize; }
    footer { margin-top: 28px; font-size: 12px; color: #777166; }
  </style>
</head>
<body>
  <main>
    <div class="brand">MLocker Collection</div>
    <h1>${escapeHtml(input.name)}</h1>
    ${desc}
    <ol>
${rows}
    </ol>
    <footer>${input.items.length} ${input.items.length === 1 ? "title" : "titles"} · Exported from MLocker</footer>
  </main>
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// v5.5.0 Portable .mlcollection.json / .mlstats.json & Friend Comparison
// ---------------------------------------------------------------------------

import { z } from "zod";

export const PortableCollectionItemSchema = z.object({
  order: z.number().int().min(0).default(0),
  title: z.string().trim().min(1).max(400),
  mediaType: z.string().trim().min(1).max(32),
  year: z.number().int().min(1800).max(2200).nullable().optional(),
  rating: z.number().min(0).max(10).nullable().optional(),
  status: z.string().trim().max(40).nullable().optional(),
});

export const PortableCollectionSchema = z.object({
  format: z.literal("mlocker-collection"),
  version: z.literal(1),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  exportedAt: z.string().optional(),
  items: z.array(PortableCollectionItemSchema).max(1000),
});
export type PortableCollectionFile = z.infer<typeof PortableCollectionSchema>;

export const PortableStatsTitleSchema = z.object({
  title: z.string().trim().min(1).max(400),
  mediaType: z.string().trim().min(1).max(32),
  status: z.string().trim().max(40).default("plan_to_consume"),
  rating: z.number().min(0).max(10).nullable().optional(),
});

export const PortableStatsSchema = z.object({
  format: z.literal("mlocker-stats"),
  version: z.literal(1),
  displayName: z.string().trim().min(1).max(80),
  totalTitles: z.number().int().min(0),
  completedCount: z.number().int().min(0),
  averageRating: z.number().min(0).max(10).nullable().optional(),
  activeHours: z.number().min(0).default(0),
  topGenres: z.array(z.string()).max(10).default([]),
  titles: z.array(PortableStatsTitleSchema).max(5000).default([]),
});
export type PortableStatsFile = z.infer<typeof PortableStatsSchema>;

export interface FriendStatsComparison {
  friendName: string;
  overlapPercent: number;
  sharedCount: number;
  sharedTitles: string[];
  sharedBacklogPicks: string[];
  ratingSplits: { title: string; yourRating: number; friendRating: number; diff: number }[];
}

function normTitleKey(mediaType: string, title: string): string {
  const cat = mediaType.toLowerCase() === "book" ? "novel" : mediaType.toLowerCase();
  const clean = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${cat}|${clean}`;
}

export function exportCollectionJson(input: CollectionExportInput): string {
  const payload: PortableCollectionFile = {
    format: "mlocker-collection",
    version: 1,
    name: input.name,
    description: input.description ?? null,
    exportedAt: input.generatedAt ?? new Date().toISOString(),
    items: input.items.map((item, idx) => ({
      order: item.order ?? idx,
      title: item.title,
      mediaType: item.mediaType,
      year: item.year ?? null,
      rating: item.rating ?? null,
      status: item.status ?? null,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function parsePortableCollection(rawJson: string): PortableCollectionFile | null {
  try {
    const parsed = PortableCollectionSchema.safeParse(JSON.parse(rawJson));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function parsePortableStats(rawJson: string): PortableStatsFile | null {
  try {
    const parsed = PortableStatsSchema.safeParse(JSON.parse(rawJson));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function compareStatsSnapshots(
  mine: PortableStatsFile,
  friend: PortableStatsFile
): FriendStatsComparison {
  const myByKey = new Map(mine.titles.map((t) => [normTitleKey(t.mediaType, t.title), t]));
  const friendByKey = new Map(friend.titles.map((t) => [normTitleKey(t.mediaType, t.title), t]));

  const unionSize = new Set([...myByKey.keys(), ...friendByKey.keys()]).size;
  const sharedTitles: string[] = [];
  const sharedBacklogPicks: string[] = [];
  const ratingSplits: { title: string; yourRating: number; friendRating: number; diff: number }[] = [];

  for (const [key, myItem] of myByKey.entries()) {
    const frItem = friendByKey.get(key);
    if (!frItem) continue;
    sharedTitles.push(myItem.title);
    if (myItem.status === "plan_to_consume" && frItem.status === "plan_to_consume") {
      sharedBacklogPicks.push(myItem.title);
    }
    if (typeof myItem.rating === "number" && typeof frItem.rating === "number") {
      const diff = Math.round(Math.abs(myItem.rating - frItem.rating) * 10) / 10;
      ratingSplits.push({
        title: myItem.title,
        yourRating: myItem.rating,
        friendRating: frItem.rating,
        diff,
      });
    }
  }

  ratingSplits.sort((a, b) => b.diff - a.diff || a.title.localeCompare(b.title));
  const overlapPercent = unionSize > 0 ? Math.round((sharedTitles.length / unionSize) * 100) : 0;

  return {
    friendName: friend.displayName,
    overlapPercent,
    sharedCount: sharedTitles.length,
    sharedTitles: sharedTitles.sort((a, b) => a.localeCompare(b)),
    sharedBacklogPicks: sharedBacklogPicks.sort((a, b) => a.localeCompare(b)),
    ratingSplits: ratingSplits.slice(0, 5),
  };
}
