"use client";

import React, { useEffect, useSyncExternalStore } from "react";
import Navbar, {
  subscribeSidebar,
  getSidebarSnapshot,
  getSidebarServerSnapshot,
} from "@/components/Navbar";
import ReleaseReminders from "@/components/ReleaseReminders";
import CommandPalette from "@/components/CommandPalette";
import AppearanceBackdrop from "@/components/AppearanceBackdrop";
import { usePathname } from "next/navigation";
import { MLOCKER_SYNC_UPDATED_EVENT } from "@/lib/use-api";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthRoute = pathname === "/login";
  const collapsed = useSyncExternalStore(
    subscribeSidebar,
    getSidebarSnapshot,
    getSidebarServerSnapshot
  );

  // Live refresh Desktop views immediately when LAN sync or folder sync applies peer updates
  useEffect(() => {
    if (isAuthRoute || typeof window === "undefined") return;

    const announce = () => {
      window.dispatchEvent(new Event(MLOCKER_SYNC_UPDATED_EVENT));
    };

    let es: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      es = new EventSource("/api/sync/stream");
      es.addEventListener("sync_updated", announce);
    }

    const unsubIpc = window.electronAPI?.sync?.onUpdated?.(announce);

    return () => {
      es?.close();
      unsubIpc?.();
    };
  }, [isAuthRoute]);

  // Automatically pre-cache all library posters locally for offline use unless explicitly cleared
  useEffect(() => {
    if (isAuthRoute || typeof window === "undefined") return;
    try {
      if (window.localStorage.getItem("mlocker-poster-cache-cleared") === "1") return;
      if (window.sessionStorage.getItem("mlocker-poster-warmed") === "1") return;
      window.sessionStorage.setItem("mlocker-poster-warmed", "1");
    } catch {
      // Ignore storage access errors.
    }
    const timer = window.setTimeout(() => {
      fetch("/api/posters", { method: "POST" }).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [isAuthRoute]);

  return (
    <>
      <AppearanceBackdrop />
      <div
        className="app-container"
        id="mlocker-app-shell"
        data-auth-layout={isAuthRoute ? "true" : "false"}
        data-sidebar-collapsed={collapsed ? "true" : "false"}
      >
        <Navbar />
        {!isAuthRoute && <ReleaseReminders />}
        {!isAuthRoute && <CommandPalette />}
        <main className="main-content">{children}</main>
      </div>
    </>
  );
}
