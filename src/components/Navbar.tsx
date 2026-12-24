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
  Layers,
  CalendarDays,
} from "lucide-react";
import { signOut } from "next-auth/react";
import { Dialog } from "@/components/ui/Dialog";
import AppUpdatePanel from "@/components/AppUpdatePanel";
import DesktopBehaviorPanel from "@/components/DesktopBehaviorPanel";
import ReminderSettings from "@/components/ReminderSettings";
import DataBackupPanel from "@/components/DataBackupPanel";
import PairedDevicesPanel from "@/components/PairedDevicesPanel";
import MobileSyncPanel from "@/components/MobileSyncPanel";
import EcosystemSettingsPanel from "@/components/EcosystemSettingsPanel";
import { BrandMark, BrandWordmark } from "@/components/ui/BrandMark";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { announceTrackingPrefs } from "@/lib/tracking-prefs-event";

interface SessionUser {
  id?: string;
  name?: string | null;
  username?: string | null;
  email?: string | null;
}

interface TrackingPreferences {
  enabled: boolean;
  autoAccumulateGameHours: boolean;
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
  const { showToast } = useToast();

  const isAuthRoute = pathname === "/login";

  const collapsed = useSyncExternalStore(
    subscribeSidebar,
    getSidebarSnapshot,
    getSidebarServerSnapshot
  );
  const [user, setUser] = useState<SessionUser | null>(null);
  const [usernameInput, setUsernameInput] = useState("");
  const [usernameSaving, setUsernameSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [isPrefsOpen, setIsPrefsOpen] = useState(false);
  const [prefsLoading, setPrefsLoading] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefs, setPrefs] = useState<TrackingPreferences>({
    enabled: true,
    autoAccumulateGameHours: false,
  });

  // Fetch authenticated session user info when inside app routes
  useEffect(() => {
    if (isAuthRoute) return;
    let active = true;
    fetch("/api/auth/session", { headers: { Accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.user) {
          setUser(data.user);
        }
      })
      .catch(() => {
        // Non-blocking profile display lookup
      });
    return () => {
      active = false;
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

  const openPreferences = async () => {
    setIsPrefsOpen(true);
    setPrefsLoading(true);
    try {
      const data = await apiFetch<{ trackingPreferences: TrackingPreferences }>(
        "/api/tracking/toggle"
      );
      if (data?.trackingPreferences) {
        setPrefs(data.trackingPreferences);
      }
      const acct = await apiFetch<{ user: SessionUser | null }>("/api/auth/account").catch(() => null);
      if (acct?.user) {
        setUser(acct.user);
        setUsernameInput(acct.user.username ?? "");
      }
    } catch (err) {
      showToast(getErrorMessage(err, "Could not load preferences"), "error");
    } finally {
      setPrefsLoading(false);
    }
  };

  const updatePreference = async (patch: Partial<TrackingPreferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setPrefsSaving(true);
    try {
      const data = await apiFetch<{ trackingPreferences: TrackingPreferences }>(
        "/api/tracking/toggle",
        {
          method: "POST",
          body: patch,
        }
      );
      if (data?.trackingPreferences) {
        setPrefs(data.trackingPreferences);
        announceTrackingPrefs(data.trackingPreferences);
      }
      showToast("Preferences updated", "success");
    } catch (err) {
      setPrefs(prefs);
      showToast(getErrorMessage(err, "Failed to save preferences"), "error");
    } finally {
      setPrefsSaving(false);
    }
  };

  const saveUsername = async () => {
    setUsernameSaving(true);
    try {
      const res = await apiFetch<{ user: SessionUser }>("/api/auth/account", {
        method: "PATCH",
        body: { username: usernameInput.trim() || null },
      });
      setUser(res.user);
      setUsernameInput(res.user.username ?? "");
      showToast(res.user.username ? `Username set to @${res.user.username}` : "Username cleared", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Could not update username"), "error");
    } finally {
      setUsernameSaving(false);
    }
  };

  const savePassword = async () => {
    if (!currentPassword || !newPassword) {
      showToast("Enter your current and new password", "error");
      return;
    }
    if (newPassword.length < 6) {
      showToast("New password must be at least 6 characters", "error");
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast("New passwords do not match", "error");
      return;
    }
    setPasswordSaving(true);
    try {
      await apiFetch("/api/auth/account", {
        method: "PATCH",
        body: { currentPassword, newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showToast("Password updated (you remain signed in)", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Could not update password"), "error");
    } finally {
      setPasswordSaving(false);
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
    { name: "My Library", shortName: "Library", href: "/library", icon: Library },
    { name: "Search & Add", shortName: "Search", href: "/search", icon: Search },
    { name: "Collections", shortName: "Lists", href: "/collections", icon: FolderHeart },
    { name: "Analytics & Stats", shortName: "Stats", href: "/stats", icon: BarChart3 },
  ];

  const exploreItems = [
    { name: "Discover", href: "/discover", icon: Compass },
    { name: "Wrapped & Taste", href: "/wrapped", icon: Sparkles },
    { name: "Backlog", href: "/backlog", icon: ListChecks },
    { name: "Timeline", href: "/timeline", icon: Clock },
    { name: "Franchises", href: "/franchises", icon: Layers },
    { name: "Calendar", href: "/calendar", icon: CalendarDays },
  ];

  const isNavItemActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const cleanEmail = user?.email && !user.email.endsWith("@local.mlocker") ? user.email : null;
  const accountTitle = user?.name?.trim() || (user?.username ? `@${user.username}` : cleanEmail?.split("@")[0]) || "Account";
  const accountSubtitle = user?.username ? `@${user.username}` : cleanEmail || "Local account";

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className="desktop-sidebar"
        data-collapsed={collapsed ? "true" : "false"}
        aria-label="Primary navigation"
      >
        {/* Wordmark & Collapse Toggle */}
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
            style={{
              padding: "6px",
              color: "var(--text-muted)",
            }}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        {/* Navigation Links */}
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
                <Icon
                  size={17}
                  style={{
                    color: active ? "var(--accent)" : "currentColor",
                    flexShrink: 0,
                  }}
                />
                {!collapsed && <span>{item.name}</span>}
              </Link>
            );
          })}
          {!collapsed && (
            <div style={{ fontSize: "0.66rem", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-muted)", padding: "12px 10px 4px" }}>
              Explore · Ctrl+K
            </div>
          )}
          {exploreItems.map((item) => {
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
                <Icon
                  size={16}
                  style={{
                    color: active ? "var(--accent)" : "currentColor",
                    flexShrink: 0,
                  }}
                />
                {!collapsed && <span>{item.name}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Account, Settings & Logout Footer */}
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
            href="/login"
            title={user?.email ? `${accountTitle} (${user.email})` : "Account"}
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
              <div style={{ flex: 1, minWidth: 0 }}>
                <p
                  style={{
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    color: "var(--text-main)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {accountTitle}
                </p>
                <p
                  style={{
                    fontSize: "0.72rem",
                    color: "var(--text-muted)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {accountSubtitle}
                </p>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={openPreferences}
            title="Settings & data"
            aria-label="Settings and data"
            className="btn-ghost"
            style={{ padding: "7px", color: "var(--text-muted)" }}
          >
            <Settings size={16} />
          </button>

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
        <Link
          href="/"
          aria-label="MLocker home"
          style={{
            display: "inline-flex",
            alignItems: "center",
            textDecoration: "none",
          }}
        >
          <BrandWordmark iconSize={24} fontSize="1.05rem" gap="8px" />
        </Link>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <Link
            href="/login"
            className="btn-ghost"
            style={{ padding: "6px 8px", fontSize: "0.78rem", color: "var(--text-secondary)" }}
            title={accountTitle}
            aria-label="Account"
          >
            <UserIcon size={16} />
            <span style={{ maxWidth: "90px", overflow: "hidden", textOverflow: "ellipsis" }}>
              {accountTitle}
            </span>
          </Link>
          <button
            type="button"
            onClick={openPreferences}
            className="btn-ghost"
            style={{ padding: "6px" }}
            title="Settings & data"
            aria-label="Settings and data"
          >
            <Settings size={16} />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="btn-ghost"
            style={{ padding: "6px" }}
            title="Log Out"
            aria-label="Log Out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => {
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

      {/* Settings Dialog: tracking preferences + data export/import */}
      <Dialog
        isOpen={isPrefsOpen}
        onClose={() => setIsPrefsOpen(false)}
        title="Settings"
        subtitle="Tracking behavior and your library data."
        maxWidth="480px"
      >
        {prefsLoading ? (
          <p style={{ fontSize: "0.875rem", color: "var(--text-secondary)" }}>
            Loading preferences...
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "14px",
                padding: "12px",
                borderRadius: "var(--radius-control)",
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
                cursor: "pointer",
              }}
            >
              <div>
                <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
                  Session Tracking Enabled
                </div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
                  Allow the session timer on media pages. When off, only manual sessions can be logged.
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.enabled}
                disabled={prefsSaving}
                onChange={(e) => updatePreference({ enabled: e.target.checked })}
                style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px" }}
              />
            </label>

            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "14px",
                padding: "12px",
                borderRadius: "var(--radius-control)",
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
                cursor: "pointer",
              }}
            >
              <div>
                <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
                  Auto-accumulate Game Hours
                </div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
                  When a game session ends, add its time to Hours Played automatically instead of asking.
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.autoAccumulateGameHours}
                disabled={prefsSaving}
                onChange={(e) =>
                  updatePreference({ autoAccumulateGameHours: e.target.checked })
                }
                style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px" }}
              />
            </label>

            <ReminderSettings />

            <DesktopBehaviorPanel />

            <div
              style={{
                padding: "12px",
                borderRadius: "var(--radius-control)",
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }}>
                Username
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="e.g. aryan_07"
                  className="input-control"
                  style={{ flex: 1, fontSize: "0.84rem" }}
                />
                <button
                  type="button"
                  disabled={usernameSaving}
                  onClick={saveUsername}
                  className="btn-secondary btn-sm"
                >
                  {usernameSaving ? "Saving..." : "Save"}
                </button>
              </div>
              <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-main)", marginTop: "6px" }}>
                Change Password
              </div>
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="input-control"
                style={{ fontSize: "0.84rem" }}
              />
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (6+ chars)"
                  className="input-control"
                  style={{ flex: 1, fontSize: "0.84rem" }}
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm"
                  className="input-control"
                  style={{ flex: 1, fontSize: "0.84rem" }}
                />
              </div>
              <button
                type="button"
                disabled={passwordSaving || !currentPassword || !newPassword}
                onClick={savePassword}
                className="btn-secondary btn-sm"
                style={{ alignSelf: "flex-start" }}
              >
                {passwordSaving ? "Updating..." : "Update Password"}
              </button>
            </div>

            <div
              style={{
                fontSize: "0.72rem",
                fontWeight: 600,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "var(--text-muted)",
                marginTop: "4px",
              }}
            >
              Optional Ecosystem Features
            </div>
            <EcosystemSettingsPanel />

            <div
              style={{
                fontSize: "0.72rem",
                fontWeight: 600,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "var(--text-muted)",
                marginTop: "4px",
              }}
            >
              Mobile sync (Android)
            </div>
            <MobileSyncPanel />

            <div
              style={{
                fontSize: "0.72rem",
                fontWeight: 600,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "var(--text-muted)",
                marginTop: "4px",
              }}
            >
              Browser extension
            </div>
            <PairedDevicesPanel kind="extension" />

            <div
              style={{
                fontSize: "0.72rem",
                fontWeight: 600,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "var(--text-muted)",
                marginTop: "4px",
              }}
            >
              Your data
            </div>
            <DataBackupPanel />

            <AppUpdatePanel />

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "8px", borderTop: "1px solid var(--border-subtle)" }}>
              <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                Signed in as {user?.username ? `@${user.username}` : accountTitle}
              </span>
              <button
                type="button"
                onClick={() => setIsPrefsOpen(false)}
                className="btn-secondary btn-sm"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
