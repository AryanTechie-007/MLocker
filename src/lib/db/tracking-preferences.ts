import { TrackingPreferencesSchema, type TrackingPreferencesInput as TrackingPreferences } from "@/lib/domain/validation";

export const DEFAULT_TRACKING_PREFERENCES: TrackingPreferences = {
  enabled: true,
  autoAccumulateGameHours: false,
};

/** Parses the JSON stored in User.trackingPreferences; anything invalid falls back to defaults. */
export function parseTrackingPreferences(raw: string | null | undefined): TrackingPreferences {
  if (!raw) return { ...DEFAULT_TRACKING_PREFERENCES };
  try {
    const parsed = TrackingPreferencesSchema.safeParse({
      ...DEFAULT_TRACKING_PREFERENCES,
      ...JSON.parse(raw),
    });
    return parsed.success ? parsed.data : { ...DEFAULT_TRACKING_PREFERENCES };
  } catch {
    return { ...DEFAULT_TRACKING_PREFERENCES };
  }
}

interface UserPrefsReader {
  user: {
    findUnique(args: {
      where: { id: string };
      select: { trackingPreferences: true };
    }): Promise<{ trackingPreferences: string | null } | null>;
  };
}

export async function getTrackingPreferences(
  db: UserPrefsReader,
  userId: string
): Promise<TrackingPreferences> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { trackingPreferences: true },
  });
  return parseTrackingPreferences(user?.trackingPreferences);
}

/** Hours credited to a game for a finished session, rounded to hundredths. */
export function sessionHours(activeSeconds: number): number {
  return Math.round(Math.max(0, activeSeconds) / 36) / 100;
}
