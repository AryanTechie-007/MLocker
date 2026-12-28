"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  BellOff,
  Calendar,
  Clock,
  Compass,
  EyeOff,
  Film,
  Moon,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  ThumbsUp,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { findDueReleases, urgencyLabel, type SnoozePreset } from "@/lib/domain/release-alerts";
import {
  clearAlertFilters,
  dismissAlert,
  readDismissedRaw,
  readQuietHours,
  readQuietHoursRaw,
  readSnoozes,
  readSnoozesRaw,
  REMINDERS_EVENT,
  snoozeAlert,
} from "@/lib/release-reminders";

function subscribeAlerts(onChange: () => void) {
  window.addEventListener(REMINDERS_EVENT, onChange);
  return () => window.removeEventListener(REMINDERS_EVENT, onChange);
}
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

interface MoodMeta {
  id: string;
  label: string;
}

interface TimeBudgetMeta {
  id: string;
  label: string;
  maxMinutes: number | null;
}

interface FeedbackSummary {
  hiddenCount: number;
  snoozedCount: number;
  likedCount: number;
  preferShorter: boolean;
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
  reasons?: string[];
  genres?: string[];
  liked?: boolean;
  feedbackKey?: string;
  inLibrary: boolean;
}

interface ReleaseReminder {
  id: string;
  title: string;
  scheduledAt: string;
  notes: string | null;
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
  graphMeta?: {
    nodesConsulted: number;
    edgesTraversed: number;
    sourcesUsed: string[];
    totalNodes: number;
    totalEdges: number;
  };
}

export default function DiscoverPage() {
  const { showToast } = useToast();
  const [mode, setMode] = useState("similar_to_favourites");
  const [mood, setMood] = useState<string>("");
  const [maxMinutes, setMaxMinutes] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [seed, setSeed] = useState(1);

  const [releaseTitle, setReleaseTitle] = useState("");
  const [releaseDate, setReleaseDate] = useState("");
  const [releaseBusy, setReleaseBusy] = useState(false);

  const [assistantQ, setAssistantQ] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantAnswer, setAssistantAnswer] = useState<AssistantAnswer | null>(null);
  const [assistantThread, setAssistantThread] = useState<{ role: "user" | "assistant"; content: string }[]>([]);

  const params = new URLSearchParams({ mode, seed: String(seed) });
  if (mood) params.set("mood", mood);
  if (query.trim()) params.set("q", query.trim());
  if (maxMinutes && maxMinutes > 0) params.set("maxMinutes", String(maxMinutes));

  const { data, loading, refetch } = useApi<{
    modes: DiscoveryModeMeta[];
    moods: MoodMeta[];
    timeBudgets: TimeBudgetMeta[];
    feedbackSummary: FeedbackSummary;
    results: DiscoveryItemResult[];
  }>(
    (signal) => apiFetch(`/api/discover?${params.toString()}`, { signal }),
    [mode, mood, query, maxMinutes, seed]
  );

  const { data: releasesData, refetch: refetchReleases } = useApi<{ releases: ReleaseReminder[] }>(
    (signal) => apiFetch("/api/releases", { signal }),
    []
  );

  const quietRaw = useSyncExternalStore(subscribeAlerts, readQuietHoursRaw, () => "");
  const snoozesRaw = useSyncExternalStore(subscribeAlerts, readSnoozesRaw, () => "{}");
  const dismissedRaw = useSyncExternalStore(subscribeAlerts, readDismissedRaw, () => "[]");

  const evaluatedReleases = useMemo(() => {
    const rawItems = (releasesData?.releases ?? []).map((r) => ({
      id: r.id,
      title: r.title,
      scheduledAtMs: new Date(r.scheduledAt).getTime(),
      notes: r.notes,
    }));
    const nowMs = Date.now();
    const quiet = quietRaw ? readQuietHours() : { enabled: false, startHour: 22, endHour: 7 };
    const snoozes = snoozesRaw ? readSnoozes(nowMs) : {};
    let dismissed: string[] = [];
    try {
      const parsed = JSON.parse(dismissedRaw || "[]");
      dismissed = Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [];
    } catch {
      dismissed = [];
    }
    return {
      quiet,
      result: findDueReleases(rawItems, nowMs, dismissed, snoozes, quiet, new Date(nowMs).getHours()),
      hiddenCount: Math.max(0, rawItems.length - rawItems.filter((i) => !dismissed.includes(i.id) && !(snoozes[i.id] > nowMs)).length),
    };
  }, [releasesData, quietRaw, snoozesRaw, dismissedRaw]);

  const handleSnooze = (id: string, preset: SnoozePreset) => {
    snoozeAlert(id, preset);
    showToast(`Snoozed alert for ${preset}`, "info");
  };

  const handleDismiss = (id: string) => {
    dismissAlert(id);
    showToast("Alert dismissed on this device", "info");
  };

  const { data: assistantStatus } = useApi<AssistantStatus>(
    (signal) => apiFetch("/api/assistant", { signal }),
    []
  );
  const ollamaConnected = Boolean(assistantStatus?.connected);

  const sendFeedback = async (
    item: DiscoveryItemResult | null,
    kind: "not_interested" | "watched_elsewhere" | "want_shorter" | "not_in_mood" | "more_like_this",
    toastMsg: string
  ) => {
    try {
      await apiFetch("/api/recommendations/feedback", {
        method: "POST",
        body: {
          id: item?.id ?? null,
          title: item?.title ?? "",
          mediaType: item?.mediaType ?? "",
          genres: item?.genres ?? [],
          kind,
        },
      });
      showToast(toastMsg, "success");
      void refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to save feedback"), "error");
    }
  };

  const resetFeedback = async () => {
    try {
      await apiFetch("/api/recommendations/feedback?all=1", { method: "DELETE" });
      showToast("Decision feedback reset", "info");
      void refetch();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to reset feedback"), "error");
    }
  };

  const addReleaseReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!releaseTitle.trim() || !releaseDate) return;
    setReleaseBusy(true);
    try {
      const iso = new Date(`${releaseDate}T12:00:00Z`).toISOString();
      await apiFetch("/api/releases", {
        method: "POST",
        body: { title: releaseTitle.trim(), scheduledAt: iso },
      });
      setReleaseTitle("");
      setReleaseDate("");
      showToast("Release reminder added", "success");
      void refetchReleases();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to add release reminder"), "error");
    } finally {
      setReleaseBusy(false);
    }
  };

  const deleteRelease = async (id: string) => {
    try {
      await apiFetch(`/api/releases?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      void refetchReleases();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to remove reminder"), "error");
    }
  };

  const askAssistant = async (e?: React.FormEvent, presetQuery?: string) => {
    if (e) e.preventDefault();
    const q = (presetQuery ?? assistantQ).trim();
    if (!ollamaConnected || !q) return;
    setAssistantBusy(true);
    try {
      const res = await apiFetch<{ answer: AssistantAnswer }>("/api/assistant", {
        method: "POST",
        body: { query: q, history: assistantThread.slice(-6) },
      });
      setAssistantAnswer(res.answer);
      setAssistantThread((prev) => [
        ...prev.slice(-10),
        { role: "user", content: q },
        { role: "assistant", content: res.answer.reply },
      ]);
      setAssistantQ("");
    } catch (err) {
      showToast(getErrorMessage(err, "Assistant query failed"), "error");
    } finally {
      setAssistantBusy(false);
    }
  };

  const fbSummary = data?.feedbackSummary;
  const hasFeedback = Boolean(
    fbSummary && (fbSummary.hiddenCount > 0 || fbSummary.snoozedCount > 0 || fbSummary.likedCount > 0 || fbSummary.preferShorter)
  );

  return (
    <div className="page-shell">
      <PageHeader
        title="What Next?"
        subtitle="Decision Engine — mood presets, available-time filters, transparent explanations, feedback learning, and release alerts."
        actions={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Link href="/backlog" className="btn-secondary btn-sm">
              Backlog Priority
            </Link>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => void sendFeedback(null, "want_shorter", "Prioritizing shorter picks")}
            >
              <Timer size={13} /> Prefer Shorter
            </button>
          </div>
        }
      />

      {/* Decision Filters: Search + Mood + Time Budget + Modes */}
      <div className="surface-card" style={{ padding: "18px", marginBottom: "20px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Try: "atmospheric, psychological and futuristic"'
            className="input-control"
            style={{ flex: "1 1 260px" }}
          />
          {mode === "random_pick" && (
            <button type="button" className="btn-secondary" onClick={() => setSeed((s) => s + 1)}>
              Roll Again
            </button>
          )}
        </div>

        {/* Mood chips */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
          <span style={{ fontSize: "0.72rem", fontFamily: "var(--font-mono)", color: "var(--text-muted)", marginRight: "4px" }}>
            MOOD
          </span>
          {(data?.moods ?? []).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMood((cur) => (cur === m.id ? "" : m.id))}
              className={mood === m.id ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Available-time budget chips */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
          <span style={{ fontSize: "0.72rem", fontFamily: "var(--font-mono)", color: "var(--text-muted)", marginRight: "4px" }}>
            TIME
          </span>
          {(data?.timeBudgets ?? []).map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setMaxMinutes(tb.maxMinutes)}
              className={maxMinutes === tb.maxMinutes ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
            >
              {tb.label}
            </button>
          ))}
        </div>

        {/* Mode tabs */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", borderTop: "1px solid var(--border-subtle)", paddingTop: "10px" }}>
          {(data?.modes ?? []).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              title={m.description}
              className={mode === m.id ? "btn-primary btn-sm" : "btn-ghost btn-sm"}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Active Feedback Summary */}
        {hasFeedback && fbSummary && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", borderTop: "1px solid var(--border-subtle)", paddingTop: "10px", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
            <span>
              Learning active: {fbSummary.likedCount} liked · {fbSummary.snoozedCount} snoozed (7d) · {fbSummary.hiddenCount} hidden
              {fbSummary.preferShorter ? " · shorter picks boosted" : ""}
            </span>
            <button type="button" className="btn-ghost btn-sm" onClick={() => void resetFeedback()}>
              <RotateCcw size={12} /> Reset feedback
            </button>
          </div>
        )}
      </div>

      {/* Recommendations Grid */}
      {loading && !data ? (
        <p style={{ color: "var(--text-muted)" }}>Finding your best next pick…</p>
      ) : (data?.results.length ?? 0) === 0 ? (
        <div className="surface-card" style={{ padding: "28px", textAlign: "center", color: "var(--text-secondary)", marginBottom: "24px" }}>
          <Compass size={26} style={{ margin: "0 auto 8px", color: "var(--accent)" }} />
          No matches for this mood, time budget, and feedback filter yet. Try clearing a filter or resetting feedback.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "14px", marginBottom: "28px" }}>
          {data?.results.map((item, idx) => (
            <div
              key={`${item.id ?? item.title}-${idx}`}
              className="surface-card"
              style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "10px" }}
            >
              <div style={{ display: "flex", flexDirection: "row", gap: "12px", alignItems: "stretch" }}>
                <DiscoverPoster item={item} />
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "flex-start" }}>
                    <strong style={{ color: "var(--text-main)", fontSize: "0.94rem", lineHeight: 1.25 }}>{item.title}</strong>
                    <span style={{ fontSize: "0.7rem", color: getCategoryColor(item.mediaType), textTransform: "capitalize", flexShrink: 0, fontFamily: "var(--font-mono)" }}>
                      {item.mediaType}
                    </span>
                  </div>
                  <span style={{ fontSize: "0.79rem", color: "var(--text-secondary)", lineHeight: 1.35 }}>{item.reason}</span>
                  {(item.reasons?.length ?? 0) > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                      {item.reasons?.map((rs) => (
                        <span
                          key={rs}
                          style={{
                            fontSize: "0.66rem",
                            fontFamily: "var(--font-mono)",
                            padding: "1px 6px",
                            borderRadius: "999px",
                            background: "var(--accent-soft)",
                            color: "var(--accent)",
                            border: "1px solid var(--accent-border)",
                          }}
                        >
                          {rs}
                        </span>
                      ))}
                    </div>
                  )}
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

              {/* Decision Feedback Actions */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", borderTop: "1px solid var(--border-subtle)", paddingTop: "8px" }}>
                <button
                  type="button"
                  className={item.liked ? "btn-primary btn-sm" : "btn-ghost btn-sm"}
                  style={{ fontSize: "0.7rem", padding: "3px 7px" }}
                  onClick={() => void sendFeedback(item, "more_like_this", `Boosting picks like "${item.title}"`)}
                >
                  <ThumbsUp size={11} /> More like this
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  style={{ fontSize: "0.7rem", padding: "3px 7px" }}
                  onClick={() => void sendFeedback(item, "not_in_mood", `Snoozed "${item.title}" for 7 days`)}
                >
                  <Clock size={11} /> Not in mood
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  style={{ fontSize: "0.7rem", padding: "3px 7px" }}
                  onClick={() => void sendFeedback(item, "watched_elsewhere", `Marked "${item.title}" watched elsewhere`)}
                >
                  <EyeOff size={11} /> Seen
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  style={{ fontSize: "0.7rem", padding: "3px 7px", color: "var(--text-muted)" }}
                  onClick={() => void sendFeedback(item, "not_interested", `Hidden "${item.title}" from picks`)}
                >
                  <X size={11} /> Skip
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Release Calendar & Reminders */}
      <div className="surface-card" style={{ padding: "18px", marginBottom: "24px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Calendar size={17} style={{ color: "var(--accent)" }} />
          <h2 style={{ fontSize: "1rem", fontWeight: 700, margin: 0, color: "var(--text-main)" }}>
            Release Calendar &amp; Reminders
          </h2>
          {evaluatedReleases.quiet.enabled && (
            <span
              className="badge badge-plan"
              style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "0.7rem" }}
            >
              <Moon size={11} /> Quiet {String(evaluatedReleases.quiet.startHour).padStart(2, "0")}:00–{String(evaluatedReleases.quiet.endHour).padStart(2, "0")}:00
            </span>
          )}
        </div>
        <form onSubmit={addReleaseReminder} style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <input
            value={releaseTitle}
            onChange={(e) => setReleaseTitle(e.target.value)}
            placeholder="Upcoming release (e.g. Dune: Part Three)"
            className="input-control"
            style={{ flex: "1 1 220px" }}
          />
          <input
            type="date"
            value={releaseDate}
            onChange={(e) => setReleaseDate(e.target.value)}
            className="input-control"
            style={{ width: "160px" }}
          />
          <button type="submit" className="btn-secondary" disabled={releaseBusy || !releaseTitle.trim() || !releaseDate}>
            <Plus size={14} /> Remind Me
          </button>
        </form>
        {evaluatedReleases.hiddenCount > 0 && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.75rem", color: "var(--text-muted)" }}>
            <span>{evaluatedReleases.hiddenCount} snoozed or dismissed on this device</span>
            <button type="button" className="btn-secondary btn-sm" onClick={() => clearAlertFilters()}>
              Show All
            </button>
          </div>
        )}
        {evaluatedReleases.result.upcomingSorted.length === 0 ? (
          <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-muted)" }}>
            No upcoming release alerts scheduled yet.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {evaluatedReleases.result.upcomingSorted.map((r) => {
              const badgeCls =
                r.urgency === "overdue"
                  ? "badge badge-dropped"
                  : r.urgency === "today"
                    ? "badge badge-completed"
                    : r.urgency === "soon"
                      ? "badge badge-watching"
                      : "badge badge-plan";
              return (
                <div
                  key={r.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "10px",
                    padding: "8px 10px",
                    borderRadius: "6px",
                    background: "var(--bg-subtle)",
                    fontSize: "0.82rem",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                    <span className={badgeCls} style={{ fontSize: "0.68rem", fontFamily: "var(--font-mono)" }}>
                      {urgencyLabel(r.urgency, r.daysAway)}
                    </span>
                    <span style={{ color: "var(--text-main)", fontWeight: 500 }}>{r.title}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--accent)", marginRight: "4px" }}>
                      {new Date(r.scheduledAtMs).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      style={{ padding: "2px 6px", fontSize: "0.68rem" }}
                      title="Snooze 1 day"
                      onClick={() => handleSnooze(r.id, "1d")}
                    >
                      +1d
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      style={{ padding: "2px 6px", fontSize: "0.68rem" }}
                      title="Snooze 3 days"
                      onClick={() => handleSnooze(r.id, "3d")}
                    >
                      +3d
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDismiss(r.id)}
                      aria-label={`Dismiss alert for ${r.title}`}
                      title="Dismiss on this device"
                      style={{ all: "unset", cursor: "pointer", color: "var(--text-muted)", display: "inline-flex", padding: "2px" }}
                    >
                      <BellOff size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteRelease(r.id)}
                      aria-label={`Remove reminder for ${r.title}`}
                      style={{ all: "unset", cursor: "pointer", color: "var(--text-muted)", display: "inline-flex", padding: "2px" }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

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
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <Link href="/graph" className="btn-secondary btn-sm" style={{ fontSize: "0.7rem", padding: "3px 8px" }}>
              Explore Graph →
            </Link>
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
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" }}>
          {["What did I rewatch?", "Recap my active titles", "What did I finish recently?"].map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={!ollamaConnected || assistantBusy}
              className="btn-secondary btn-sm"
              style={{ fontSize: "0.72rem" }}
              onClick={() => void askAssistant(undefined, prompt)}
            >
              {prompt}
            </button>
          ))}
          {assistantThread.length > 0 && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              style={{ fontSize: "0.72rem", marginLeft: "auto" }}
              onClick={() => {
                setAssistantThread([]);
                setAssistantAnswer(null);
              }}
            >
              Clear Thread
            </button>
          )}
        </div>
        <form onSubmit={(e) => void askAssistant(e)} style={{ display: "flex", gap: "8px" }}>
          <input
            value={assistantQ}
            onChange={(e) => setAssistantQ(e.target.value)}
            disabled={!ollamaConnected || assistantBusy}
            placeholder={
              ollamaConnected
                ? 'Ask: "What did I rewatch?" or "Why should I watch Dune?"'
                : "Connect local Ollama in Settings to enable..."
            }
            className="input-control"
            style={{ flex: 1 }}
          />
          <button type="submit" disabled={!ollamaConnected || assistantBusy || !assistantQ.trim()} className="btn-primary">
            <Send size={14} /> {assistantBusy ? "Asking…" : "Ask"}
          </button>
        </form>
        {ollamaConnected && assistantThread.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "12px" }}>
            {assistantThread.slice(-6).map((turn, idx) => (
              <div
                key={`${turn.role}-${idx}`}
                style={{
                  padding: "8px 10px",
                  borderRadius: "6px",
                  background: turn.role === "user" ? "var(--bg-elevated)" : "var(--bg-subtle)",
                  border: "1px solid var(--border-subtle)",
                  fontSize: "0.82rem",
                  color: "var(--text-main)",
                }}
              >
                <div style={{ fontSize: "0.66rem", fontFamily: "var(--font-mono)", color: turn.role === "user" ? "var(--text-muted)" : "var(--accent)", textTransform: "uppercase", marginBottom: "2px" }}>
                  {turn.role === "user" ? "You" : "AI Media Librarian"}
                </div>
                {turn.content}
              </div>
            ))}
          </div>
        )}
        {ollamaConnected && assistantAnswer?.graphMeta && (
          <div style={{ marginTop: "8px", fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
            GraphRAG: consulted {assistantAnswer.graphMeta.nodesConsulted} node(s) · {assistantAnswer.graphMeta.edgesTraversed} link(s) out of {assistantAnswer.graphMeta.totalNodes} nodes · Sources: {assistantAnswer.graphMeta.sourcesUsed.join(", ")}
          </div>
        )}
        {ollamaConnected && assistantAnswer && assistantAnswer.matches.length > 0 && (
          <div style={{ marginTop: "10px", padding: "10px 12px", borderRadius: "8px", background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: "0.68rem", color: "var(--accent)", textTransform: "uppercase", marginBottom: "6px" }}>
              Referenced Titles
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              {assistantAnswer.matches.map((m) => (
                <Link key={m.id} href={`/media/${m.id}`} style={{ fontSize: "0.82rem", color: "var(--accent)", textDecoration: "none" }}>
                  {m.title} <span style={{ color: "var(--text-muted)" }}>({m.mediaType} · {m.reason})</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
