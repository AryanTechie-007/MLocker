"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api-client";
import { justReleased, reminderKey, type ScheduleEntry } from "@/lib/domain/up-next";
import { findDueReleases, isWithinQuietHours } from "@/lib/domain/release-alerts";
import {
  markSeen,
  readDismissedAlerts,
  readQuietHours,
  readSeen,
  readSnoozes,
  remindersEnabled,
  REMINDERS_EVENT,
} from "@/lib/release-reminders";

const CHECK_EVERY_MS = 30 * 60 * 1000;

interface CustomReleaseRow {
  id: string;
  title: string;
  scheduledAt: string;
  notes: string | null;
}

/**
 * While the app is open, checks every 30 minutes for episodes, games, and
 * custom release-calendar alerts that are due — respecting Quiet Hours,
 * Snoozes, and Dismissed alerts.
 */
export default function ReleaseReminders() {
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    async function check() {
      if (!remindersEnabled()) return;
      const nowMs = Date.now();
      const localHour = new Date(nowMs).getHours();
      const quietHours = readQuietHours();
      if (isWithinQuietHours(localHour, quietHours)) return;

      const seen = new Set(readSeen());
      const dismissed = new Set(readDismissedAlerts());
      const snoozes = readSnoozes(nowMs);
      const newlySeen: string[] = [];

      try {
        const data = await apiFetch<{ upcoming: ScheduleEntry[] }>("/api/up-next", {
          skipAuthRedirect: true,
        });
        if (cancelled || !remindersEnabled()) return;
        const fresh = justReleased(data.upcoming || []).filter((e) => {
          const key = reminderKey(e);
          return !seen.has(key) && !dismissed.has(key) && !(snoozes[key] && snoozes[key] > nowMs);
        });
        for (const entry of fresh.slice(0, 5)) {
          const key = reminderKey(entry);
          const n = new Notification(`${entry.title} is out`, {
            body: entry.label,
            tag: key,
            icon: entry.posterUrl || undefined,
          });
          n.onclick = () => {
            window.focus();
            routerRef.current.push(`/media/${encodeURIComponent(entry.itemId)}`);
          };
          newlySeen.push(key);
        }
      } catch {
        // Signed out or offline: try again next round.
      }

      try {
        const rel = await apiFetch<{ releases: CustomReleaseRow[] }>("/api/releases", {
          skipAuthRedirect: true,
        });
        if (cancelled || !remindersEnabled()) return;
        const evaluated = findDueReleases(
          (rel.releases || []).map((r) => ({
            id: r.id,
            title: r.title,
            scheduledAtMs: new Date(r.scheduledAt).getTime(),
            notes: r.notes,
          })),
          nowMs,
          dismissed,
          snoozes,
          quietHours,
          localHour
        );
        for (const alert of evaluated.due.slice(0, 5)) {
          const key = `release:${alert.id}`;
          if (seen.has(key)) continue;
          const n = new Notification(`${alert.title} release alert`, {
            body: alert.notes || (alert.urgency === "overdue" ? "Scheduled release has passed" : "Releasing today"),
            tag: key,
          });
          n.onclick = () => {
            window.focus();
            routerRef.current.push("/discover");
          };
          newlySeen.push(key);
        }
      } catch {
        // Signed out or offline: skip custom calendar alerts cleanly.
      }

      markSeen(newlySeen);
    }

    function restart() {
      if (timer) clearInterval(timer);
      timer = null;
      if (!remindersEnabled()) return;
      void check();
      timer = setInterval(check, CHECK_EVERY_MS);
    }

    restart();
    window.addEventListener(REMINDERS_EVENT, restart);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener(REMINDERS_EVENT, restart);
    };
  }, []);

  return null;
}
