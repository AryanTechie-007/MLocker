"use client";

import { useState } from "react";
import { GitMerge, RefreshCw } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import type { DuplicateGroup } from "@/lib/domain/duplicates";
import { getMediaTypeLabel } from "@/lib/media-display";

export default function DuplicateMergePanel() {
  const { showToast } = useToast();
  const [selectedPrimary, setSelectedPrimary] = useState<Record<string, string>>({});
  const [mergingKey, setMergingKey] = useState<string | null>(null);

  const { data, loading, refetch } = useApi<{ groups: DuplicateGroup[]; totalDuplicateEntries: number }>(
    (signal) => apiFetch("/api/media/duplicates", { signal }),
    []
  );

  const groups = data?.groups ?? [];

  const handleMergeGroup = async (group: DuplicateGroup) => {
    const primaryId = selectedPrimary[group.key] || group.suggestedPrimaryId;
    const duplicates = group.items.filter((i) => i.id !== primaryId);
    if (duplicates.length === 0) return;

    setMergingKey(group.key);
    try {
      for (const dup of duplicates) {
        await apiFetch("/api/media/merge", {
          method: "POST",
          body: { primaryId, duplicateId: dup.id },
        });
      }
      showToast(`Merged ${duplicates.length} duplicate${duplicates.length === 1 ? "" : "s"}`, "success");
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to merge duplicates"), "error");
    } finally {
      setMergingKey(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
          Combines matching titles while keeping the highest progress, ratings, reviews, links, collections, and tracked sessions.
        </p>
        <button type="button" onClick={() => refetch()} disabled={loading} className="btn-secondary btn-sm">
          <RefreshCw size={13} /> Rescan
        </button>
      </div>

      {loading && !data ? (
        <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>Scanning library...</div>
      ) : groups.length === 0 ? (
        <div
          style={{
            padding: "12px",
            borderRadius: "var(--radius-control)",
            background: "var(--bg-primary)",
            border: "1px solid var(--border-subtle)",
            fontSize: "0.82rem",
            color: "var(--text-secondary)",
          }}
        >
          No duplicate titles detected in your library.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {groups.map((group) => {
            const primaryId = selectedPrimary[group.key] || group.suggestedPrimaryId;
            return (
              <div
                key={group.key}
                style={{
                  padding: "12px",
                  borderRadius: "var(--radius-card)",
                  background: "var(--bg-primary)",
                  border: "1px solid var(--border-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-primary)" }}>
                    {getMediaTypeLabel(group.mediaType)} · {group.items.length} matching entries
                  </div>
                  <button
                    type="button"
                    disabled={mergingKey === group.key}
                    onClick={() => handleMergeGroup(group)}
                    className="btn-primary btn-sm"
                  >
                    <GitMerge size={13} />
                    {mergingKey === group.key ? "Merging..." : "Merge into Selected"}
                  </button>
                </div>

                {group.items.map((item) => {
                  const isKeep = item.id === primaryId;
                  return (
                    <label
                      key={item.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "8px 10px",
                        borderRadius: "var(--radius-control)",
                        background: isKeep ? "var(--bg-elevated)" : "var(--bg-card)",
                        border: isKeep ? "1px solid var(--accent-border)" : "1px solid var(--border-subtle)",
                        cursor: "pointer",
                        fontSize: "0.8rem",
                      }}
                    >
                      <input
                        type="radio"
                        name={`dup-${group.key}`}
                        checked={isKeep}
                        onChange={() => setSelectedPrimary((prev) => ({ ...prev, [group.key]: item.id }))}
                        style={{ accentColor: "var(--accent)" }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                          {item.title} {item.year ? `(${item.year})` : ""}
                        </div>
                        <div style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
                          {item.status.replace(/_/g, " ")}
                          {item.rating ? ` · ★ ${item.rating}` : ""}
                          {item.watchedEpisodes ? ` · Ep ${item.watchedEpisodes}` : ""}
                          {item.readChapters ? ` · Ch ${item.readChapters}` : ""}
                          {item.hoursPlayed ? ` · ${item.hoursPlayed}h` : ""}
                          {item.externalSource ? ` · ${item.externalSource}` : ""}
                        </div>
                      </div>
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: "0.68rem",
                          color: isKeep ? "var(--accent)" : "var(--text-muted)",
                        }}
                      >
                        {isKeep ? "KEEP" : "MERGE"}
                      </span>
                    </label>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
