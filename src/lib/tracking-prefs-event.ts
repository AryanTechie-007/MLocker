/** Window event fired when tracking preferences change in Settings. */
export const TRACKING_PREFS_EVENT = "mlocker:tracking-preferences";

export interface TrackingPrefsEventDetail {
  enabled: boolean;
  autoAccumulateGameHours: boolean;
}

export function announceTrackingPrefs(detail: TrackingPrefsEventDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<TrackingPrefsEventDetail>(TRACKING_PREFS_EVENT, { detail }));
}
