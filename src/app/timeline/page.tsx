"use client";

import { useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import type { TimelineEvent } from "@/lib/domain/timeline";

export default function TimelinePage() {
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const { data, loading } = useApi<{ groups: { month: string; events: TimelineEvent[] }[] }>(
    (signal) => apiFetch("/api/timeline", { signal }),
    []
  );

  const toggleSpoiler = (id: string) => {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="Universal Media Timeline"
        subtitle="Chronological diary of starts, completions, rewatches, rating changes, journal notes and tracked sessions."
      />
      {loading && !data ? (
        <p style={{ color: "var(--text-muted)" }}>Loading timeline…</p>
      ) : (data?.groups.length ?? 0) === 0 ? (
        <div className="surface-card" style={{ padding: "28px", textAlign: "center", color: "var(--text-secondary)" }}>
          Your entertainment diary will appear here as you add, rate, journal, and track titles.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {data?.groups.map((group) => (
            <section key={group.month}>
              <h2 style={{ fontSize: "0.85rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--accent)", marginBottom: "10px" }}>
                {group.month}
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {group.events.map((ev) => (
                  <div key={ev.id} className="surface-card" style={{ padding: "12px 14px", display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "flex-start" }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--text-main)" }}>
                        {ev.mediaId ? (
                          <Link href={`/media/${ev.mediaId}`} style={{ color: "inherit", textDecoration: "none" }}>
                            {ev.headline}
                          </Link>
                        ) : ev.headline}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "2px", textTransform: "capitalize" }}>
                        {ev.kind} {ev.mediaType ? `· ${ev.mediaType}` : ""} {ev.rating ? `· ${ev.rating}/10` : ""} · {new Date(ev.at).toLocaleDateString()}
                      </div>
                      {ev.detail && (
                        ev.isSpoiler && !revealed.has(ev.id) ? (
                          <button type="button" onClick={() => toggleSpoiler(ev.id)} className="btn-secondary btn-sm" style={{ marginTop: "6px" }}>
                            Reveal spoiler note
                          </button>
                        ) : (
                          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", margin: "6px 0 0" }}>{ev.detail}</p>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
