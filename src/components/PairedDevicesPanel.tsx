"use client";

import { useEffect, useState } from "react";
import { Puzzle, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";

interface DeviceRow {
  id: string;
  kind: "extension" | "sync";
  name: string;
  pending: boolean;
  createdAt: string;
  pairedAt: string | null;
  lastSeenAt: string | null;
  pairingExpiresAt: string | null;
}

const RELEASES_URL = "https://github.com/AryanTechie-007/MLocker/releases/latest";

const boxStyle: React.CSSProperties = {
  padding: "12px",
  borderRadius: "var(--radius-control)",
  background: "var(--bg-subtle)",
  border: "1px solid var(--border-subtle)",
};

function lastSeen(d: DeviceRow): string {
  if (!d.lastSeenAt) return "Not used yet";
  const mins = Math.round((Date.now() - new Date(d.lastSeenAt).getTime()) / 60000);
  if (mins < 2) return "Active now";
  if (mins < 60) return `Last used ${mins} min ago`;
  return `Last used ${new Date(d.lastSeenAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

function useCountdown(until: string | null): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  if (!until) return null;
  const left = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000));
  return left === 0 ? "expired" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

const COPY = {
  extension: {
    connected: "Browser connected",
    button: "Pair a browser",
    enterHere: "In the extension's settings, enter this address and code:",
    removeTitle: "Disconnect this browser?",
    removeBody: "will stop tracking right away. You can pair it again later.",
  },
  sync: {
    connected: "Device connected",
    button: "Add a device",
    enterHere: "On the other Media Locker, open Settings → Cloud sync and enter this address and code:",
    removeTitle: "Stop syncing this device?",
    removeBody: "will stop syncing right away. Its own copy of your library stays on it.",
  },
} as const;

/**
 * Settings: pair and manage devices of one kind: browser extensions, or other
 * Media Locker installations that sync with this account.
 */
export default function PairedDevicesPanel({ kind }: { kind: "extension" | "sync" }) {
  const copy = COPY[kind];
  const { showToast } = useToast();
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<DeviceRow | null>(null);
  const countdown = useCountdown(pairing?.expiresAt ?? null);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const { data, refetch } = useApi<DeviceRow[]>(
    async (signal) => (await apiFetch<{ devices: DeviceRow[] }>("/api/devices", { signal })).devices,
    []
  );
  const mine = (data ?? []).filter((d) => d.kind === kind);
  const paired = mine.filter((d) => !d.pending);

  // While a code is showing, notice when the extension uses it.
  useEffect(() => {
    if (!pairing) return;
    const t = setInterval(() => refetch(), 3000);
    return () => clearInterval(t);
  }, [pairing, refetch]);
  const pendingCount = mine.filter((d) => d.pending).length;
  const [prevPaired, setPrevPaired] = useState(paired.length);
  if (paired.length !== prevPaired) {
    setPrevPaired(paired.length);
    if (pairing && paired.length > prevPaired) {
      setPairing(null);
      showToast(copy.connected, "success");
    }
  }

  const startPairing = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ pairingCode: string; expiresAt: string }>("/api/devices", {
        method: "POST",
        body: { kind },
      });
      setPairing({ code: res.pairingCode, expiresAt: res.expiresAt });
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Couldn't start pairing"), "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (device: DeviceRow) => {
    try {
      await apiFetch(`/api/devices/${device.id}`, { method: "DELETE" });
      showToast(`${device.name} disconnected`, "success");
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Couldn't remove it"), "error");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {kind === "sync" ? (
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
          Other Media Locker installations (for example the desktop app on another computer) can keep a copy of
          this library in sync with this account. Each device keeps working offline and catches up when it can
          reach this server.
        </div>
      ) : (
      <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
        The browser extension counts time on the streaming, reading and game sites saved on your titles, in Chrome,
        Edge or another Chromium browser. It only looks at those sites and never reads page content.{" "}
        <a href={RELEASES_URL} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>
          Get the extension
        </a>
        , unzip it, then in <code>chrome://extensions</code> turn on Developer mode and choose Load unpacked.
      </div>
      )}

      {pairing && countdown !== "expired" ? (
        <div style={boxStyle} role="status">
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            {copy.enterHere}
          </div>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.8rem", marginTop: 6 }}>{origin}</div>
          <div
            style={{ fontFamily: "var(--font-mono)", fontSize: "1.5rem", fontWeight: 700, letterSpacing: "0.12em", margin: "4px 0", color: "var(--text-main)" }}
            aria-label={`Pairing code ${pairing.code.split("").join(" ")}`}
          >
            {pairing.code}
          </div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            Works once. Expires in {countdown}.{" "}
            <button type="button" className="btn-secondary btn-sm" style={{ marginLeft: 6 }} onClick={() => setPairing(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button type="button" className="btn-secondary btn-sm" onClick={startPairing} disabled={busy}>
            <Puzzle size={13} /> {busy ? "Creating code…" : pendingCount && pairing ? "New code" : copy.button}
          </button>
        </div>
      )}

      {paired.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {paired.map((d) => (
            <div key={d.id} style={{ ...boxStyle, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 12px" }}>
              <div style={{ minWidth: 0 }}>
                <div className="text-truncate" style={{ fontSize: "0.85rem", fontWeight: 600 }}>{d.name}</div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{lastSeen(d)}</div>
              </div>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setRemoving(d)} aria-label={`Disconnect ${d.name}`}>
                <Trash2 size={13} /> Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(removing)}
        title={copy.removeTitle}
        message={`${removing?.name ?? "It"} ${copy.removeBody}`}
        confirmText="Disconnect"
        confirmVariant="danger"
        onConfirm={() => {
          if (removing) void remove(removing);
          setRemoving(null);
        }}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
