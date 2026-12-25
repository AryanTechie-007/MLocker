"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Pause, Play, Plus, RefreshCw } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { getMediaProgress, getQuickIncrementSpec } from "@/lib/media-display";
import type { UserMediaItem } from "@/lib/types";

export default function QuickLogPage() {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [trackingEnabled, setTrackingEnabled] = useState<boolean>(true);
  const [toggling, setToggling] = useState(false);

  const { data, loading, refetch } = useApi<UserMediaItem[]>(
    async (signal) => {
      const res = await apiFetch<{ items: UserMediaItem[] }>(
        "/api/media?status=in_progress&sortBy=updatedAt&sortOrder=desc&limit=12",
        { signal }
      );
      return res.items ?? [];
    },
    [],
    { initialData: [] }
  );

  useEffect(() => {
    apiFetch<{ trackingPreferences?: { enabled?: boolean } }>("/api/tracking/toggle")
      .then((res) => {
        if (typeof res?.trackingPreferences?.enabled === "boolean") {
          setTrackingEnabled(res.trackingPreferences.enabled);
        }
      })
      .catch(() => {});

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        window.close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleToggleTracking = async () => {
    setToggling(true);
    const next = !trackingEnabled;
    try {
      await apiFetch("/api/tracking/toggle", {
        method: "POST",
        body: { enabled: next },
      });
      setTrackingEnabled(next);
      showToast(next ? "Tracking resumed" : "Tracking paused", "info");
    } catch (err) {
      showToast(getErrorMessage(err, "Could not toggle tracking"), "error");
    } finally {
      setToggling(false);
    }
  };

  const handleIncrement = async (item: UserMediaItem) => {
    const spec = getQuickIncrementSpec(item);
    if (!spec) return;
    setBusyId(item.id);
    try {
      await apiFetch(`/api/media/${item.id}`, {
        method: "PATCH",
        body: spec.patch,
      });
      showToast(spec.message, "success");
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to update progress"), "error");
    } finally {
      setBusyId(null);
    }
  };

  const items = data ?? [];

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--bg-primary)",
        color: "var(--text-primary)",
        padding: "14px",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <BrandMark size={22} />
          <strong style={{ fontSize: "0.92rem", letterSpacing: "-0.01em" }}>Quick-Log</strong>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <button
            type="button"
            disabled={toggling}
            onClick={handleToggleTracking}
            className={trackingEnabled ? "btn-secondary btn-sm" : "btn-primary btn-sm"}
            title={trackingEnabled ? "Pause activity tracking" : "Resume activity tracking"}
            style={{ padding: "4px 8px", fontSize: "0.74rem" }}
          >
            {trackingEnabled ? <Pause size={12} /> : <Play size={12} />}
            {trackingEnabled ? "Pause" : "Resume"}
          </button>
          <button
            type="button"
            onClick={() => refetch()}
            className="btn-icon"
            aria-label="Refresh list"
            style={{ width: "28px", height: "28px" }}
          >
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", padding: "12px 0" }}>
          Loading in-progress titles…
        </div>
      ) : items.length === 0 ? (
        <div
          className="surface-card"
          style={{ padding: "18px", textAlign: "center", fontSize: "0.8rem", color: "var(--text-secondary)" }}
        >
          Nothing currently in progress.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          {items.map((item) => {
            const spec = getQuickIncrementSpec(item);
            const prog = getMediaProgress(item);
            return (
              <div
                key={item.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  padding: "9px 10px",
                  borderRadius: "8px",
                  background: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <Link
                  href={`/media/${item.id}`}
                  style={{ flex: 1, minWidth: 0, textDecoration: "none", color: "inherit" }}
                >
                  <div
                    style={{
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {item.title}
                  </div>
                  <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--text-muted)" }}>
                    {prog.text || item.mediaType.toUpperCase()}
                  </div>
                </Link>
                {spec && (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleIncrement(item)}
                    className="btn-primary btn-sm"
                    style={{ padding: "4px 9px", fontSize: "0.72rem", flexShrink: 0 }}
                  >
                    <Plus size={12} /> {spec.label.replace(/^\+/, "")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div style={{ marginTop: "auto", fontSize: "0.68rem", color: "var(--text-muted)", textAlign: "center" }}>
        Press Ctrl+Shift+M to toggle · Esc to close
      </div>
    </div>
  );
}
