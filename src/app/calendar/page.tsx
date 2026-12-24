"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Trash2, Plus } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import type { CalendarEvent } from "@/lib/domain/calendar";

export default function CalendarPage() {
  const { showToast } = useToast();
  const [title, setTitle] = useState("");
  const [mediaType, setMediaType] = useState("anime");
  const [kind, setKind] = useState<"session" | "release">("session");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [label, setLabel] = useState("");

  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
  const { data, refetch } = useApi<{ events: CalendarEvent[]; byDay: Record<string, CalendarEvent[]> }>(
    (signal) => apiFetch(`/api/calendar?tz=${encodeURIComponent(tz)}`, { signal }),
    [tz]
  );

  const addEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date) return;
    try {
      await apiFetch("/api/calendar", {
        method: "POST",
        body: {
          title: title.trim(),
          mediaType,
          kind,
          scheduledAt: new Date(`${date}T18:00:00Z`).toISOString(),
          label: label.trim() || null,
        },
      });
      setTitle("");
      setLabel("");
      showToast("Added to calendar", "success");
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Could not add entry"), "error");
    }
  };

  const removeEntry = async (id: string) => {
    try {
      await apiFetch(`/api/calendar?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Could not remove entry"), "error");
    }
  };

  const dayKeys = Object.keys(data?.byDay ?? {}).sort();

  return (
    <div className="page-shell">
      <PageHeader
        title="Calendar & Releases"
        subtitle="Unified schedule of upcoming releases, planned sessions, and completions with .ics export."
        actions={
          <a href={`/api/calendar?format=ics&tz=${encodeURIComponent(tz)}`} className="btn-primary btn-sm" style={{ textDecoration: "none" }}>
            <Download size={14} /> Export .ics
          </a>
        }
      />

      <form onSubmit={addEntry} className="surface-card" style={{ padding: "16px", marginBottom: "20px", display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (e.g. Frieren S2 Ep 1)" className="input-control" style={{ flex: "1 1 200px" }} />
        <select value={mediaType} onChange={(e) => setMediaType(e.target.value)} className="input-control" style={{ width: "110px" }}>
          {["movie", "tv", "anime", "manga", "game", "novel"].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value as "session" | "release")} className="input-control" style={{ width: "120px" }}>
          <option value="session">Planned</option>
          <option value="release">Release</option>
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-control" style={{ width: "145px" }} />
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (opt.)" className="input-control" style={{ width: "140px" }} />
        <button type="submit" disabled={!title.trim()} className="btn-primary btn-sm"><Plus size={14} /> Add</button>
      </form>

      {dayKeys.length === 0 ? (
        <div className="surface-card" style={{ padding: "28px", textAlign: "center", color: "var(--text-secondary)" }}>
          No scheduled entries yet. Add upcoming releases or planned sessions above.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {dayKeys.map((day) => (
            <div key={day} className="surface-card" style={{ padding: "14px" }}>
              <div style={{ fontSize: "0.78rem", color: "var(--accent)", fontFamily: "var(--font-mono)", fontWeight: 700, marginBottom: "8px" }}>
                {day}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {data?.byDay[day].map((ev) => (
                  <div key={ev.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 8px", background: "var(--bg-subtle)", borderRadius: "6px" }}>
                    <div>
                      {ev.userMediaId ? (
                        <Link href={`/media/${ev.userMediaId}`} style={{ color: "var(--text-main)", fontWeight: 600, fontSize: "0.86rem", textDecoration: "none" }}>{ev.title}</Link>
                      ) : (
                        <strong style={{ color: "var(--text-main)", fontSize: "0.86rem" }}>{ev.title}</strong>
                      )}
                      <span style={{ color: "var(--text-muted)", fontSize: "0.78rem", marginLeft: "8px" }}>
                        {ev.label} · {ev.mediaType}
                      </span>
                    </div>
                    {!ev.id.startsWith("comp-") && (
                      <button type="button" className="btn-ghost" onClick={() => removeEntry(ev.id)} aria-label="Remove entry">
                        <Trash2 size={14} style={{ color: "var(--text-muted)" }} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
