"use client";

import { useEffect, useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import {
  FolderSync,
  QrCode,
  RefreshCw,
  Smartphone,
  Trash2,
  Wifi,
} from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { buildPairingQrUri } from "@/lib/domain/sync";

interface MobileDeviceRow {
  id: string;
  kind: "mobile";
  platform: string | null;
  name: string;
  pending: boolean;
  createdAt: string;
  pairedAt: string | null;
  lastSeenAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  pairingExpiresAt: string | null;
}

interface SyncStatusResponse {
  config: {
    syncNamespaceId: string;
    desktopDeviceId: string;
    syncFolderPath: string | null;
    lanSyncEnabled: boolean;
    lanSyncPort: number;
    outgoingFolderSeq: number;
    pendingFolderChanges: number;
    lastFolderSyncAt: string | null;
    lastFolderError: string | null;
  };
  lan: {
    port: number;
    addrs: string[];
    pin: string | null;
  };
  devices: MobileDeviceRow[];
}

interface PairingState {
  code: string;
  expiresAt: string;
  accountLabel: string;
  desktopName: string;
  addrs: string[];
  pin: string | null;
  qrUri: string | null;
}

const boxStyle: React.CSSProperties = {
  padding: "12px",
  borderRadius: "var(--radius-control)",
  background: "var(--bg-subtle)",
  border: "1px solid var(--border-subtle)",
};

function formatLastSync(iso: string | null): string {
  if (!iso) return "Not synced yet";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return "Synced just now";
  if (mins < 60) return `Synced ${mins} min ago`;
  return `Synced ${new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  })}`;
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
  return left === 0
    ? "expired"
    : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

function QrCodeSvg({ value }: { value: string }) {
  const modules = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const cells: { x: number; y: number }[] = [];
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        if (qr.isDark(y, x)) cells.push({ x, y });
      }
    }
    return { count, cells };
  }, [value]);

  const quiet = 2;
  const size = modules.count + quiet * 2;
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={176}
      height={176}
      role="img"
      aria-label="Mobile pairing QR code"
      style={{
        display: "block",
        borderRadius: "6px",
        background: "#FFFFFF",
        padding: "6px",
      }}
    >
      <rect width={size} height={size} fill="#FFFFFF" />
      {modules.cells.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x + quiet}
          y={c.y + quiet}
          width={1}
          height={1}
          fill="#141617"
        />
      ))}
    </svg>
  );
}

/**
 * Settings: Local-only 1+2 Mobile Sync (QR LAN P2P + Syncthing Folder Deltas).
 */
export default function MobileSyncPanel() {
  const { showToast } = useToast();
  const [pairing, setPairing] = useState<PairingState | null>(null);
  const [busyPair, setBusyPair] = useState(false);
  const [busyFolder, setBusyFolder] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [manualFolderInput, setManualFolderInput] = useState("");
  const [removing, setRemoving] = useState<MobileDeviceRow | null>(null);
  const [lanInfo, setLanInfo] = useState<{
    active: boolean;
    addrs: string[];
    port: number;
    pin: string | null;
  } | null>(null);

  const countdown = useCountdown(pairing?.expiresAt ?? null);

  const { data, refetch } = useApi<SyncStatusResponse>(
    async (signal) => await apiFetch<SyncStatusResponse>("/api/sync/status", { signal }),
    []
  );

  // Pull live TLS/port/address info from Electron preload if running on Desktop
  useEffect(() => {
    let active = true;
    const syncApi = typeof window !== "undefined" ? window.electronAPI?.sync : undefined;
    if (!syncApi) return;
    syncApi
      .getLanInfo()
      .then((info) => {
        if (active && info) {
          setLanInfo({
            active: info.active,
            addrs: info.addrs,
            port: info.port,
            pin: info.pin,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [data?.config.lanSyncEnabled, data?.devices.length]);

  const devices = data?.devices ?? [];
  const pairedDevices = devices.filter((d) => !d.pending);

  // Watch for the Android app redeeming the QR pairing code
  useEffect(() => {
    if (!pairing) return;
    const t = setInterval(() => {
      void refetch();
    }, 3000);
    return () => clearInterval(t);
  }, [pairing, refetch]);

  const [prevPairedCount, setPrevPairedCount] = useState(pairedDevices.length);
  if (pairedDevices.length !== prevPairedCount) {
    setPrevPairedCount(pairedDevices.length);
    if (pairing && pairedDevices.length > prevPairedCount) {
      setPairing(null);
      showToast("Android device paired and syncing", "success");
    }
  }

  const startPairing = async () => {
    setBusyPair(true);
    try {
      const electronSync =
        typeof window !== "undefined" ? window.electronAPI?.sync : undefined;
      const liveInfo = electronSync
        ? await electronSync.reload({ forceLanStart: true })
        : null;
      if (liveInfo) {
        setLanInfo({
          active: liveInfo.active,
          addrs: liveInfo.addrs,
          port: liveInfo.port,
          pin: liveInfo.pin,
        });
      }

      const res = await apiFetch<{
        pairingCode: string;
        expiresAt: string;
        accountLabel: string;
        desktopName: string;
        addrs: string[];
        pin: string | null;
        qrUri: string | null;
      }>("/api/sync/pair", { method: "POST" });

      const effectiveAddrs =
        liveInfo && liveInfo.addrs.length > 0 ? liveInfo.addrs : res.addrs;
      const effectivePin = liveInfo?.pin ?? res.pin;
      const qrUri =
        effectivePin && effectiveAddrs.length > 0
          ? buildPairingQrUri({
              addrs: effectiveAddrs,
              code: res.pairingCode,
              pin: effectivePin,
              account: res.accountLabel,
              desktopName: res.desktopName,
            })
          : res.qrUri;

      setPairing({
        code: res.pairingCode,
        expiresAt: res.expiresAt,
        accountLabel: res.accountLabel,
        desktopName: res.desktopName,
        addrs: effectiveAddrs,
        pin: effectivePin,
        qrUri,
      });
      void refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Couldn't generate pairing QR"), "error");
    } finally {
      setBusyPair(false);
    }
  };

  const updateConfig = async (patch: {
    lanSyncEnabled?: boolean;
    syncFolderPath?: string | null;
  }) => {
    setSavingConfig(true);
    try {
      await apiFetch("/api/sync/config", { method: "PATCH", body: patch });
      const electronSync =
        typeof window !== "undefined" ? window.electronAPI?.sync : undefined;
      if (electronSync) {
        const updatedLan = await electronSync.reload();
        if (updatedLan) {
          setLanInfo({
            active: updatedLan.active,
            addrs: updatedLan.addrs,
            port: updatedLan.port,
            pin: updatedLan.pin,
          });
        }
      }
      await refetch();
      showToast("Sync settings updated", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to update sync settings"), "error");
    } finally {
      setSavingConfig(false);
    }
  };

  const pickSyncFolder = async () => {
    const electronSync =
      typeof window !== "undefined" ? window.electronAPI?.sync : undefined;
    if (electronSync) {
      const selected = await electronSync.pickFolder();
      if (selected) {
        await updateConfig({ syncFolderPath: selected });
      }
      return;
    }
    if (manualFolderInput.trim()) {
      await updateConfig({ syncFolderPath: manualFolderInput.trim() });
    }
  };

  const runFolderNow = async () => {
    setBusyFolder(true);
    try {
      const res = await apiFetch<{
        summary: {
          importedChanges: number;
          exportedChanges: number;
          error: string | null;
        };
      }>("/api/sync/folder/run", { method: "POST" });
      await refetch();
      if (res.summary.error) {
        showToast(res.summary.error, "error");
      } else if (
        res.summary.importedChanges === 0 &&
        res.summary.exportedChanges === 0
      ) {
        showToast("Sync folder is already up to date", "success");
      } else {
        showToast(
          `Folder sync: ${res.summary.importedChanges} imported, ${res.summary.exportedChanges} exported`,
          "success"
        );
      }
    } catch (err) {
      showToast(getErrorMessage(err, "Folder sync failed"), "error");
    } finally {
      setBusyFolder(false);
    }
  };

  const removeDevice = async (device: MobileDeviceRow) => {
    try {
      await apiFetch(`/api/devices/${device.id}`, { method: "DELETE" });
      await window.electronAPI?.sync?.reload?.();
      showToast(`${device.name} disconnected`, "success");
      void refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Couldn't disconnect device"), "error");
    }
  };

  const config = data?.config;
  const effectiveAddrs = lanInfo?.addrs ?? data?.lan.addrs ?? [];
  const isElectron =
    typeof window !== "undefined" && Boolean(window.electronAPI?.isElectron);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
        Keep your Android phone and Desktop synced directly without any cloud server.
        Same Wi-Fi updates happen immediately over encrypted LAN; Syncthing folder
        deltas sync offline changes when devices are apart.
      </div>

      {/* QR Pairing Section */}
      {pairing && countdown !== "expired" ? (
        <div style={boxStyle} role="status">
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "14px",
              alignItems: "center",
            }}
          >
            {pairing.qrUri ? (
              <QrCodeSvg value={pairing.qrUri} />
            ) : (
              <div
                style={{
                  width: 150,
                  padding: "12px",
                  borderRadius: "6px",
                  background: "var(--bg-elevated)",
                  border: "1px dashed var(--border-strong)",
                  fontSize: "0.74rem",
                  color: "var(--text-secondary)",
                }}
              >
                Open the Desktop app to display the TLS-pinned QR code.
              </div>
            )}

            <div style={{ flex: 1, minWidth: "180px" }}>
              <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-main)" }}>
                Scan with MLocker Android
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginTop: "2px" }}>
                Account: <strong>{pairing.accountLabel}</strong>
              </div>
              <div
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "1.25rem",
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  color: "var(--accent)",
                  margin: "8px 0 4px",
                }}
              >
                {pairing.code}
              </div>
              {pairing.addrs.length > 0 && (
                <div
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.72rem",
                    color: "var(--text-muted)",
                    wordBreak: "break-all",
                  }}
                >
                  {pairing.addrs[0]}
                </div>
              )}
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "6px" }}>
                Single-use · expires in {countdown}
              </div>
              <button
                type="button"
                className="btn-secondary btn-sm"
                style={{ marginTop: "8px" }}
                onClick={() => setPairing(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={startPairing}
            disabled={busyPair}
          >
            <QrCode size={14} />
            {busyPair ? "Generating QR…" : "Pair Android Phone"}
          </button>
          {lanInfo?.active && effectiveAddrs[0] && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontSize: "0.74rem",
                color: "var(--status-completed)",
                fontFamily: "var(--font-mono)",
              }}
            >
              <Wifi size={12} /> LAN ready ({effectiveAddrs[0]})
            </span>
          )}
        </div>
      )}

      {/* Paired Phones List */}
      {pairedDevices.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          {pairedDevices.map((d) => (
            <div
              key={d.id}
              style={{
                ...boxStyle,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                padding: "8px 12px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
                <Smartphone size={15} style={{ color: "var(--accent)", flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div className="text-truncate" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                    {d.name}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {d.lastError ? d.lastError : formatLastSync(d.lastSyncAt ?? d.lastSeenAt)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => setRemoving(d)}
                aria-label={`Disconnect ${d.name}`}
              >
                <Trash2 size={13} /> Remove
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Option 1 Toggle */}
      {config && (
        <label
          style={{
            ...boxStyle,
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "12px",
            cursor: "pointer",
          }}
        >
          <div>
            <div style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text-main)" }}>
              Instant Wi-Fi Sync (LAN)
            </div>
            <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)", marginTop: "2px" }}>
              Run an encrypted local sync listener on port {config.lanSyncPort} for immediate updates on the same Wi-Fi.
            </div>
          </div>
          <input
            type="checkbox"
            checked={config.lanSyncEnabled}
            disabled={savingConfig}
            onChange={(e) => updateConfig({ lanSyncEnabled: e.target.checked })}
            style={{ width: "16px", height: "16px", accentColor: "var(--accent)", marginTop: "2px" }}
          />
        </label>
      )}

      {/* Option 2 Syncthing Folder Delta Sync */}
      {config && (
        <div style={boxStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <div style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text-main)" }}>
              Syncthing / Shared Sync Folder
            </div>
            {config.syncFolderPath && (
              <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                {config.pendingFolderChanges} pending
              </span>
            )}
          </div>
          <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)", marginTop: "2px" }}>
            Writes encrypted JSON deltas (never raw SQLite files) so changes sync even when your PC and phone are offline at different times.
          </div>

          {config.syncFolderPath ? (
            <div style={{ marginTop: "8px", display: "flex", flexDirection: "column", gap: "8px" }}>
              <div
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.74rem",
                  color: "var(--text-main)",
                  padding: "6px 8px",
                  borderRadius: "4px",
                  background: "var(--bg-input)",
                  border: "1px solid var(--border-subtle)",
                  wordBreak: "break-all",
                }}
              >
                {config.syncFolderPath}
              </div>
              {config.lastFolderError ? (
                <div style={{ fontSize: "0.72rem", color: "var(--status-dropped)" }}>
                  {config.lastFolderError}
                </div>
              ) : (
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                  {formatLastSync(config.lastFolderSyncAt)}
                </div>
              )}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={runFolderNow}
                  disabled={busyFolder}
                >
                  <RefreshCw size={13} className={busyFolder ? "spinner" : undefined} />
                  {busyFolder ? "Syncing…" : "Sync Folder Now"}
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={pickSyncFolder}
                  disabled={savingConfig}
                >
                  <FolderSync size={13} /> Change Folder
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => updateConfig({ syncFolderPath: null })}
                  disabled={savingConfig}
                >
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <div style={{ marginTop: "8px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              {isElectron ? (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={pickSyncFolder}
                  disabled={savingConfig}
                >
                  <FolderSync size={13} /> Choose Sync Folder
                </button>
              ) : (
                <>
                  <input
                    type="text"
                    placeholder="C:\Users\...\MLockerSync"
                    value={manualFolderInput}
                    onChange={(e) => setManualFolderInput(e.target.value)}
                    className="input-control"
                    style={{ flex: 1, minWidth: "180px", padding: "6px 10px", fontSize: "0.78rem" }}
                  />
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={pickSyncFolder}
                    disabled={savingConfig || !manualFolderInput.trim()}
                  >
                    <FolderSync size={13} /> Set Folder
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(removing)}
        title="Disconnect this phone?"
        message={`${removing?.name ?? "This phone"} will stop syncing with this account until you scan a new QR code.`}
        confirmText="Disconnect"
        confirmVariant="danger"
        onConfirm={() => {
          if (removing) void removeDevice(removing);
          setRemoving(null);
        }}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
