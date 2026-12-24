"use client";

import { useState } from "react";
import Link from "next/link";
import { Compass, Sparkles, Send } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";

interface DiscoveryModeMeta {
  id: string;
  label: string;
  description: string;
}

interface DiscoveryItemResult {
  id?: string;
  title: string;
  mediaType: string;
  year?: number | null;
  rating?: number | null;
  estimatedHours: number;
  reason: string;
  inLibrary: boolean;
}

interface AssistantAnswer {
  mode: "local_rules" | "local_ollama";
  reply: string;
  matches: { id: string; title: string; mediaType: string; reason: string }[];
}

export default function DiscoverPage() {
  const { showToast } = useToast();
  const [mode, setMode] = useState("similar_to_favourites");
  const [query, setQuery] = useState("");
  const [maxHours, setMaxHours] = useState("");
  const [seed, setSeed] = useState(1);

  const [assistantQ, setAssistantQ] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantAnswer, setAssistantAnswer] = useState<AssistantAnswer | null>(null);

  const params = new URLSearchParams({ mode, seed: String(seed) });
  if (query.trim()) params.set("q", query.trim());
  if (maxHours && Number(maxHours) > 0) params.set("maxMinutes", String(Math.round(Number(maxHours) * 60)));

  const { data, loading } = useApi<{ modes: DiscoveryModeMeta[]; results: DiscoveryItemResult[] }>(
    (signal) => apiFetch(`/api/discover?${params.toString()}`, { signal }),
    [mode, query, maxHours, seed]
  );

  const askAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assistantQ.trim()) return;
    setAssistantBusy(true);
    try {
      const res = await apiFetch<{ answer: AssistantAnswer }>("/api/assistant", {
        method: "POST",
        body: { query: assistantQ.trim() },
      });
      setAssistantAnswer(res.answer);
    } catch (err) {
      showToast(getErrorMessage(err, "Assistant query failed"), "error");
    } finally {
      setAssistantBusy(false);
    }
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="Intelligent Discovery"
        subtitle="Cross-medium recommendations, mood & time filters, and your optional local-only library assistant."
      />

      <div className="surface-card" style={{ padding: "18px", marginBottom: "20px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Try: "atmospheric, psychological and futuristic"'
            className="input-control"
            style={{ flex: "1 1 260px" }}
          />
          <input
            type="number"
            min="0.5"
            step="0.5"
            value={maxHours}
            onChange={(e) => setMaxHours(e.target.value)}
            placeholder="Max hours"
            className="input-control"
            style={{ width: "130px" }}
          />
          {mode === "random_pick" && (
            <button type="button" className="btn-secondary" onClick={() => setSeed((s) => s + 1)}>
              Roll Again
            </button>
          )}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {(data?.modes ?? []).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              title={m.description}
              className={mode === m.id ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <p style={{ color: "var(--text-muted)" }}>Finding matches…</p>
      ) : (data?.results.length ?? 0) === 0 ? (
        <div className="surface-card" style={{ padding: "28px", textAlign: "center", color: "var(--text-secondary)" }}>
          <Compass size={26} style={{ margin: "0 auto 8px", color: "var(--accent)" }} />
          No matches for this mode and filter yet. Add or rate a few titles to unlock stronger picks.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "14px", marginBottom: "28px" }}>
          {data?.results.map((item, idx) => (
            <div key={`${item.id ?? item.title}-${idx}`} className="surface-card" style={{ padding: "14px", display: "flex", flexDirection: "column", gap: "6px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                <strong style={{ color: "var(--text-main)", fontSize: "0.95rem" }}>{item.title}</strong>
                <span style={{ fontSize: "0.72rem", color: "var(--accent)", textTransform: "capitalize" }}>{item.mediaType}</span>
              </div>
              <span style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>{item.reason}</span>
              <span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                ~{item.estimatedHours}h {item.rating ? `· ${item.rating}/10` : ""} {item.inLibrary ? "· In library" : "· Cross-medium pick"}
              </span>
              {item.id ? (
                <Link href={`/media/${item.id}`} className="btn-secondary btn-sm" style={{ alignSelf: "flex-start", marginTop: "4px" }}>
                  Open Title
                </Link>
              ) : (
                <Link href={`/search?q=${encodeURIComponent(item.title)}`} className="btn-secondary btn-sm" style={{ alignSelf: "flex-start", marginTop: "4px" }}>
                  Search & Add
                </Link>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Optional Local MLocker Assistant */}
      <div className="surface-card" style={{ padding: "18px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
          <Sparkles size={17} style={{ color: "var(--accent)" }} />
          <h2 style={{ fontSize: "1rem", fontWeight: 700, margin: 0, color: "var(--text-main)" }}>
            MLocker Assistant (100% Local)
          </h2>
        </div>
        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "12px" }}>
          Uses built-in offline library queries by default. Zero data leaves your device (you can optionally connect local Ollama in Settings).
        </p>
        <form onSubmit={askAssistant} style={{ display: "flex", gap: "8px" }}>
          <input
            value={assistantQ}
            onChange={(e) => setAssistantQ(e.target.value)}
            placeholder='Ask: "Which anime in my backlog are under 12 episodes?"'
            className="input-control"
            style={{ flex: 1 }}
          />
          <button type="submit" disabled={assistantBusy} className="btn-primary">
            <Send size={14} /> Ask
          </button>
        </form>
        {assistantAnswer && (
          <div style={{ marginTop: "14px", padding: "12px", borderRadius: "8px", background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: "0.7rem", color: "var(--accent)", textTransform: "uppercase", marginBottom: "4px" }}>
              {assistantAnswer.mode === "local_ollama" ? "Local Ollama" : "Offline Rules Engine"}
            </div>
            <p style={{ fontSize: "0.88rem", color: "var(--text-main)", margin: 0 }}>{assistantAnswer.reply}</p>
            {assistantAnswer.matches.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "10px" }}>
                {assistantAnswer.matches.map((m) => (
                  <Link key={m.id} href={`/media/${m.id}`} style={{ fontSize: "0.82rem", color: "var(--accent)", textDecoration: "none" }}>
                    {m.title} <span style={{ color: "var(--text-muted)" }}>({m.mediaType} · {m.reason})</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
