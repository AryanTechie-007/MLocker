"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Search,
  FolderHeart,
  BarChart3,
  Library,
  LogOut,
  User as UserIcon,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Compass,
  Sparkles,
  ListChecks,
  Clock,
  Network,
} from "lucide-react";
import { signOut } from "next-auth/react";
import { BrandMark, BrandWordmark } from "@/components/ui/BrandMark";

interface AccountUser {
  id?: string;
  username?: string | null;
}

const SIDEBAR_STORAGE_KEY = "mlocker.sidebar.collapsed";
const SIDEBAR_EVENT = "mlocker-sidebar-toggle";

export function subscribeSidebar(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(SIDEBAR_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(SIDEBAR_EVENT, onStoreChange);
  };
}

export function getSidebarSnapshot(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function getSidebarServerSnapshot(): boolean {
  return false;
}

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const isAuthRoute = pathname === "/login" || pathname === "/quick-log";

  const collapsed = useSyncExternalStore(
    subscribeSidebar,
    getSidebarSnapshot,
    getSidebarServerSnapshot
  );
  const [user, setUser] = useState<AccountUser | null>(null);

  useEffect(() => {
    if (isAuthRoute) return;
    let active = true;
    const loadAccount = () => {
      fetch("/api/auth/account", { headers: { Accept: "application/json" } })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active && data?.user) setUser(data.user);
        })
        .catch(() => {});
    };
    loadAccount();
    window.addEventListener("mlocker-account-updated", loadAccount);
    return () => {
      active = false;
      window.removeEventListener("mlocker-account-updated", loadAccount);
    };
  }, [isAuthRoute]);

  const toggleCollapsed = () => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(!collapsed));
      window.dispatchEvent(new Event(SIDEBAR_EVENT));
    } catch {
      // Ignore storage write errors
    }
  };

  const handleLogout = async () => {
    try {
      await signOut({ callbackUrl: "/login" });
    } catch {
      router.push("/login");
    }
  };

  if (isAuthRoute) {
    return null;
  }

  const navItems = [
    { name: "Dashboard", shortName: "Home", href: "/", icon: LayoutDashboard },
    { name: "Library", shortName: "Library", href: "/library", icon: Library },
    { name: "What Next?", shortName: "Next", href: "/discover", icon: Compass },
    { name: "Collections", shortName: "Lists", href: "/collections", icon: FolderHeart },
    { name: "Activity", shortName: "Activity", href: "/timeline", icon: Clock },
    { name: "Insights", shortName: "Insights", href: "/stats", icon: BarChart3 },
  ];

  const mobileNavItems = navItems.slice(0, 5);

  const quickItems = [
    { name: "Search & Add", href: "/search", icon: Search },
    { name: "Library Graph", href: "/graph", icon: Network },
    { name: "Backlog", href: "/backlog", icon: ListChecks },
    { name: "Taste Profile", href: "/taste", icon: Sparkles },
    { name: "Settings", href: "/settings", icon: Settings },
  ];

  const isNavItemActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const usernameLabel = user?.username ? user.username : "Account";

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className="desktop-sidebar"
        data-collapsed={collapsed ? "true" : "false"}
        aria-label="Primary navigation"
      >
        <div
          style={{
            display: "flex",
            flexDirection: collapsed ? "column" : "row",
            alignItems: "center",
            justifyContent: collapsed ? "center" : "space-between",
            gap: collapsed ? "10px" : "8px",
            padding: collapsed ? "0 0 14px 0" : "2px 8px 16px 8px",
            marginBottom: "8px",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <Link
            href="/"
            title="MLocker — Personal Media Archive"
            aria-label="MLocker home"
            style={{
              display: "inline-flex",
              alignItems: "center",
              textDecoration: "none",
            }}
          >
            {collapsed ? (
              <BrandMark size={28} />
            ) : (
              <BrandWordmark iconSize={26} fontSize="1.125rem" />
            )}
          </Link>

          <button
            type="button"
            onClick={toggleCollapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="btn-ghost"
            style={{ padding: "6px", color: "var(--text-muted)" }}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        <nav
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            marginBottom: "auto",
            marginTop: "6px",
          }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isNavItemActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="sidebar-nav-link"
                data-active={active ? "true" : "false"}
                title={item.name}
                aria-label={item.name}
              >
                <Icon size={17} style={{ color: active ? "var(--accent)" : "currentColor", flexShrink: 0 }} />
                {!collapsed && <span>{item.name}</span>}
              </Link>
            );
          })}
          {!collapsed && (
            <div style={{ fontSize: "0.66rem", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-muted)", padding: "12px 10px 4px" }}>
              Workspace · Ctrl+K
            </div>
          )}
          {quickItems.map((item) => {
            const Icon = item.icon;
            const active = isNavItemActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="sidebar-nav-link"
                data-active={active ? "true" : "false"}
                title={item.name}
                aria-label={item.name}
              >
                <Icon size={16} style={{ color: active ? "var(--accent)" : "currentColor", flexShrink: 0 }} />
                {!collapsed && <span>{item.name}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Bottom-left Account Footer: Username Only */}
        <div
          style={{
            borderTop: "1px solid var(--border-subtle)",
            paddingTop: "12px",
            marginTop: "12px",
            display: "flex",
            flexDirection: collapsed ? "column" : "row",
            alignItems: "center",
            gap: collapsed ? "8px" : "6px",
          }}
        >
          <Link
            href="/settings"
            title={usernameLabel}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              flex: 1,
              minWidth: 0,
              textDecoration: "none",
              padding: collapsed ? "6px" : "6px 8px",
              borderRadius: "var(--radius-control)",
              justifyContent: collapsed ? "center" : "flex-start",
            }}
          >
            <div
              style={{
                width: "30px",
                height: "30px",
                borderRadius: "50%",
                background: "var(--bg-elevated)",
                border: "1px solid var(--divider)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                color: "var(--text-secondary)",
              }}
            >
              <UserIcon size={15} />
            </div>
            {!collapsed && (
              <p
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: "0.84rem",
                  fontWeight: 600,
                  color: "var(--text-main)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  margin: 0,
                }}
              >
                {usernameLabel}
              </p>
            )}
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            title="Log Out"
            aria-label="Log Out"
            className="btn-ghost"
            style={{ padding: "7px", color: "var(--text-muted)" }}
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      {/* Mobile Compact Header */}
      <header className="mobile-top-bar">
        <Link href="/" aria-label="MLocker home" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>
          <BrandWordmark iconSize={24} fontSize="1.05rem" gap="8px" />
        </Link>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <Link
            href="/settings"
            className="btn-ghost"
            style={{ padding: "6px 8px", fontSize: "0.78rem", color: "var(--text-secondary)" }}
            title={usernameLabel}
            aria-label="Settings"
          >
            <UserIcon size={16} />
            <span style={{ maxWidth: "100px", overflow: "hidden", textOverflow: "ellipsis" }}>
              {usernameLabel}
            </span>
          </Link>
          <Link href="/settings" className="btn-ghost" style={{ padding: "6px" }} title="Settings" aria-label="Settings">
            <Settings size={16} />
          </Link>
          <button type="button" onClick={handleLogout} className="btn-ghost" style={{ padding: "6px" }} title="Log Out" aria-label="Log Out">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = isNavItemActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.name}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "3px",
                textDecoration: "none",
                color: active ? "var(--accent)" : "var(--text-muted)",
                fontSize: "0.68rem",
                fontWeight: active ? 600 : 500,
              }}
            >
              <Icon size={18} />
              <span>{item.shortName}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
