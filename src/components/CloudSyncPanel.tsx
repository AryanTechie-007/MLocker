"use client";

import { useEffect, useRef, useState } from "react";
import { Cloud, RefreshCw, Unplug } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";

export interface SyncStatusView {
  connected: boolean;
  serverUrl: string | null;
  deviceName: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  pending: number;
}

interface SyncSummary {
  pushed: number;
  pulled: number;
  skipped: number;
}

const boxStyle: React.CSSProperties = {
  padding: "12px",
  borderRadius: "var(--radius-control)",
  background: "var(--bg-subtle)",
  border: "1px solid var(--border-subtle)",
};

const inputStyle: React.CSSProperties = { width: "100%", fontSize: "0.85rem" };

function when(iso: string | null): string {
  if (!iso) return "Not yet";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function summaryText(s: SyncSummary): string {
  const parts = [];
  if (s.pushed) parts.push(`${s.pushed} sent`);
  if (s.pulled) parts.push(`${s.pulled} received`);
  if (s.skipped) parts.push(`${s.skipped} skipped`);
  return parts.length ? `Synced: ${parts.join(", ")}` : "Already up to date";
}

/**
 * Settings: keep this Media Locker in sync with another one (for example a
 * server you run, or the web app) that holds the same account's library.
 */
export default function CloudSyncPanel() {
  const { showToast } = useToast();
  const { data: status, refetch, setData } = useApi<SyncStatusView>((signal) => apiFetch("/api/sync/config", { signal }), []);
  const [form, setForm] = useState({ serverUrl: "", code: "", name: "" });
  const [busy, setBusy] = useState<"connect" | "sync" | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);

  const syncNow = async () => {
    setBusy("sync");
    try {
      const res = await apiFetch<{ summary: SyncSummary; status: SyncStatusView }>("/api/sync/run", { method: "POST" });
      setData(res.status);
      showToast(summaryText(res.summary), "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Sync failed"), "error");
      refetch();
    } finally {
      setBusy(null);
    }
  };

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("connect");
    try {
      const next = await apiFetch<SyncStatusView>("/api/sync/config", {
        method: "POST",
        body: { serverUrl: form.serverUrl, code: form.code, ...(form.name.trim() ? { name: form.name.trim() } : {}) },
      });
      setData(next);
      setForm({ serverUrl: "", code: "", name: "" });
      showToast("Connected. Sending your library…", "success");
      setBusy(null);
      await syncNow();
    } catch (err) {
      showToast(getErrorMessage(err, "Couldn't connect"), "error");
      setBusy(null);
    }
  };

  const disconnect = async () => {
    try {
      setData(await apiFetch<SyncStatusView>("/api/sync/config", { method: "DELETE" }));
      showToast("Sync turned off. Your library here is unchanged.", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Couldn't disconnect"), "error");
    }
  };

  if (!status) return null;

  if (status.connected) {
    return (
      <div style={{ ...boxStyle, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.85rem", fontWeight: 600 }}>
          <Cloud size={15} /> Syncing with <span style={{ fontFamily: "var(--font-mono)", fontWeight: 500 }}>{status.serverUrl}</span>
        </div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
          Last synced: {when(status.lastSyncAt)}
          {status.pending > 0 && ` · ${status.pending} change${status.pending === 1 ? "" : "s"} waiting to send`}
        </div>
        {status.lastError && (
          <div role="alert" style={{ fontSize: "0.78rem", color: "var(--danger, #b91c1c)" }}>
            {status.lastError}
          </div>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn-secondary btn-sm" onClick={syncNow} disabled={busy !== null}>
            <RefreshCw size={13} /> {busy === "sync" ? "Syncing…" : "Sync now"}
          </button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setConfirmOff(true)} disabled={busy !== null}>
            <Unplug size={13} /> Disconnect
          </button>
        </div>
        <ConfirmDialog
          isOpen={confirmOff}
          title="Stop syncing?"
          message="This Media Locker keeps its copy of your library but stops sending and receiving changes."
          confirmText="Disconnect"
          confirmVariant="danger"
          onConfirm={() => {
            setConfirmOff(false);
            void disconnect();
          }}
          onCancel={() => setConfirmOff(false)}
        />
      </div>
    );
  }

  return (
    <form onSubmit={connect} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
        To sync this library with another Media Locker, open Settings there, choose <strong>Add a device</strong> under
        Cloud sync, and enter its address and code here.
      </div>
      <input
        className="input-control"
        style={inputStyle}
        placeholder="Server address, e.g. https://mlocker.example.com"
        value={form.serverUrl}
        onChange={(e) => setForm({ ...form, serverUrl: e.target.value })}
        aria-label="Sync server address"
        autoComplete="url"
        required
      />
      <div style={{ display: "flex", gap: 8 }}>
        <input
          className="input-control"
          style={{ ...inputStyle, fontFamily: "var(--font-mono)", letterSpacing: "0.08em" }}
          placeholder="Code (ABCD-EF23)"
          value={form.code}
          onChange={(e) => setForm({ ...form, code: e.target.value })}
          aria-label="Pairing code"
          autoComplete="off"
          required
        />
        <input
          className="input-control"
          style={inputStyle}
          placeholder="Name for this device (optional)"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          aria-label="Name for this device"
          maxLength={60}
        />
      </div>
      <div>
        <button type="submit" className="btn-secondary btn-sm" disabled={busy !== null}>
          <Cloud size={13} /> {busy === "connect" ? "Connecting…" : "Connect"}
        </button>
      </div>
    </form>
  );
}

const AUTO_SYNC_MS = 5 * 60 * 1000;
const FOCUS_MIN_GAP_MS = 60 * 1000;

/**
 * Mounted in the app shell: when sync is set up, syncs on start, every five
 * minutes and when the window comes back into focus.
 */
export function SyncAutoRunner() {
  const lastRun = useRef(0);
  useEffect(() => {
    let stopped = false;
    let connected: boolean | null = null;
    const run = async (force: boolean) => {
      if (stopped || (!force && Date.now() - lastRun.current < FOCUS_MIN_GAP_MS)) return;
      try {
        if (connected === null) {
          connected = (await apiFetch<SyncStatusView>("/api/sync/config")).connected;
        }
        if (!connected) return;
        lastRun.current = Date.now();
        await apiFetch("/api/sync/run", { method: "POST" });
      } catch {
        // Shown in Settings → Cloud sync; never interrupt with a toast.
      }
    };
    void run(true);
    const timer = setInterval(() => {
      connected = null; // pick up a connect/disconnect made in Settings
      void run(true);
    }, AUTO_SYNC_MS);
    const onFocus = () => void run(false);
    window.addEventListener("focus", onFocus);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  return null;
}
