"use client";

import { useState } from "react";
import { Heart, HeartOff, Tag, Trash2, X } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import type { Collection } from "@/lib/types";

type BulkPayload =
  | { action: "setStatus"; status: string }
  | { action: "setFavorite"; isFavorite: boolean }
  | { action: "addToCollection"; collectionId: string }
  | { action: "addTags"; tags: string[] }
  | { action: "removeTags"; tags: string[] }
  | { action: "delete" };

interface BulkResult {
  updated: number;
  skipped: number;
  alreadyInList?: number;
}

interface Props {
  selectedIds: string[];
  visibleCount: number;
  onSelectAll: () => void;
  onClear: () => void;
  onDone: () => void;
  /** Called after any change so the library reloads. */
  onChanged: (action: BulkPayload["action"]) => void;
}

const STATUS_OPTIONS = [
  ["in_progress", "In Progress"],
  ["completed", "Completed"],
  ["plan_to_consume", "Planned"],
  ["on_hold", "On Hold"],
  ["dropped", "Dropped"],
] as const;

const plural = (n: number) => `${n} ${n === 1 ? "title" : "titles"}`;

export default function BulkActionBar({
  selectedIds,
  visibleCount,
  onSelectAll,
  onClear,
  onDone,
  onChanged,
}: Props) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const { data: collections } = useApi<Collection[]>(
    async (signal) => (await apiFetch<{ collections: Collection[] }>("/api/collections", { signal })).collections || [],
    []
  );
  const count = selectedIds.length;

  const run = async (payload: BulkPayload, describe: (r: BulkResult) => string) => {
    if (count === 0) return;
    setBusy(true);
    try {
      const result = await apiFetch<BulkResult>("/api/media/bulk", {
        method: "POST",
        body: { ...payload, ids: selectedIds },
      });
      showToast(describe(result), "success");
      onChanged(payload.action);
    } catch (err) {
      showToast(getErrorMessage(err, "Couldn't update the selected titles"), "error");
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div className="bulk-bar" role="toolbar" aria-label="Bulk actions">
      <strong style={{ fontSize: "0.85rem", marginRight: 4 }}>{count} selected</strong>
      <button type="button" className="btn-ghost btn-sm" onClick={onSelectAll} disabled={busy}>
        Select all {visibleCount}
      </button>
      {count > 0 && (
        <button type="button" className="btn-ghost btn-sm" onClick={onClear} disabled={busy}>
          Clear
        </button>
      )}

      <span style={{ flex: 1 }} />

      <select
        className="select-control"
        aria-label="Set status for selected titles"
        value=""
        disabled={busy || count === 0}
        onChange={(e) => {
          const status = e.target.value;
          const label = STATUS_OPTIONS.find(([v]) => v === status)?.[1] ?? status;
          if (status) void run({ action: "setStatus", status }, (r) => `${plural(r.updated)} set to ${label}`);
        }}
        style={{ width: "auto", height: 32, padding: "4px 10px", fontSize: "0.8rem" }}
      >
        <option value="">Set status…</option>
        {STATUS_OPTIONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>

      <select
        className="select-control"
        aria-label="Add selected titles to a list"
        value=""
        disabled={busy || count === 0 || !collections || collections.length === 0}
        onChange={(e) => {
          const collectionId = e.target.value;
          const name = collections?.find((c) => c.id === collectionId)?.name ?? "list";
          if (collectionId) {
            void run({ action: "addToCollection", collectionId }, (r) =>
              r.alreadyInList
                ? `Added ${plural(r.updated)} to ${name} (${r.alreadyInList} already there)`
                : `Added ${plural(r.updated)} to ${name}`
            );
          }
        }}
        style={{ width: "auto", height: 32, padding: "4px 10px", fontSize: "0.8rem" }}
        title={collections && collections.length === 0 ? "Create a list first on the Lists page" : undefined}
      >
        <option value="">{collections && collections.length === 0 ? "No lists yet" : "Add to list…"}</option>
        {(collections || []).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>

      <button
        type="button"
        className="btn-secondary btn-sm"
        disabled={busy || count === 0}
        onClick={() => void run({ action: "setFavorite", isFavorite: true }, (r) => `${plural(r.updated)} added to favorites`)}
        title="Add to favorites"
      >
        <Heart size={13} /> Favorite
      </button>
      <button
        type="button"
        className="btn-secondary btn-sm"
        disabled={busy || count === 0}
        onClick={() => void run({ action: "setFavorite", isFavorite: false }, (r) => `${plural(r.updated)} removed from favorites`)}
        title="Remove from favorites"
      >
        <HeartOff size={13} /> Unfavorite
      </button>
      <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
        <input
          type="text"
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          placeholder="Tag…"
          aria-label="Tag name for selected titles"
          className="input-control"
          style={{ width: "110px", height: "32px", padding: "4px 8px", fontSize: "0.78rem" }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && tagInput.trim() && count > 0) {
              const tags = tagInput.split(",").map((t) => t.trim()).filter(Boolean);
              if (tags.length) {
                setTagInput("");
                void run({ action: "addTags", tags }, (r) => `Tagged ${plural(r.updated)}`);
              }
            }
          }}
        />
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={busy || count === 0 || !tagInput.trim()}
          onClick={() => {
            const tags = tagInput.split(",").map((t) => t.trim()).filter(Boolean);
            if (tags.length) {
              setTagInput("");
              void run({ action: "addTags", tags }, (r) => `Tagged ${plural(r.updated)}`);
            }
          }}
          title="Add comma-separated tags"
        >
          <Tag size={13} /> Tag
        </button>
      </div>
      <button
        type="button"
        className="btn-secondary btn-sm"
        disabled={busy || count === 0}
        onClick={() => setConfirmDelete(true)}
        style={{ color: "var(--status-dropped)" }}
      >
        <Trash2 size={13} /> Remove
      </button>
      <button type="button" className="btn-icon" onClick={onDone} aria-label="Exit selection" title="Done" style={{ width: 32, height: 32 }}>
        <X size={15} />
      </button>

      <ConfirmDialog
        isOpen={confirmDelete}
        title={`Remove ${plural(count)}?`}
        message={`This removes ${plural(count)} from your library, along with their ratings, notes, links and session history. This can't be undone. Export your library first if you might want them back.`}
        confirmText="Remove"
        confirmVariant="danger"
        loading={busy}
        onConfirm={() => void run({ action: "delete" }, (r) => `Removed ${plural(r.updated)}`)}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
