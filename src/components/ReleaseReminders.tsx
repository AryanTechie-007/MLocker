"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api-client";
import { justReleased, reminderKey, type ScheduleEntry } from "@/lib/domain/up-next";
import { markSeen, readSeen, remindersEnabled, REMINDERS_EVENT } from "@/lib/release-reminders";

const CHECK_EVERY_MS = 30 * 60 * 1000;

/**
 * While the app is open, checks every 30 minutes for episodes and games from
 * your library that just came out and shows one notification for each.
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
      try {
        const data = await apiFetch<{ upcoming: ScheduleEntry[] }>("/api/up-next", {
          skipAuthRedirect: true,
        });
        if (cancelled || !remindersEnabled()) return;
        const seen = new Set(readSeen());
        const fresh = justReleased(data.upcoming || []).filter((e) => !seen.has(reminderKey(e)));
        for (const entry of fresh.slice(0, 5)) {
          const n = new Notification(`${entry.title} is out`, {
            body: entry.label,
            tag: reminderKey(entry),
            icon: entry.posterUrl || undefined,
          });
          n.onclick = () => {
            window.focus();
            routerRef.current.push(`/media/${encodeURIComponent(entry.itemId)}`);
          };
        }
        markSeen(fresh.map(reminderKey));
      } catch {
        // Signed out or offline: try again next round.
      }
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
