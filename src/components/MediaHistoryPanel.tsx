"use client";

import { useState } from "react";
import {
  Check,
  History,
  Link2,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Layers,
} from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import type { MediaUnitItem, TitleHistoryResponse } from "@/lib/api/types";

interface MediaHistoryPanelProps {
  mediaId: string;
  mediaType: string;
  onChanged?: () => void;
}

const DEFAULT_GAME_MILESTONES = [
  "Main Story",
  "Side Quests",
  "DLC / Expansions",
  "100% Completion",
];

function unitLabelForType(mediaType: string): {
  kind: "episode" | "chapter" | "milestone" | "movie";
  singular: string;
  plural: string;
  repeatVerb: string;
} {
  const norm = mediaType === "book" ? "novel" : mediaType;
  if (norm === "anime" || norm === "tv") {
    return { kind: "episode", singular: "Episode", plural: "Episodes", repeatVerb: "Rewatch" };
  }
  if (norm === "manga" || norm === "novel") {
    return { kind: "chapter", singular: "Chapter", plural: "Chapters", repeatVerb: "Reread" };
  }
  if (norm === "game") {
    return { kind: "milestone", singular: "Milestone", plural: "Milestones", repeatVerb: "Replay" };
  }
  return { kind: "movie", singular: "Viewing", plural: "Viewings", repeatVerb: "Rewatch" };
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export default function MediaHistoryPanel({
  mediaId,
  mediaType,
  onChanged,
}: MediaHistoryPanelProps) {
  const { showToast } = useToast();
  const labels = unitLabelForType(mediaType);

  const [seasonNum, setSeasonNum] = useState("1");
  const [unitCount, setUnitCount] = useState(labels.kind === "episode" ? "12" : "10");
  const [startNum, setStartNum] = useState("1");
  const [customMilestone, setCustomMilestone] = useState("");
  const [providerName, setProviderName] = useState("anilist");
  const [providerId, setProviderId] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: history, loading, refetch } = useApi<TitleHistoryResponse | null>(
    async (signal) => {
      return await apiFetch<TitleHistoryResponse>(`/api/media/${mediaId}/history`, { signal });
    },
    [mediaId],
    { initialData: null }
  );

  const syncAfterMutation = () => {
    void refetch();
    onChanged?.();
  };

  const trackableUnits = (history?.units ?? []).filter(
    (u) => u.kind !== "season" && u.kind !== "volume"
  );
  const seasonUnits = (history?.units ?? []).filter(
    (u) => u.kind === "season" || u.kind === "volume"
  );
  const events = history?.events ?? [];
  const providerRefs = history?.providerRefs ?? [];
  const summary = history?.summary;
  const activeCycle = Math.max(summary?.latestCycle ?? 1, (summary?.repeatCount ?? 0) + 1);

  // Derive current completion state + cycle counts per unit from live events
  const unitState = new Map<string, { completed: boolean; cycles: number; latestEventId: string | null }>();
  const chronological = events.slice().reverse();
  for (const ev of chronological) {
    if (!ev.unitId) continue;
    const prev = unitState.get(ev.unitId) ?? { completed: false, cycles: 0, latestEventId: null };
    if (ev.type === "completed") {
      unitState.set(ev.unitId, {
        completed: true,
        cycles: prev.cycles + 1,
        latestEventId: ev.id,
      });
    } else if (ev.type === "uncompleted") {
      unitState.set(ev.unitId, {
        completed: false,
        cycles: prev.cycles,
        latestEventId: ev.id,
      });
    }
  }

  const handleGenerateUnits = async () => {
    const count = Math.max(1, Math.min(200, Number(unitCount) || 1));
    const start = Math.max(0, Number(startNum) || 1);
    const parentSeason =
      labels.kind === "episode" ? Math.max(1, Number(seasonNum) || 1) : null;
    setBusy(true);
    try {
      await apiFetch(`/api/media/${mediaId}/units`, {
        method: "POST",
        body: {
          kind: labels.kind,
          count,
          startNumber: start,
          parentSeasonNumber: parentSeason,
        },
      });
      showToast(
        `Added ${count} ${count === 1 ? labels.singular.toLowerCase() : labels.plural.toLowerCase()}`,
        "success"
      );
      syncAfterMutation();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to add units"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddGameMilestones = async (preset: boolean) => {
    const trimmed = customMilestone.trim();
    if (!preset && !trimmed) return;
    setBusy(true);
    try {
      await apiFetch(`/api/media/${mediaId}/units`, {
        method: "POST",
        body: preset
          ? {
              kind: "milestone",
              count: DEFAULT_GAME_MILESTONES.length,
              startNumber: 1,
              labels: DEFAULT_GAME_MILESTONES,
            }
          : {
              kind: "milestone",
              count: 1,
              startNumber: trackableUnits.length + 1,
              labels: [trimmed],
            },
      });
      setCustomMilestone("");
      showToast(preset ? "Default milestones added" : "Milestone added", "success");
      syncAfterMutation();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to add milestone"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleUnit = async (unit: MediaUnitItem) => {
    const cur = unitState.get(unit.id);
    const nextType = cur?.completed ? "uncompleted" : "completed";
    setBusy(true);
    try {
      await apiFetch(`/api/media/${mediaId}/events`, {
        method: "POST",
        body: {
          unitId: unit.id,
          type: nextType,
          cycle: activeCycle,
        },
      });
      syncAfterMutation();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to update unit"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRateUnit = async (unit: MediaUnitItem, rating: number) => {
    setBusy(true);
    try {
      await apiFetch(`/api/media/${mediaId}/events`, {
        method: "POST",
        body: {
          unitId: unit.id,
          type: "rated",
          cycle: activeCycle,
          rating,
        },
      });
      showToast(`Rated ${unit.name || `${labels.singular} ${unit.number}`} ★ ${rating}`, "success");
      syncAfterMutation();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to rate unit"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleStartRewatch = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ cycle: number }>(`/api/media/${mediaId}/rewatch`, {
        method: "POST",
        body: { note: `Started ${labels.repeatVerb.toLowerCase()} #${activeCycle}` },
      });
      showToast(`${labels.repeatVerb} cycle ${res.cycle} started — history preserved`, "success");
      syncAfterMutation();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to start repeat cycle"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/media/${mediaId}/events/${eventId}`, { method: "DELETE" });
      showToast("Event removed", "info");
      syncAfterMutation();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to remove event"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddProvider = async () => {
    const cleanId = providerId.trim();
    if (!cleanId) return;
    setBusy(true);
    try {
      await apiFetch(`/api/media/${mediaId}/providers`, {
        method: "POST",
        body: { provider: providerName, externalId: cleanId },
      });
      setProviderId("");
      showToast("Provider reference linked", "success");
      syncAfterMutation();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to link provider"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveProvider = async (refId: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/media/${mediaId}/providers/${refId}`, { method: "DELETE" });
      syncAfterMutation();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to remove provider"), "error");
    } finally {
      setBusy(false);
    }
  };

  const unitsById = new Map(trackableUnits.map((u) => [u.id, u]));

  return (
    <section
      className="surface-card"
      style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "18px" }}
      aria-label="Units, repeat history, and providers"
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Layers size={16} style={{ color: "var(--accent)" }} />
            <h2 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700, color: "var(--text-primary)" }}>
              {labels.plural} &amp; Event History
            </h2>
            {(summary?.repeatCount ?? 0) > 0 && (
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.7rem",
                  padding: "2px 7px",
                  borderRadius: "999px",
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                  border: "1px solid var(--accent-border)",
                }}
              >
                ×{(summary?.repeatCount ?? 0) + 1} · {labels.repeatVerb}
              </span>
            )}
          </div>
          <p style={{ margin: "3px 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            {summary
              ? `${summary.completedUniqueCount} of ${summary.trackableUnitCount} completed (${summary.completionPercent}%)${
                  summary.averageUnitRating !== null ? ` · Avg ★ ${summary.averageUnitRating}` : ""
                } · Cycle ${activeCycle}`
              : "Track individual units, ratings, and full repeat history."}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={busy || loading}
          onClick={() => void handleStartRewatch()}
        >
          <RotateCcw size={13} />
          Start {labels.repeatVerb}
        </button>
      </div>

      {/* Unit Generator / Milestone Adder */}
      {labels.kind === "milestone" ? (
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            value={customMilestone}
            onChange={(e) => setCustomMilestone(e.target.value)}
            placeholder="Add milestone (e.g. Defeat final boss)"
            className="input-control"
            style={{ flex: "1 1 200px", height: "36px" }}
          />
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={busy || !customMilestone.trim()}
            onClick={() => void handleAddGameMilestones(false)}
          >
            <Plus size={13} /> Add
          </button>
          {trackableUnits.length === 0 && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={busy}
              onClick={() => void handleAddGameMilestones(true)}
            >
              Add Standard Milestones
            </button>
          )}
        </div>
      ) : labels.kind === "movie" ? (
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await apiFetch(`/api/media/${mediaId}/events`, {
                  method: "POST",
                  body: {
                    type: "completed",
                    cycle: activeCycle,
                    note: `Watched movie (cycle ${activeCycle})`,
                  },
                });
                showToast("Movie viewing logged", "success");
                syncAfterMutation();
              } catch (err) {
                showToast(getErrorMessage(err, "Failed to log viewing"), "error");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Check size={13} /> Log Viewing
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          {labels.kind === "episode" && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
              Season
              <input
                type="number"
                min={1}
                max={100}
                value={seasonNum}
                onChange={(e) => setSeasonNum(e.target.value)}
                className="input-control"
                style={{ width: "64px", height: "34px" }}
              />
            </label>
          )}
          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            Start #
            <input
              type="number"
              min={1}
              max={10000}
              value={startNum}
              onChange={(e) => setStartNum(e.target.value)}
              className="input-control"
              style={{ width: "74px", height: "34px" }}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            Count
            <input
              type="number"
              min={1}
              max={200}
              value={unitCount}
              onChange={(e) => setUnitCount(e.target.value)}
              className="input-control"
              style={{ width: "74px", height: "34px" }}
            />
          </label>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={busy}
            onClick={() => void handleGenerateUnits()}
          >
            <Plus size={13} /> Add {labels.plural}
          </button>
        </div>
      )}

      {/* Trackable Unit Checklist */}
      {trackableUnits.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {seasonUnits.length > 0 && (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {seasonUnits.map((s) => (
                <span
                  key={s.id}
                  style={{
                    fontSize: "0.72rem",
                    fontFamily: "var(--font-mono)",
                    color: "var(--text-secondary)",
                    background: "var(--bg-subtle)",
                    border: "1px solid var(--border-subtle)",
                    padding: "2px 8px",
                    borderRadius: "6px",
                  }}
                >
                  {s.name || `${s.kind} ${s.number}`}
                </span>
              ))}
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))",
              gap: "8px",
              maxHeight: "340px",
              overflowY: "auto",
            }}
          >
            {trackableUnits.map((unit) => {
              const st = unitState.get(unit.id);
              const done = Boolean(st?.completed);
              const unitRating = summary?.unitRatings?.[unit.id];
              return (
                <div
                  key={unit.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "6px",
                    padding: "8px 10px",
                    borderRadius: "var(--radius-control)",
                    background: done ? "var(--accent-soft)" : "var(--bg-subtle)",
                    border: done ? "1px solid var(--accent-border)" : "1px solid var(--border-subtle)",
                  }}
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleUnit(unit)}
                    style={{
                      all: "unset",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "7px",
                      minWidth: 0,
                      flex: 1,
                    }}
                    title={done ? "Mark incomplete" : "Mark complete"}
                  >
                    <span
                      style={{
                        width: "18px",
                        height: "18px",
                        borderRadius: "5px",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        background: done ? "var(--accent)" : "transparent",
                        border: done ? "1px solid var(--accent)" : "1px solid var(--border-strong)",
                        color: done ? "#111110" : "transparent",
                      }}
                    >
                      <Check size={12} strokeWidth={3} />
                    </span>
                    <span
                      style={{
                        fontSize: "0.8rem",
                        fontWeight: done ? 600 : 500,
                        color: "var(--text-primary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {unit.name || `${labels.singular} ${unit.number}`}
                    </span>
                    {(st?.cycles ?? 0) > 1 && (
                      <span style={{ fontSize: "0.66rem", fontFamily: "var(--font-mono)", color: "var(--accent)" }}>
                        ×{st?.cycles}
                      </span>
                    )}
                  </button>
                  <select
                    aria-label={`Rate ${unit.name || unit.number}`}
                    value={unitRating !== undefined ? String(unitRating) : ""}
                    disabled={busy}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (e.target.value && Number.isFinite(val)) {
                        void handleRateUnit(unit, val);
                      }
                    }}
                    style={{
                      fontSize: "0.7rem",
                      fontFamily: "var(--font-mono)",
                      background: "transparent",
                      color: unitRating !== undefined ? "var(--accent)" : "var(--text-muted)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: "4px",
                      padding: "2px 4px",
                      cursor: "pointer",
                    }}
                  >
                    <option value="">★</option>
                    {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Multi-Provider References */}
      <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", fontWeight: 600, color: "var(--text-primary)" }}>
          <Link2 size={14} style={{ color: "var(--accent)" }} />
          Provider References
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
          {providerRefs.length === 0 ? (
            <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>No external IDs linked yet.</span>
          ) : (
            providerRefs.map((ref) => (
              <span
                key={ref.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.73rem",
                  fontFamily: "var(--font-mono)",
                  padding: "3px 8px",
                  borderRadius: "999px",
                  background: "var(--bg-subtle)",
                  border: ref.isPrimary ? "1px solid var(--accent-border)" : "1px solid var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                {ref.provider}:{ref.externalId}
                <button
                  type="button"
                  onClick={() => void handleRemoveProvider(ref.id)}
                  aria-label={`Remove ${ref.provider} reference`}
                  style={{ all: "unset", cursor: "pointer", color: "var(--text-muted)", display: "inline-flex" }}
                >
                  <Trash2 size={11} />
                </button>
              </span>
            ))
          )}
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <select
            value={providerName}
            onChange={(e) => setProviderName(e.target.value)}
            className="select-control"
            aria-label="Provider source"
            style={{ width: "130px", height: "32px", padding: "4px 8px", fontSize: "0.78rem" }}
          >
            <option value="anilist">AniList</option>
            <option value="mal">MAL</option>
            <option value="kitsu">Kitsu</option>
            <option value="tvmaze">TVMaze</option>
            <option value="itunes">iTunes</option>
            <option value="steam">Steam</option>
            <option value="openlibrary">OpenLibrary</option>
            <option value="wikipedia">Wikipedia</option>
            <option value="tmdb">TMDB</option>
          </select>
          <input
            type="text"
            value={providerId}
            onChange={(e) => setProviderId(e.target.value)}
            placeholder="External ID"
            className="input-control"
            style={{ flex: "1 1 140px", height: "32px", fontSize: "0.78rem" }}
          />
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={busy || !providerId.trim()}
            onClick={() => void handleAddProvider()}
          >
            <Plus size={12} /> Link ID
          </button>
        </div>
      </div>

      {/* Event History Feed */}
      <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", fontWeight: 600, color: "var(--text-primary)" }}>
          <History size={14} style={{ color: "var(--accent)" }} />
          Event History ({events.length})
        </div>
        {events.length === 0 ? (
          <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--text-muted)" }}>
            No unit or repeat events recorded yet.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "220px", overflowY: "auto" }}>
            {events.slice(0, 30).map((ev) => {
              const unit = ev.unitId ? unitsById.get(ev.unitId) : null;
              return (
                <div
                  key={ev.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    padding: "6px 10px",
                    borderRadius: "6px",
                    background: "var(--bg-subtle)",
                    fontSize: "0.78rem",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--accent)", textTransform: "uppercase" }}>
                      {ev.type}
                    </span>
                    <span style={{ color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {unit ? unit.name || `${labels.singular} ${unit.number}` : ev.note || `Cycle ${ev.cycle}`}
                    </span>
                    {ev.rating !== null && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "2px", color: "var(--accent)", fontFamily: "var(--font-mono)", fontSize: "0.72rem" }}>
                        <Star size={11} /> {ev.rating}
                      </span>
                    )}
                    {ev.cycle > 1 && (
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--text-muted)" }}>
                        cycle {ev.cycle}
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                    <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                      {formatShortDate(ev.occurredAt)}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteEvent(ev.id)}
                      aria-label="Remove event"
                      style={{ all: "unset", cursor: "pointer", color: "var(--text-muted)", display: "inline-flex" }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
