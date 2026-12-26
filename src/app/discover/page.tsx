"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Compass, Sparkles, Send, Film } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { usePosterFallback } from "@/lib/use-poster-fallback";
import { useToast } from "@/components/Toast";
import { getCategoryColor } from "@/lib/domain/themes";

interface DiscoveryModeMeta {
  id: string;
  label: string;
  description: string;
}

interface DiscoveryItemResult {
  id?: string;
  title: string;
  mediaType: string;
  posterUrl?: string | null;
  year?: number | null;
  rating?: number | null;
  estimatedHours: number;
  reason: string;
  inLibrary: boolean;
}

function DiscoverPoster({ item }: { item: DiscoveryItemResult }) {
  const poster = usePosterFallback(item.id ?? "none", item.posterUrl ?? null);
  return (
    <div
      style={{
        position: "relative",
        width: "68px",
        height: "102px",
        borderRadius: "6px",
        overflow: "hidden",
        flexShrink: 0,
        background: "var(--bg-elevated)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      {poster.src ? (
        <Image
          key={poster.src}
          src={poster.src}
          alt={item.title}
          fill
          sizes="68px"
          style={{ objectFit: "cover" }}
          onError={poster.onError}
        />
      ) : (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--text-muted)",
          }}
        >
          <Film size={20} />
        </div>
      )}
    </div>
  );
}

interface AssistantStatus {
  enabled: boolean;
  connected: boolean;
  url: string | null;
  model: string;
  availableModels: string[];
  reason?: "disabled" | "unreachable";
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

  const { data: assistantStatus } = useApi<AssistantStatus>(
    (signal) => apiFetch("/api/assistant", { signal }),
    []
  );
  const ollamaConnected = Boolean(assistantStatus?.connected);

  const askAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ollamaConnected || !assistantQ.trim()) return;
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
        subtitle="Cross-medium recommendations, mood & time filters, and the MLocker Assistant when local Ollama is connected."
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
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: "14px", marginBottom: "28px" }}>
          {data?.results.map((item, idx) => (
            <div
              key={`${item.id ?? item.title}-${idx}`}
              className="surface-card"
              style={{ padding: "12px", display: "flex", flexDirection: "row", gap: "12px", alignItems: "stretch" }}
            >
              <DiscoverPoster item={item} />
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "5px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "flex-start" }}>
                  <strong style={{ color: "var(--text-main)", fontSize: "0.94rem", lineHeight: 1.25 }}>{item.title}</strong>
                  <span style={{ fontSize: "0.7rem", color: getCategoryColor(item.mediaType), textTransform: "capitalize", flexShrink: 0, fontFamily: "var(--font-mono)" }}>
                    {item.mediaType}
                  </span>
                </div>
                <span style={{ fontSize: "0.79rem", color: "var(--text-secondary)", lineHeight: 1.35 }}>{item.reason}</span>
                <span style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
                  ~{item.estimatedHours}h {item.rating ? `· ${item.rating}/10` : ""} {item.inLibrary ? "· In library" : "· Cross-medium pick"}
                </span>
                <div style={{ marginTop: "auto", paddingTop: "4px" }}>
                  {item.id ? (
                    <Link href={`/media/${item.id}`} className="btn-secondary btn-sm" style={{ display: "inline-flex" }}>
                      Open Title
                    </Link>
                  ) : (
                    <Link href={`/search?q=${encodeURIComponent(item.title)}`} className="btn-secondary btn-sm" style={{ display: "inline-flex" }}>
                      Search &amp; Add
                    </Link>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Local MLocker Assistant (disabled unless Ollama is connected) */}
      <div
        className="surface-card"
        style={{
          padding: "18px",
          opacity: ollamaConnected ? 1 : 0.78,
        }}
        aria-disabled={!ollamaConnected}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Sparkles size={17} style={{ color: ollamaConnected ? "var(--accent)" : "var(--text-muted)" }} />
            <h2 style={{ fontSize: "1rem", fontWeight: 700, margin: 0, color: "var(--text-main)" }}>
              MLocker Assistant (Ollama)
            </h2>
          </div>
          <span
            className={ollamaConnected ? "badge badge-completed" : "badge badge-plan"}
            style={{ fontFamily: "var(--font-mono)", fontSize: "0.7rem" }}
          >
            {ollamaConnected
              ? `Connected · ${assistantStatus?.model || "Ollama"}`
              : assistantStatus?.reason === "unreachable"
                ? "Ollama Unreachable"
                : "Disabled"}
          </span>
        </div>
        <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: "12px" }}>
          {ollamaConnected ? (
            "Connected to your local Ollama server (127.0.0.1 loopback only). Zero data leaves your device."
          ) : assistantStatus?.reason === "unreachable" ? (
            <>
              MLocker Assistant is disabled because the configured local Ollama server could not be reached. Start Ollama or check your URL in{" "}
              <Link href="/settings" style={{ color: "var(--accent)", textDecoration: "underline" }}>
                Settings
              </Link>
              .
            </>
          ) : (
            <>
              MLocker Assistant is disabled until a local Ollama interface is connected. Enable and test it in{" "}
              <Link href="/settings" style={{ color: "var(--accent)", textDecoration: "underline" }}>
                Settings → Optional Ecosystem Features
              </Link>
              .
            </>
          )}
        </p>
        <form onSubmit={askAssistant} style={{ display: "flex", gap: "8px" }}>
          <input
            value={assistantQ}
            onChange={(e) => setAssistantQ(e.target.value)}
            disabled={!ollamaConnected || assistantBusy}
            placeholder={
              ollamaConnected
                ? 'Ask: "Which anime in my backlog are under 12 episodes?"'
                : "Connect local Ollama in Settings to enable..."
            }
            className="input-control"
            style={{ flex: 1 }}
          />
          <button type="submit" disabled={!ollamaConnected || assistantBusy || !assistantQ.trim()} className="btn-primary">
            <Send size={14} /> Ask
          </button>
        </form>
        {ollamaConnected && assistantAnswer && (
          <div style={{ marginTop: "14px", padding: "12px", borderRadius: "8px", background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: "0.7rem", color: "var(--accent)", textTransform: "uppercase", marginBottom: "4px" }}>
              Local Ollama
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
