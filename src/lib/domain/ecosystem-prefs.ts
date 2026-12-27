import { z } from "zod";
import {
  RecommendationFeedbackSchema,
  type RecommendationFeedbackEntry,
} from "./decision-engine";

/**
 * Pure schema & parser for optional local-only ecosystem preferences stored in
 * User.ecosystemPreferences. Zero cloud/telemetry fields.
 */

export function isLoopbackHttpUrl(value: string): boolean {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
  } catch {
    return false;
  }
}

export const EcosystemPreferencesSchema = z.object({
  achievementsEnabled: z.boolean().default(false),
  localAiEnabled: z.boolean().default(false),
  localAiUrl: z
    .string()
    .trim()
    .max(255)
    .refine(isLoopbackHttpUrl, {
      message: "Local AI endpoint must be an http:// loopback URL (127.0.0.1 or localhost).",
    })
    .default("http://127.0.0.1:11434"),
  localAiModel: z.string().trim().max(100).default("llama3.2"),
  pausedTitleIds: z.array(z.string().trim().min(1).max(128)).max(1000).default([]),
  discordRpcEnabled: z.boolean().default(false),
  discordPrivateTitleIds: z.array(z.string().trim().min(1).max(128)).max(1000).default([]),
  idleExclusionMinutes: z.number().int().min(1).max(60).default(1),
  recommendationFeedback: z.array(RecommendationFeedbackSchema).max(500).default([]),
});

export type EcosystemPreferences = z.infer<typeof EcosystemPreferencesSchema>;

export const EcosystemPreferencesPatchSchema = EcosystemPreferencesSchema.partial();

export const DEFAULT_ECOSYSTEM_PREFERENCES: EcosystemPreferences = {
  achievementsEnabled: false,
  localAiEnabled: false,
  localAiUrl: "http://127.0.0.1:11434",
  localAiModel: "llama3.2",
  pausedTitleIds: [],
  discordRpcEnabled: false,
  discordPrivateTitleIds: [],
  idleExclusionMinutes: 1,
  recommendationFeedback: [] as RecommendationFeedbackEntry[],
};

export function parseEcosystemPreferences(raw: string | null | undefined): EcosystemPreferences {
  if (!raw) return { ...DEFAULT_ECOSYSTEM_PREFERENCES };
  try {
    const parsed = EcosystemPreferencesSchema.safeParse({
      ...DEFAULT_ECOSYSTEM_PREFERENCES,
      ...JSON.parse(raw),
    });
    return parsed.success ? parsed.data : { ...DEFAULT_ECOSYSTEM_PREFERENCES };
  } catch {
    return { ...DEFAULT_ECOSYSTEM_PREFERENCES };
  }
}

export const FORMAT_TAGS = [
  "comic",
  "webtoon",
  "light_novel",
  "visual_novel",
  "audiobook",
  "documentary",
  "podcast",
  "web_novel",
] as const;
export type FormatTag = (typeof FORMAT_TAGS)[number];

export const FORMAT_TAG_LABELS: Record<FormatTag, string> = {
  comic: "Comic",
  webtoon: "Webtoon",
  light_novel: "Light Novel",
  visual_novel: "Visual Novel",
  audiobook: "Audiobook",
  documentary: "Documentary",
  podcast: "Podcast",
  web_novel: "Web Novel",
};
