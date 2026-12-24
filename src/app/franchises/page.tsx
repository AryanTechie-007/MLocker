"use client";

import { useState } from "react";
import Link from "next/link";
import { Trash2, Plus } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import { sortFranchiseEntries, type FranchiseEntryView, type FranchiseOrderMode } from "@/lib/domain/franchises";

interface FranchiseView {
  id: string;
  name: string;
  description: string | null;
  entries: FranchiseEntryView[];
  progress: { completed: number; total: number; percent: number };
  canonProgress: { completed: number; total: number; percent: number };
}

export default function FranchisesPage() {
  const { showToast } = useToast();
  const [orderMode, setOrderMode] = useState<FranchiseOrderMode>("recommended");
  const [canonOnly, setCanonOnly] = useState(false);
  const [newName, setNewName] = useState("");
  const { data, refetch } = useApi<{
    franchises: FranchiseView[];
    templates: { id: string; name: string; description: string; count: number }[];
  }>((signal) => apiFetch("/api/franchises", { signal }), []);

  const createFranchise = async (payload: { name?: string; templateId?: string }) => {
    try {
      await apiFetch("/api/franchises", { method: "POST", body: payload });
      setNewName("");
      showToast("Franchise added", "success");
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Could not create franchise"), "error");
    }
  };

  const deleteFranchise = async (id: string) => {
    try {
      await apiFetch(`/api/franchises/${id}`, { method: "DELETE" });
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Could not delete franchise"), "error");
    }
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="Franchises & Universes"
        subtitle="Map movies, shows, anime, manga, games, and books in chronological, release, or recommended order."
      />

      <div className="surface-card" style={{ padding: "16px", marginBottom: "20px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New universe name..." className="input-control" style={{ flex: "1 1 220px" }} />
          <button type="button" disabled={!newName.trim()} onClick={() => createFranchise({ name: newName.trim() })} className="btn-primary btn-sm">
            <Plus size={14} /> Create
          </button>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Starter templates:</span>
          {data?.templates.map((t) => (
            <button key={t.id} type="button" onClick={() => createFranchise({ templateId: t.id })} className="btn-secondary btn-sm">
              + {t.name} ({t.count})
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginBottom: "16px" }}>
        {(["recommended", "chronological", "release"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setOrderMode(m)} className={orderMode === m ? "btn-primary btn-sm" : "btn-secondary btn-sm"} style={{ textTransform: "capitalize" }}>
            {m} order
          </button>
        ))}
        <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", color: "var(--text-secondary)", marginLeft: "8px" }}>
          <input type="checkbox" checked={canonOnly} onChange={(e) => setCanonOnly(e.target.checked)} />
          Canon only
        </label>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {(data?.franchises ?? []).map((f) => {
          const prog = canonOnly ? f.canonProgress : f.progress;
          const entries = sortFranchiseEntries(f.entries, orderMode, canonOnly);
          return (
            <div key={f.id} className="surface-card" style={{ padding: "16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.1rem", color: "var(--text-main)" }}>{f.name}</h2>
                  <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                    {prog.completed} / {prog.total} completed ({prog.percent}%) {f.description ? `· ${f.description}` : ""}
                  </p>
                </div>
                <button type="button" className="btn-ghost" onClick={() => deleteFranchise(f.id)} aria-label="Delete franchise">
                  <Trash2 size={15} style={{ color: "var(--text-muted)" }} />
                </button>
              </div>
              <div style={{ height: "5px", background: "var(--border-subtle)", borderRadius: "4px", overflow: "hidden", marginBottom: "12px" }}>
                <div style={{ width: `${prog.percent}%`, height: "100%", background: "var(--accent)" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {entries.map((e, idx) => (
                  <div key={e.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "var(--bg-subtle)", borderRadius: "6px", fontSize: "0.84rem" }}>
                    <span>
                      <span style={{ color: "var(--accent)", fontFamily: "var(--font-mono)", marginRight: "8px" }}>{idx + 1}.</span>
                      {e.userMediaId ? (
                        <Link href={`/media/${e.userMediaId}`} style={{ color: "var(--text-main)", fontWeight: 600, textDecoration: "none" }}>{e.title}</Link>
                      ) : (
                        <strong style={{ color: "var(--text-main)" }}>{e.title}</strong>
                      )}
                      <span style={{ color: "var(--text-muted)", marginLeft: "8px", fontSize: "0.75rem", textTransform: "capitalize" }}>
                        {e.mediaType} · {e.relationType} {!e.isCanon ? "· Non-canon" : ""}
                      </span>
                    </span>
                    <span style={{ fontSize: "0.75rem", color: e.status === "completed" ? "var(--accent)" : "var(--text-muted)" }}>
                      {e.status ? e.status.replace(/_/g, " ") : "Not in library"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
