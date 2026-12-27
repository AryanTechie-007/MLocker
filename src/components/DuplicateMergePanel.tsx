"use client";

import { useState } from "react";
import { GitMerge, RefreshCw } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import type { DuplicateGroup } from "@/lib/domain/duplicates";
import { getMediaTypeLabel } from "@/lib/media-display";

interface MergePreview {
  groupKey: string;
  primaryTitle: string;
  duplicateTitle: string;
  mergedFields: Record<string, unknown>;
  reassignedCounts: {
    sources: number;
    collections: number;
    sessions: number;
    journalEntries: number;
    ratingHistory: number;
    providerRefs?: number;
    units?: number;
    mediaEvents?: number;
  };
}

export default function DuplicateMergePanel() {
  const { showToast } = useToast();
  const [selectedPrimary, setSelectedPrimary] = useState<Record<string, string>>({});
  const [mergingKey, setMergingKey] = useState<string | null>(null);
  const [previewingKey, setPreviewingKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<MergePreview | null>(null);

  const { data, loading, refetch } = useApi<{ groups: DuplicateGroup[]; totalDuplicateEntries: number }>(
    (signal) => apiFetch("/api/media/duplicates", { signal }),
    []
  );

  const groups = data?.groups ?? [];

  const handlePreviewGroup = async (group: DuplicateGroup) => {
    const primaryId = selectedPrimary[group.key] || group.suggestedPrimaryId;
    const duplicates = group.items.filter((i) => i.id !== primaryId);
    if (duplicates.length === 0) return;

    setPreviewingKey(group.key);
    try {
      const res = await apiFetch<Omit<MergePreview, "groupKey">>("/api/media/merge", {
        method: "POST",
        body: { primaryId, duplicateId: duplicates[0].id, dryRun: true },
      });
      setPreview({ ...res, groupKey: group.key });
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to preview merge"), "error");
    } finally {
      setPreviewingKey(null);
    }
  };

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
      setPreview(null);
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
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-primary)" }}>
                      {getMediaTypeLabel(group.mediaType)} · {group.items.length} matching entries
                    </span>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.66rem",
                        padding: "2px 6px",
                        borderRadius: "999px",
                        background: "var(--bg-elevated)",
                        color: group.matchReason === "title" ? "var(--text-muted)" : "var(--accent)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      {group.matchReason === "both"
                        ? "Title + Provider ID"
                        : group.matchReason === "provider_ref"
                          ? `Shared ID: ${group.sharedProviderKeys.slice(0, 2).join(", ")}`
                          : "Matching title"}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      disabled={previewingKey === group.key || mergingKey === group.key}
                      onClick={() => handlePreviewGroup(group)}
                      className="btn-secondary btn-sm"
                    >
                      {previewingKey === group.key ? "Previewing..." : "Preview Merge"}
                    </button>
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
                </div>

                {preview && preview.groupKey === group.key && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "var(--radius-control)",
                      background: "var(--bg-subtle)",
                      border: "1px solid var(--accent-border)",
                      fontSize: "0.78rem",
                      color: "var(--text-secondary)",
                      lineHeight: 1.5,
                    }}
                  >
                    <div style={{ fontWeight: 700, color: "var(--accent)", marginBottom: "4px" }}>
                      Dry-Run Preview: &ldquo;{preview.duplicateTitle}&rdquo; → &ldquo;{preview.primaryTitle}&rdquo;
                    </div>
                    <div>
                      Will reassign: {preview.reassignedCounts.sources} link(s),{" "}
                      {preview.reassignedCounts.collections} list(s),{" "}
                      {preview.reassignedCounts.sessions} session(s),{" "}
                      {preview.reassignedCounts.journalEntries} note(s),{" "}
                      {preview.reassignedCounts.ratingHistory} rating record(s)
                      {(preview.reassignedCounts.providerRefs ?? 0) > 0 ||
                      (preview.reassignedCounts.units ?? 0) > 0 ||
                      (preview.reassignedCounts.mediaEvents ?? 0) > 0
                        ? `, ${preview.reassignedCounts.providerRefs ?? 0} provider ref(s), ${preview.reassignedCounts.units ?? 0} unit(s), ${preview.reassignedCounts.mediaEvents ?? 0} history event(s)`
                        : ""}
                      .
                    </div>
                    <div>
                      Resulting status:{" "}
                      <strong style={{ color: "var(--text-primary)" }}>
                        {String(preview.mergedFields.status ?? "").replace(/_/g, " ") || "unchanged"}
                      </strong>
                      {typeof preview.mergedFields.rating === "number"
                        ? ` · ★ ${preview.mergedFields.rating}`
                        : ""}
                      {typeof preview.mergedFields.watchedEpisodes === "number"
                        ? ` · Ep ${preview.mergedFields.watchedEpisodes}`
                        : ""}
                      {typeof preview.mergedFields.readChapters === "number"
                        ? ` · Ch ${preview.mergedFields.readChapters}`
                        : ""}
                      {typeof preview.mergedFields.hoursPlayed === "number"
                        ? ` · ${preview.mergedFields.hoursPlayed}h`
                        : ""}
                    </div>
                  </div>
                )}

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
