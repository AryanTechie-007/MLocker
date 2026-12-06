"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { Plus, X, Sparkles } from "lucide-react";
import AddMediaModal from "@/components/AddMediaModal";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { apiFetch } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { getMediaTypeLabel } from "@/lib/media-display";
import type { Recommendation, RecommendableType } from "@/lib/domain/recommendations";
import type { ExternalSource, MediaSearchResult, MediaType } from "@/lib/api/types";

interface RecommendationsResponse {
  types: RecommendableType[];
  mediaType: RecommendableType | null;
  because: string[];
  items: Recommendation[];
}

const HIDDEN_KEY = "mlocker.recs.hidden";
const HIDDEN_EVENT = "mlocker:recs-hidden";
const MAX_HIDDEN = 500;
const SHOWN = 8;

const recKey = (r: Pick<Recommendation, "mediaType" | "externalSource" | "externalId">) =>
  `${r.mediaType}:${r.externalSource}:${r.externalId}`;

function readHidden(): string {
  try {
    return window.localStorage.getItem(HIDDEN_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function hide(key: string) {
  try {
    const list: string[] = JSON.parse(readHidden());
    const next = [key, ...list.filter((k) => k !== key)].slice(0, MAX_HIDDEN);
    window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
  } catch {
    window.localStorage.setItem(HIDDEN_KEY, JSON.stringify([key]));
  }
  window.dispatchEvent(new Event(HIDDEN_EVENT));
}

function subscribe(callback: () => void) {
  window.addEventListener(HIDDEN_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(HIDDEN_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function useHidden(): Set<string> {
  const raw = useSyncExternalStore(subscribe, readHidden, () => "[]");
  try {
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function toSearchResult(rec: Recommendation): MediaSearchResult {
  const { because: _because, popularity: _popularity, ...rest } = rec;
  void _because;
  void _popularity;
  return { ...rest, mediaType: rec.mediaType as MediaType, externalSource: rec.externalSource as ExternalSource };
}

function RecCard({ rec, onAdd, onHide }: { rec: Recommendation; onAdd: () => void; onHide: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="media-card" style={{ position: "relative" }}>
      <button
        type="button"
        onClick={onAdd}
        aria-label={`Add ${rec.title} to your library`}
        style={{
          position: "relative",
          aspectRatio: "2 / 3",
          width: "100%",
          borderRadius: "var(--radius-card)",
          overflow: "hidden",
          background: "var(--bg-subtle)",
          border: "1px solid var(--border-subtle)",
          padding: 0,
          cursor: "pointer",
        }}
      >
        {rec.posterUrl && !failed ? (
          <Image
            src={rec.posterUrl}
            alt=""
            fill
            sizes="(max-width: 640px) 45vw, 180px"
            style={{ objectFit: "cover" }}
            onError={() => setFailed(true)}
          />
        ) : (
          <span style={{ display: "grid", placeItems: "center", height: "100%", color: "var(--text-muted)", fontSize: "0.8rem", padding: 8 }}>
            {rec.title}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={onHide}
        aria-label={`Not interested in ${rec.title}`}
        title="Not interested"
        className="btn-icon"
        style={{
          position: "absolute",
          top: 6,
          right: 6,
          width: 26,
          height: 26,
          borderRadius: 999,
          display: "grid",
          placeItems: "center",
          background: "rgba(0,0,0,0.6)",
          color: "#fff",
          border: "none",
          cursor: "pointer",
        }}
      >
        <X size={14} />
      </button>
      <div style={{ padding: "8px 2px 0", minWidth: 0 }}>
        <div className="text-truncate" style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }} title={rec.title}>
          {rec.title}
        </div>
        <div className="text-truncate" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
          {[rec.year, rec.because.join(", ")].filter(Boolean).join(" · ")}
        </div>
        <button type="button" onClick={onAdd} className="btn-secondary btn-sm" style={{ marginTop: 6, width: "100%" }}>
          <Plus size={13} /> Add
        </button>
      </div>
    </div>
  );
}

/** "Recommended for you" shelf for the dashboard. */
export default function RecommendationsSection({ onAdded }: { onAdded?: () => void }) {
  const [type, setType] = useState<RecommendableType | null>(null);
  const [adding, setAdding] = useState<Recommendation | null>(null);
  const hidden = useHidden();

  const { data, loading, refetch } = useApi<RecommendationsResponse>(
    (signal) =>
      apiFetch<RecommendationsResponse>(`/api/recommendations${type ? `?type=${type}` : ""}`, { signal }),
    [type]
  );

  const onHide = useCallback((rec: Recommendation) => hide(recKey(rec)), []);

  // No signal yet (empty library or nothing rated): stay out of the way.
  if (!data || data.types.length === 0) return null;

  const active = data.mediaType;
  const visible = data.items.filter((r) => !hidden.has(recKey(r))).slice(0, SHOWN);

  return (
    <section style={{ marginBottom: "40px" }} aria-labelledby="recs-heading">
      <SectionHeader
        title="Recommended for you"
        subtitle={
          data.because.length > 0
            ? `Popular picks in genres you rate highly: ${data.because.join(", ")}`
            : "Based on what you rate and favourite"
        }
      />
      {data.types.length > 1 && (
        <div role="tablist" aria-label="Recommendation type" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
          {data.types.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === active}
              onClick={() => setType(t)}
              className={t === active ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
            >
              {getMediaTypeLabel(t)}
            </button>
          ))}
        </div>
      )}
      {loading && !visible.length ? (
        <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>Finding titles…</div>
      ) : visible.length === 0 ? (
        <div className="surface-card" style={{ padding: 16, fontSize: "0.85rem", color: "var(--text-secondary)", display: "flex", gap: 8, alignItems: "center" }}>
          <Sparkles size={15} /> Nothing new to suggest here right now. Rate a few more titles to widen the net.
        </div>
      ) : (
        <div className="media-shelf" style={{ opacity: loading ? 0.6 : 1 }}>
          {visible.map((rec) => (
            <RecCard key={recKey(rec)} rec={rec} onAdd={() => setAdding(rec)} onHide={() => onHide(rec)} />
          ))}
        </div>
      )}

      <AddMediaModal
        key={adding ? `rec-${recKey(adding)}` : "rec-closed"}
        isOpen={Boolean(adding)}
        mediaItem={adding ? toSearchResult(adding) : undefined}
        onClose={() => setAdding(null)}
        onSuccess={() => {
          refetch();
          onAdded?.();
        }}
      />
    </section>
  );
}
