"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import AppUpdatePanel from "@/components/AppUpdatePanel";
import DesktopBehaviorPanel from "@/components/DesktopBehaviorPanel";
import ReminderSettings from "@/components/ReminderSettings";
import DataBackupPanel from "@/components/DataBackupPanel";
import PairedDevicesPanel from "@/components/PairedDevicesPanel";
import MobileSyncPanel from "@/components/MobileSyncPanel";
import EcosystemSettingsPanel from "@/components/EcosystemSettingsPanel";
import ThemeCustomizationPanel from "@/components/ThemeCustomizationPanel";
import DuplicateMergePanel from "@/components/DuplicateMergePanel";
import MetadataRefreshPanel from "@/components/MetadataRefreshPanel";
import DiagnosticsPanel from "@/components/DiagnosticsPanel";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { announceTrackingPrefs } from "@/lib/tracking-prefs-event";

interface AccountUser {
  id?: string;
  username?: string | null;
}

interface TrackingPreferences {
  enabled: boolean;
  autoAccumulateGameHours: boolean;
}

export default function SettingsPage() {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefs, setPrefs] = useState<TrackingPreferences>({
    enabled: true,
    autoAccumulateGameHours: false,
  });
  const [account, setAccount] = useState<AccountUser | null>(null);
  const [usernameInput, setUsernameInput] = useState("");
  const [usernameSaving, setUsernameSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ trackingPreferences: TrackingPreferences }>("/api/tracking/toggle"),
      apiFetch<{ user: AccountUser | null }>("/api/auth/account").catch(() => null),
    ])
      .then(([prefRes, acctRes]) => {
        if (!active) return;
        if (prefRes?.trackingPreferences) setPrefs(prefRes.trackingPreferences);
        if (acctRes?.user) {
          setAccount(acctRes.user);
          setUsernameInput(acctRes.user.username ?? "");
        }
      })
      .catch((err) => {
        if (active) showToast(getErrorMessage(err, "Could not load settings"), "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showToast]);

  const updatePreference = async (patch: Partial<TrackingPreferences>) => {
    const prev = prefs;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setSavingPrefs(true);
    try {
      const data = await apiFetch<{ trackingPreferences: TrackingPreferences }>("/api/tracking/toggle", {
        method: "POST",
        body: patch,
      });
      if (data?.trackingPreferences) {
        setPrefs(data.trackingPreferences);
        announceTrackingPrefs(data.trackingPreferences);
      }
      showToast("Preferences updated", "success");
    } catch (err) {
      setPrefs(prev);
      showToast(getErrorMessage(err, "Failed to save preferences"), "error");
    } finally {
      setSavingPrefs(false);
    }
  };

  const saveUsername = async () => {
    setUsernameSaving(true);
    try {
      const res = await apiFetch<{ user: AccountUser }>("/api/auth/account", {
        method: "PATCH",
        body: { username: usernameInput.trim() || null },
      });
      setAccount(res.user);
      setUsernameInput(res.user.username ?? "");
      window.dispatchEvent(new Event("mlocker-account-updated"));
      showToast(res.user.username ? `Username set to ${res.user.username}` : "Username cleared", "success");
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

  return (
    <div className="page-shell">
      <PageHeader
        title="Settings"
        subtitle="Account security, session tracking, paired devices, backups, and desktop behavior."
      />

      {loading ? (
        <p style={{ color: "var(--text-muted)" }}>Loading settings...</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>
              Customization
            </h2>
            <ThemeCustomizationPanel />
          </section>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "18px", alignItems: "start" }}>
          {/* Column 1: Account, Tracking & Optional Features */}
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "12px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>
                Account {account?.username ? `(${account.username})` : ""}
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <label className="field-label" style={{ marginBottom: 0 }}>Username</label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="text"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="e.g. Nyt_Ryder"
                    className="input-control"
                    style={{ flex: 1 }}
                  />
                  <button type="button" disabled={usernameSaving} onClick={saveUsername} className="btn-secondary btn-sm">
                    {usernameSaving ? "Saving..." : "Save"}
                  </button>
                </div>
              </div>

              <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text-main)" }}>Change Password</div>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="input-control"
                />
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (6+ chars)"
                    className="input-control"
                    style={{ flex: 1 }}
                  />
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm"
                    className="input-control"
                    style={{ flex: 1 }}
                  />
                </div>
                <button
                  type="button"
                  disabled={passwordSaving || !currentPassword || !newPassword}
                  onClick={savePassword}
                  className="btn-primary btn-sm"
                  style={{ alignSelf: "flex-start" }}
                >
                  {passwordSaving ? "Updating..." : "Update Password"}
                </button>
              </div>
            </section>

            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "12px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>Tracking & Reminders</h2>
              <label style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "14px", padding: "10px 12px", borderRadius: "var(--radius-control)", background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}>
                <div>
                  <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>Session Tracking Enabled</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
                    Allow the session timer on media pages. When off, only manual sessions can be logged.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.enabled}
                  disabled={savingPrefs}
                  onChange={(e) => updatePreference({ enabled: e.target.checked })}
                  style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px" }}
                />
              </label>

              <label style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "14px", padding: "10px 12px", borderRadius: "var(--radius-control)", background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}>
                <div>
                  <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>Auto-accumulate Game Hours</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "2px" }}>
                    When a game session ends, add its time to Hours Played automatically instead of asking.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.autoAccumulateGameHours}
                  disabled={savingPrefs}
                  onChange={(e) => updatePreference({ autoAccumulateGameHours: e.target.checked })}
                  style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px" }}
                />
              </label>

              <ReminderSettings />
              <DesktopBehaviorPanel />
            </section>

            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>Optional Ecosystem Features</h2>
              <EcosystemSettingsPanel />
            </section>
          </div>

          {/* Column 2: Sync, Extension, Data & Updates */}
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>Mobile Sync (Android)</h2>
              <MobileSyncPanel />
            </section>

            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>Browser Extension</h2>
              <PairedDevicesPanel kind="extension" />
            </section>

            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>Your Data & Backups</h2>
              <DataBackupPanel />
            </section>

            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>Duplicate Merge</h2>
              <DuplicateMergePanel />
            </section>

            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>Metadata Refresh Manager</h2>
              <MetadataRefreshPanel />
            </section>

            <section className="surface-card" style={{ padding: "18px" }}>
              <AppUpdatePanel />
            </section>

            <section className="surface-card" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "var(--text-main)" }}>Diagnostics</h2>
              <DiagnosticsPanel />
            </section>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
