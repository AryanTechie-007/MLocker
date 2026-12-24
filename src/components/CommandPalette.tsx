"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Compass, Sparkles, Clock, CalendarDays, Layers, ListChecks, BarChart3, Library, LayoutDashboard, FolderHeart } from "lucide-react";
import { fuzzyIncludes } from "@/lib/domain/smart-collections";
import { apiFetch } from "@/lib/api-client";

interface CommandMediaItem {
  id: string;
  title: string;
  mediaType: string;
  status: string;
  review?: string | null;
}

const QUICK_ROUTES = [
  { label: "Dashboard", href: "/", hint: "Home", icon: LayoutDashboard },
  { label: "My Library", href: "/library", hint: "Browse & filter", icon: Library },
  { label: "Search & Add", href: "/search", hint: "Catalogue search", icon: Search },
  { label: "Intelligent Discovery", href: "/discover", hint: "Modes & assistant", icon: Compass },
  { label: "MLocker Wrapped & Taste", href: "/wrapped", hint: "Recaps & DNA", icon: Sparkles },
  { label: "Backlog Intelligence", href: "/backlog", hint: "What next?", icon: ListChecks },
  { label: "Universal Timeline", href: "/timeline", hint: "Diary", icon: Clock },
  { label: "Franchises & Universes", href: "/franchises", hint: "Orders & canon", icon: Layers },
  { label: "Calendar & Releases", href: "/calendar", hint: "ICS export", icon: CalendarDays },
  { label: "Collections", href: "/collections", hint: "Lists & smart lists", icon: FolderHeart },
  { label: "Analytics & Stats", href: "/stats", hint: "Heatmap & charts", icon: BarChart3 },
];

export default function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<CommandMediaItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    if (items.length === 0) {
      apiFetch<{ items: CommandMediaItem[] }>("/api/media?limit=200")
        .then((data) => setItems(data.items ?? []))
        .catch(() => {});
    }
    return () => clearTimeout(t);
  }, [open, items.length]);

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_ROUTES;
    return QUICK_ROUTES.filter(
      (r) => r.label.toLowerCase().includes(q) || r.hint.toLowerCase().includes(q)
    );
  }, [query]);

  const filteredMedia = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 5);
    return items
      .filter((m) => {
        const hay = `${m.title} ${m.mediaType} ${m.review ?? ""}`.toLowerCase();
        return hay.includes(q) || fuzzyIncludes(m.title.toLowerCase(), q);
      })
      .slice(0, 8);
  }, [items, query]);

  if (!open) return null;

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={() => setOpen(false)}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(0,0,0,0.62)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "12vh 16px 16px",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="surface-card"
        style={{
          width: "100%",
          maxWidth: "560px",
          background: "var(--bg-elevated)",
          border: "1px solid var(--divider)",
          borderRadius: "10px",
          overflow: "hidden",
          boxShadow: "0 20px 60px rgba(0,0,0,0.45)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            padding: "12px 14px",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <Search size={16} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles, notes, pages or actions..."
            style={{
              flex: 1,
              background: "transparent",
              border: "none",
              outline: "none",
              color: "var(--text-main)",
              fontSize: "0.92rem",
            }}
          />
          <span
            style={{
              fontSize: "0.7rem",
              color: "var(--text-muted)",
              border: "1px solid var(--border-subtle)",
              borderRadius: "4px",
              padding: "2px 6px",
            }}
          >
            Esc
          </span>
        </div>

        <div style={{ maxHeight: "420px", overflowY: "auto", padding: "8px" }}>
          {filteredRoutes.length > 0 && (
            <div style={{ marginBottom: "8px" }}>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)", padding: "4px 8px" }}>
                Navigate
              </div>
              {filteredRoutes.map((route) => {
                const Icon = route.icon;
                return (
                  <button
                    key={route.href}
                    type="button"
                    onClick={() => go(route.href)}
                    className="btn-ghost"
                    style={{
                      width: "100%",
                      justifyContent: "space-between",
                      padding: "8px 10px",
                      fontSize: "0.85rem",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", color: "var(--text-main)" }}>
                      <Icon size={15} style={{ color: "var(--accent)" }} />
                      {route.label}
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{route.hint}</span>
                  </button>
                );
              })}
            </div>
          )}

          {filteredMedia.length > 0 && (
            <div>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)", padding: "4px 8px" }}>
                Library Titles
              </div>
              {filteredMedia.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => go(`/media/${m.id}`)}
                  className="btn-ghost"
                  style={{
                    width: "100%",
                    justifyContent: "space-between",
                    padding: "8px 10px",
                    fontSize: "0.85rem",
                  }}
                >
                  <span style={{ color: "var(--text-main)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {m.title}
                  </span>
                  <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "capitalize" }}>
                    {m.mediaType}
                  </span>
                </button>
              ))}
            </div>
          )}

          {filteredRoutes.length === 0 && filteredMedia.length === 0 && (
            <p style={{ padding: "18px", textAlign: "center", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              No matching pages or titles.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
