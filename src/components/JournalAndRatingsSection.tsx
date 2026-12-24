"use client";

import { useState } from "react";
import { Plus, Trash2, Eye } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import {
  JOURNAL_ENTRY_TYPES,
  RATING_CRITERIA_BY_TYPE,
  averageStructuredRating,
  parseStructuredRatings,
  type JournalEntryType,
} from "@/lib/domain/journal";
import { FORMAT_TAGS, FORMAT_TAG_LABELS } from "@/lib/domain/ecosystem-prefs";

interface JournalRow {
  id: string;
  entryType: string;
  unitLabel: string | null;
  title: string | null;
  body: string;
  isSpoiler: boolean;
  createdAt: string;
}

interface RatingHistoryRow {
  id: string;
  rating: number | null;
  isRewatch: boolean;
  note: string | null;
  recordedAt: string;
}

export default function JournalAndRatingsSection({
  mediaId,
  mediaType,
  structuredRatingsRaw,
  formatTag,
  onMediaUpdated,
}: {
  mediaId: string;
  mediaType: string;
  structuredRatingsRaw?: string | null;
  formatTag?: string | null;
  onMediaUpdated?: () => void;
}) {
  const { showToast } = useToast();
  const criteria = RATING_CRITERIA_BY_TYPE[mediaType] ?? RATING_CRITERIA_BY_TYPE.movie;
  const [scores, setScores] = useState<Record<string, number>>(() =>
    parseStructuredRatings(structuredRatingsRaw)
  );
  const [selectedFormat, setSelectedFormat] = useState(formatTag ?? "");
  const [entryType, setEntryType] = useState<JournalEntryType>("note");
  const [unitLabel, setUnitLabel] = useState("");
  const [body, setBody] = useState("");
  const [isSpoiler, setIsSpoiler] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());

  const { data: journalRes, refetch: refetchJournal } = useApi<{ entries: JournalRow[] }>(
    (signal) => apiFetch(`/api/media/${mediaId}/journal`, { signal }),
    [mediaId]
  );
  const { data: historyRes, refetch: refetchHistory } = useApi<{
    history: RatingHistoryRow[];
    delta: { first: number | null; latest: number | null; delta: number | null };
  }>((signal) => apiFetch(`/api/media/${mediaId}/rating-history`, { signal }), [mediaId]);

  const saveStructured = async (isRewatch = false) => {
    try {
      const avg = averageStructuredRating(scores);
      await apiFetch(`/api/media/${mediaId}`, {
        method: "PATCH",
        body: {
          structuredRatings: scores,
          formatTag: selectedFormat || null,
          ...(avg !== null ? { rating: avg } : {}),
          ...(isRewatch ? { isRewatch: true, ratingNote: "Rewatch comparison" } : {}),
        },
      });
      showToast(isRewatch ? "Rewatch rating recorded" : "Sub-ratings & format saved", "success");
      refetchHistory();
      onMediaUpdated?.();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to save sub-ratings"), "error");
    }
  };

  const addJournalEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    try {
      await apiFetch(`/api/media/${mediaId}/journal`, {
        method: "POST",
        body: {
          entryType,
          unitLabel: unitLabel.trim() || null,
          body: body.trim(),
          isSpoiler,
        },
      });
      setBody("");
      setUnitLabel("");
      setIsSpoiler(false);
      showToast("Journal entry added", "success");
      refetchJournal();
    } catch (err) {
      showToast(getErrorMessage(err, "Could not add journal entry"), "error");
    }
  };

  const deleteEntry = async (entryId: string) => {
    try {
      await apiFetch(`/api/media/${mediaId}/journal?entryId=${encodeURIComponent(entryId)}`, {
        method: "DELETE",
      });
      refetchJournal();
    } catch (err) {
      showToast(getErrorMessage(err, "Could not delete entry"), "error");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px", marginTop: "20px" }}>
      {/* Sub-ratings & format tag */}
      <div className="surface-card" style={{ padding: "18px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "12px" }}>
          <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--text-main)" }}>Structured Sub-Ratings & Subtype</h3>
          <select
            value={selectedFormat}
            onChange={(e) => setSelectedFormat(e.target.value)}
            className="input-control"
            style={{ width: "160px" }}
            aria-label="Sub-format tag"
          >
            <option value="">Standard format</option>
            {FORMAT_TAGS.map((tag) => (
              <option key={tag} value={tag}>{FORMAT_TAG_LABELS[tag]}</option>
            ))}
          </select>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px", marginBottom: "12px" }}>
          {criteria.map((c) => (
            <label key={c.key} style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
              <span>{c.label}: <strong style={{ color: "var(--accent)" }}>{scores[c.key] ?? "—"}</strong></span>
              <input
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={scores[c.key] ?? 0}
                onChange={(e) => setScores((prev) => ({ ...prev, [c.key]: Number(e.target.value) }))}
                style={{ accentColor: "var(--accent)" }}
              />
            </label>
          ))}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" onClick={() => saveStructured(false)} className="btn-primary btn-sm">
            Save Scores
          </button>
          <button type="button" onClick={() => saveStructured(true)} className="btn-secondary btn-sm">
            Log as Rewatch Rating
          </button>
        </div>

        {(historyRes?.history.length ?? 0) > 0 && (
          <div style={{ marginTop: "12px", fontSize: "0.78rem", color: "var(--text-muted)" }}>
            Rating history ({historyRes!.history.length}):{" "}
            {historyRes!.history
              .slice(0, 5)
              .map((h) => `${h.rating ?? "—"}${h.isRewatch ? " (rewatch)" : ""}`)
              .join(" → ")}
            {historyRes!.delta.delta !== null && historyRes!.history.length > 1
              ? ` · Change: ${historyRes!.delta.delta >= 0 ? "+" : ""}${historyRes!.delta.delta}`
              : ""}
          </div>
        )}
      </div>

      {/* Personal Journal */}
      <div className="surface-card" style={{ padding: "18px" }}>
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--text-main)" }}>Personal Journal & Quotes</h3>
        <form onSubmit={addJournalEntry} style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "14px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <select value={entryType} onChange={(e) => setEntryType(e.target.value as JournalEntryType)} className="input-control" style={{ width: "130px" }}>
              {JOURNAL_ENTRY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <input value={unitLabel} onChange={(e) => setUnitLabel(e.target.value)} placeholder="Ep / Ch (opt.)" className="input-control" style={{ width: "130px" }} />
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
              <input type="checkbox" checked={isSpoiler} onChange={(e) => setIsSpoiler(e.target.checked)} />
              Spoiler
            </label>
          </div>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={2}
            placeholder="Write a note, favourite quote, scene memory, or milestone..."
            className="input-control"
          />
          <button type="submit" disabled={!body.trim()} className="btn-primary btn-sm" style={{ alignSelf: "flex-start" }}>
            <Plus size={14} /> Add Entry
          </button>
        </form>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {(journalRes?.entries ?? []).map((entry) => (
            <div key={entry.id} style={{ padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "6px", display: "flex", justifyContent: "space-between", gap: "10px" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: "0.72rem", color: "var(--accent)", textTransform: "uppercase", marginBottom: "4px" }}>
                  {entry.entryType} {entry.unitLabel ? `· ${entry.unitLabel}` : ""} · {new Date(entry.createdAt).toLocaleDateString()}
                </div>
                {entry.isSpoiler && !revealedIds.has(entry.id) ? (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => setRevealedIds((p) => new Set(p).add(entry.id))}
                  >
                    <Eye size={13} /> Reveal spoiler
                  </button>
                ) : (
                  <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-main)", whiteSpace: "pre-wrap" }}>{entry.body}</p>
                )}
              </div>
              <button type="button" className="btn-ghost" onClick={() => deleteEntry(entry.id)} aria-label="Delete journal entry">
                <Trash2 size={14} style={{ color: "var(--text-muted)" }} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
