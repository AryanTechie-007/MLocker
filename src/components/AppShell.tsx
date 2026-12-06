"use client";

import React, { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import Navbar, {
  subscribeSidebar,
  getSidebarSnapshot,
  getSidebarServerSnapshot,
} from "@/components/Navbar";
import ReleaseReminders from "@/components/ReleaseReminders";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthRoute = pathname === "/login";
  const collapsed = useSyncExternalStore(
    subscribeSidebar,
    getSidebarSnapshot,
    getSidebarServerSnapshot
  );

  return (
    <div
      className="app-container"
      id="mlocker-app-shell"
      data-auth-layout={isAuthRoute ? "true" : "false"}
      data-sidebar-collapsed={collapsed ? "true" : "false"}
    >
      <Navbar />
      {!isAuthRoute && <ReleaseReminders />}
      <main className="main-content">{children}</main>
    </div>
  );
}
