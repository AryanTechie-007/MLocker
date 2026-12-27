"use client";

import { useState } from "react";
import { GitBranch, Plus, Trash2 } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import {
  RELATION_TYPES,
  sortFranchiseEntries,
  type FranchiseOrderMode,
  type FranchiseProgress,
} from "@/lib/domain/franchise-engine";

interface FranchiseEntryView {
  id: string;
  title: string;
  mediaType: string;
  relationType: string;
  isCanon: boolean;
  chronologicalOrder: number;
  releaseOrder: number;
  recommendedOrder: number;
  userMediaId: string | null;
}

interface FranchiseView {
  id: string;
  name: string;
  description: string | null;
  entries: FranchiseEntryView[];
  progress: FranchiseProgress;
}

export default function FranchisesPanel() {
  const { showToast } = useToast();
  const [name, setName] = useState("");
  const [orderMode, setOrderMode] = useState<FranchiseOrderMode>("recommended");
  const [entryTitleByFranchise, setEntryTitleByFranchise] = useState<Record<string, string>>({});
  const [entryRelationByFranchise, setEntryRelationByFranchise] = useState<Record<string, string>>({});

  const { data, refetch } = useApi<{ franchises: FranchiseView[] }>(
    (signal) => apiFetch("/api/franchises", { signal }),
    []
  );

  const createFranchise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await apiFetch("/api/franchises", {
        method: "POST",
        body: { name: name.trim() },
      });
      setName("");
      showToast("Franchise map created", "success");
      void refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to create franchise"), "error");
    }
  };

  const addEntry = async (franchiseId: string, nextOrder: number) => {
    const title = (entryTitleByFranchise[franchiseId] ?? "").trim();
    if (!title) return;
    const relationType = entryRelationByFranchise[franchiseId] ?? "sequel";
    try {
      await apiFetch(`/api/franchises/${encodeURIComponent(franchiseId)}`, {
        method: "PATCH",
        body: {
          addEntry: {
            title,
            mediaType: "movie",
            relationType,
            isCanon: relationType !== "side_story",
            chronologicalOrder: nextOrder,
            releaseOrder: nextOrder,
            recommendedOrder: nextOrder,
          },
        },
      });
      setEntryTitleByFranchise((prev) => ({ ...prev, [franchiseId]: "" }));
      showToast("Added franchise entry", "success");
      void refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to add franchise entry"), "error");
    }
  };

  const deleteFranchise = async (id: string) => {
    try {
      await apiFetch(`/api/franchises/${encodeURIComponent(id)}`, { method: "DELETE" });
      showToast("Franchise deleted", "info");
      void refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to delete franchise"), "error");
    }
  };

  return (
    <div className="surface-card" style={{ padding: "18px", marginTop: "24px", display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <GitBranch size={17} style={{ color: "var(--accent)" }} />
          <h2 style={{ margin: 0, fontSize: "1.05rem", color: "var(--text-main)" }}>
            Franchise Intelligence &amp; Relationship Maps
          </h2>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {(["recommended", "chronological", "release"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={orderMode === m ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
              style={{ fontSize: "0.72rem", textTransform: "capitalize" }}
              onClick={() => setOrderMode(m)}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={createFranchise} style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New franchise universe (e.g. Fate, Dune, Star Wars)"
          className="input-control"
          style={{ flex: "1 1 240px" }}
        />
        <button type="submit" disabled={!name.trim()} className="btn-primary btn-sm">
          <Plus size={14} /> Create Franchise
        </button>
      </form>

      {(data?.franchises.length ?? 0) === 0 ? (
        <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-muted)" }}>
          No franchise maps yet. Group prequels, sequels, spin-offs, and adaptations with canon completion tracking.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {data?.franchises.map((f) => {
            const ordered = sortFranchiseEntries(f.entries, orderMode);
            return (
              <div
                key={f.id}
                style={{
                  padding: "12px",
                  borderRadius: "8px",
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "0.94rem", color: "var(--text-main)" }}>{f.name}</div>
                    <div style={{ fontSize: "0.74rem", fontFamily: "var(--font-mono)", color: "var(--accent)" }}>
                      {f.progress.completionPercent}% canon complete · {f.progress.totalEntries} entries
                      {f.progress.nextUnfinishedTitle ? ` · Next: ${f.progress.nextUnfinishedTitle}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`Delete franchise ${f.name}`}
                    onClick={() => void deleteFranchise(f.id)}
                  >
                    <Trash2 size={14} style={{ color: "var(--text-muted)" }} />
                  </button>
                </div>

                {ordered.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    {ordered.map((e, idx) => (
                      <div key={e.id} style={{ fontSize: "0.8rem", display: "flex", gap: "8px", alignItems: "center", color: "var(--text-secondary)" }}>
                        <span style={{ fontFamily: "var(--font-mono)", color: "var(--accent)", width: "20px" }}>{idx + 1}.</span>
                        <span style={{ color: "var(--text-main)", fontWeight: 500 }}>{e.title}</span>
                        <span className="badge badge-plan" style={{ fontSize: "0.66rem" }}>{e.relationType.replace(/_/g, " ")}</span>
                        {!e.isCanon && <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>non-canon</span>}
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <input
                    value={entryTitleByFranchise[f.id] ?? ""}
                    onChange={(e) => setEntryTitleByFranchise((prev) => ({ ...prev, [f.id]: e.target.value }))}
                    placeholder="Add entry title..."
                    className="input-control"
                    style={{ flex: "1 1 180px", padding: "5px 8px", fontSize: "0.8rem" }}
                  />
                  <select
                    value={entryRelationByFranchise[f.id] ?? "sequel"}
                    onChange={(e) => setEntryRelationByFranchise((prev) => ({ ...prev, [f.id]: e.target.value }))}
                    className="input-control"
                    style={{ width: "130px", padding: "5px 8px", fontSize: "0.8rem" }}
                  >
                    {RELATION_TYPES.map((rt) => (
                      <option key={rt} value={rt}>{rt.replace(/_/g, " ")}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={!(entryTitleByFranchise[f.id] ?? "").trim()}
                    onClick={() => void addEntry(f.id, f.entries.length + 1)}
                  >
                    <Plus size={13} /> Add
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
