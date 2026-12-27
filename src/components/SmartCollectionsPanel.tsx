"use client";

import { useMemo, useState } from "react";
import { Trash2, Plus } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import { applySmartFilter, type FilterableMediaItem, type SmartFilter } from "@/lib/domain/smart-collections";
import type { UserMediaItem } from "@/lib/types";

interface SmartCollectionView {
  id: string;
  name: string;
  description: string | null;
  filters?: SmartFilter;
  matchCount: number;
}

function parseList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
}

export default function SmartCollectionsPanel() {
  const { showToast } = useToast();
  const [name, setName] = useState("");
  const [logicMode, setLogicMode] = useState<"all" | "any">("all");
  const [mediaType, setMediaType] = useState("anime");
  const [status, setStatus] = useState("");
  const [genre, setGenre] = useState("");
  const [minYear, setMinYear] = useState("2020");
  const [minRating, setMinRating] = useState("8");
  const [minRepeat, setMinRepeat] = useState("");
  const [favoriteOnly, setFavoriteOnly] = useState(false);

  const { data, refetch } = useApi<{ collections: SmartCollectionView[] }>(
    (signal) => apiFetch("/api/smart-collections", { signal }),
    []
  );

  const { data: mediaData } = useApi<{ items: UserMediaItem[] }>(
    (signal) => apiFetch("/api/media", { signal }),
    []
  );

  const draftFilter: SmartFilter = useMemo(() => ({
    logicMode,
    mediaTypes: mediaType ? [mediaType] : undefined,
    statuses: status ? [status] : undefined,
    genres: genre.trim() ? [genre.trim()] : undefined,
    minYear: minYear ? Number(minYear) : null,
    minRating: minRating ? Number(minRating) : null,
    minRepeatCount: minRepeat ? Number(minRepeat) : null,
    favoriteOnly: favoriteOnly || undefined,
  }), [logicMode, mediaType, status, genre, minYear, minRating, minRepeat, favoriteOnly]);

  const previewCount = useMemo(() => {
    const items = mediaData?.items ?? [];
    if (items.length === 0) return 0;
    const mapped: FilterableMediaItem[] = items.map((m) => ({
      id: m.id,
      mediaType: (m.mediaType as string) === "book" ? "novel" : m.mediaType,
      title: m.title,
      posterUrl: m.posterUrl ?? null,
      year: m.year ?? null,
      genres: parseList(m.genres),
      overview: m.overview ?? null,
      status: m.status,
      rating: m.rating ?? null,
      isFavorite: Boolean(m.isFavorite),
      totalEpisodes: m.totalEpisodes ?? null,
      watchedEpisodes: m.watchedEpisodes ?? 0,
      totalChapters: m.totalChapters ?? null,
      readChapters: m.readChapters ?? 0,
      hoursPlayed: m.hoursPlayed ?? 0,
      tags: parseList(m.tags),
      repeatCount: m.repeatCount ?? 0,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }));
    return applySmartFilter(mapped, draftFilter).length;
  }, [mediaData, draftFilter]);

  const createSmart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await apiFetch("/api/smart-collections", {
        method: "POST",
        body: { name: name.trim(), filters: draftFilter },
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
    <div className="surface-card" style={{ padding: "18px", marginTop: "24px", display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
        <h2 style={{ margin: 0, fontSize: "1.05rem", color: "var(--text-main)" }}>
          Smart Collections (AND / OR Rule Builder)
        </h2>
        <span className="badge badge-completed" style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem" }}>
          Live preview: {previewCount} match{previewCount === 1 ? "" : "es"}
        </span>
      </div>
      <form onSubmit={createSmart} style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rewatched Favorites" className="input-control" style={{ flex: "1 1 190px" }} />
        <select value={logicMode} onChange={(e) => setLogicMode(e.target.value === "any" ? "any" : "all")} className="input-control" style={{ width: "120px" }} aria-label="Rule logic mode">
          <option value="all">Match ALL (AND)</option>
          <option value="any">Match ANY (OR)</option>
        </select>
        <select value={mediaType} onChange={(e) => setMediaType(e.target.value)} className="input-control" style={{ width: "110px" }}>
          <option value="">All types</option>
          {["movie", "tv", "anime", "manga", "game", "novel"].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-control" style={{ width: "125px" }}>
          <option value="">Any status</option>
          <option value="completed">Completed</option>
          <option value="in_progress">In Progress</option>
          <option value="plan_to_consume">Planned</option>
          <option value="on_hold">On Hold</option>
          <option value="dropped">Dropped</option>
        </select>
        <input value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="Genre" className="input-control" style={{ width: "110px" }} />
        <input type="number" value={minYear} onChange={(e) => setMinYear(e.target.value)} placeholder="Min yr" className="input-control" style={{ width: "85px" }} />
        <input type="number" step="0.5" value={minRating} onChange={(e) => setMinRating(e.target.value)} placeholder="Min ★" className="input-control" style={{ width: "85px" }} />
        <input type="number" min="0" value={minRepeat} onChange={(e) => setMinRepeat(e.target.value)} placeholder="Min ↺" className="input-control" style={{ width: "80px" }} />
        <label style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "0.78rem", color: "var(--text-secondary)", cursor: "pointer" }}>
          <input type="checkbox" checked={favoriteOnly} onChange={(e) => setFavoriteOnly(e.target.checked)} />
          Favs
        </label>
        <button type="submit" disabled={!name.trim()} className="btn-primary btn-sm"><Plus size={14} /> Save</button>
      </form>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "10px" }}>
        {(data?.collections ?? []).map((sc) => (
          <div key={sc.id} style={{ padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "6px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: "0.86rem", color: "var(--text-main)" }}>{sc.name}</div>
              <div style={{ fontSize: "0.75rem", color: "var(--accent)", fontFamily: "var(--font-mono)" }}>
                {sc.filters?.logicMode === "any" ? "OR" : "AND"} · {sc.matchCount} match(es)
              </div>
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
