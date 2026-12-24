import { z } from "zod";

/**
 * Pure Domain: Personal Reviews, Structured Sub-Ratings & Media Journal.
 */

export const RATING_CRITERIA_BY_TYPE: Record<string, { key: string; label: string }[]> = {
  movie: [
    { key: "story", label: "Story" },
    { key: "characters", label: "Characters" },
    { key: "visuals", label: "Visuals" },
    { key: "soundtrack", label: "Soundtrack" },
    { key: "pacing", label: "Pacing" },
    { key: "emotionalImpact", label: "Emotional Impact" },
  ],
  tv: [
    { key: "story", label: "Story" },
    { key: "characters", label: "Characters" },
    { key: "visuals", label: "Visuals" },
    { key: "soundtrack", label: "Soundtrack" },
    { key: "pacing", label: "Pacing" },
    { key: "worldbuilding", label: "Worldbuilding" },
  ],
  anime: [
    { key: "story", label: "Story" },
    { key: "characters", label: "Characters" },
    { key: "visuals", label: "Animation / Visuals" },
    { key: "soundtrack", label: "Soundtrack" },
    { key: "pacing", label: "Pacing" },
    { key: "emotionalImpact", label: "Emotional Impact" },
  ],
  manga: [
    { key: "story", label: "Story" },
    { key: "characters", label: "Characters" },
    { key: "visuals", label: "Art Style" },
    { key: "pacing", label: "Pacing" },
    { key: "worldbuilding", label: "Worldbuilding" },
    { key: "emotionalImpact", label: "Emotional Impact" },
  ],
  game: [
    { key: "gameplay", label: "Gameplay" },
    { key: "story", label: "Story" },
    { key: "characters", label: "Characters" },
    { key: "visuals", label: "Visuals" },
    { key: "soundtrack", label: "Soundtrack" },
    { key: "worldbuilding", label: "Worldbuilding" },
  ],
  novel: [
    { key: "story", label: "Story" },
    { key: "characters", label: "Characters" },
    { key: "pacing", label: "Pacing" },
    { key: "worldbuilding", label: "Worldbuilding" },
    { key: "emotionalImpact", label: "Emotional Impact" },
  ],
};

export const JOURNAL_ENTRY_TYPES = [
  "note",
  "quote",
  "scene",
  "review",
  "milestone",
  "rewatch",
] as const;
export type JournalEntryType = (typeof JOURNAL_ENTRY_TYPES)[number];

export const StructuredRatingsSchema = z.record(
  z.string().max(40),
  z.number().min(0).max(10)
);

export const CreateJournalEntrySchema = z.object({
  entryType: z.enum(JOURNAL_ENTRY_TYPES).default("note"),
  unitLabel: z.string().trim().max(40).nullable().optional(),
  title: z.string().trim().max(160).nullable().optional(),
  body: z.string().trim().min(1, "Body is required").max(10000),
  isSpoiler: z.boolean().default(false),
});

export const UpdateJournalEntrySchema = CreateJournalEntrySchema.partial();

export function parseStructuredRatings(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = StructuredRatingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function averageStructuredRating(ratings: Record<string, number>): number | null {
  const vals = Object.values(ratings).filter((v) => typeof v === "number" && v > 0 && v <= 10);
  if (vals.length === 0) return null;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
}

export function compareRatingsDelta(
  history: { rating: number | null; recordedAt: string | Date; isRewatch?: boolean }[]
): { first: number | null; latest: number | null; delta: number | null } {
  const rated = history
    .filter((h): h is { rating: number; recordedAt: string | Date; isRewatch?: boolean } => typeof h.rating === "number" && h.rating > 0)
    .slice()
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());
  if (rated.length === 0) return { first: null, latest: null, delta: null };
  const first = rated[0].rating;
  const latest = rated[rated.length - 1].rating;
  return { first, latest, delta: Math.round((latest - first) * 10) / 10 };
}
