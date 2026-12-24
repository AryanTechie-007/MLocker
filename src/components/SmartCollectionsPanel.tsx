"use client";

import { useState } from "react";
import { Trash2, Plus } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";

interface SmartCollectionView {
  id: string;
  name: string;
  description: string | null;
  matchCount: number;
}

export default function SmartCollectionsPanel() {
  const { showToast } = useToast();
  const [name, setName] = useState("");
  const [mediaType, setMediaType] = useState("anime");
  const [minYear, setMinYear] = useState("2020");
  const [minRating, setMinRating] = useState("8");
  const [maxEpisodes, setMaxEpisodes] = useState("24");

  const { data, refetch } = useApi<{ collections: SmartCollectionView[] }>(
    (signal) => apiFetch("/api/smart-collections", { signal }),
    []
  );

  const createSmart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await apiFetch("/api/smart-collections", {
        method: "POST",
        body: {
          name: name.trim(),
          filters: {
            mediaTypes: mediaType ? [mediaType] : undefined,
            minYear: minYear ? Number(minYear) : null,
            minRating: minRating ? Number(minRating) : null,
            maxEpisodes: maxEpisodes ? Number(maxEpisodes) : null,
          },
        },
      });
      setName("");
      showToast("Smart collection saved", "success");
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Could not save smart collection"), "error");
    }
  };

  const remove = async (id: string) => {
    try {
      await apiFetch(`/api/smart-collections/${id}`, { method: "DELETE" });
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to delete smart collection"), "error");
    }
  };

  return (
    <div className="surface-card" style={{ padding: "18px", marginTop: "24px" }}>
      <h2 style={{ margin: "0 0 10px", fontSize: "1.05rem", color: "var(--text-main)" }}>Smart Collections (Auto-Updating Filters)</h2>
      <form onSubmit={createSmart} style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "14px" }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Modern High-Rated Anime" className="input-control" style={{ flex: "1 1 200px" }} />
        <select value={mediaType} onChange={(e) => setMediaType(e.target.value)} className="input-control" style={{ width: "110px" }}>
          <option value="">All types</option>
          {["movie", "tv", "anime", "manga", "game", "novel"].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <input type="number" value={minYear} onChange={(e) => setMinYear(e.target.value)} placeholder="Min year" className="input-control" style={{ width: "90px" }} />
        <input type="number" step="0.5" value={minRating} onChange={(e) => setMinRating(e.target.value)} placeholder="Min rating" className="input-control" style={{ width: "95px" }} />
        <input type="number" value={maxEpisodes} onChange={(e) => setMaxEpisodes(e.target.value)} placeholder="Max ep" className="input-control" style={{ width: "85px" }} />
        <button type="submit" disabled={!name.trim()} className="btn-primary btn-sm"><Plus size={14} /> Save</button>
      </form>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "10px" }}>
        {(data?.collections ?? []).map((sc) => (
          <div key={sc.id} style={{ padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "6px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: "0.86rem", color: "var(--text-main)" }}>{sc.name}</div>
              <div style={{ fontSize: "0.75rem", color: "var(--accent)", fontFamily: "var(--font-mono)" }}>{sc.matchCount} match(es)</div>
            </div>
            <button type="button" className="btn-ghost" onClick={() => remove(sc.id)} aria-label="Delete smart collection">
              <Trash2 size={14} style={{ color: "var(--text-muted)" }} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
