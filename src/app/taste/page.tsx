"use client";

import { useRef, useState } from "react";
import { Download, ImageDown, Upload } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import {
  compareStatsSnapshots,
  parsePortableStats,
  type FriendStatsComparison,
  type PortableStatsFile,
} from "@/lib/domain/collection-export";
import type { TasteCompatibilityResult, TasteProfileResult } from "@/lib/domain/taste-profile";
import type { UserMediaItem } from "@/lib/types";
import {
  downloadTasteCardPng,
  downloadTopTenCardPng,
  type ShareCardFormat,
} from "@/lib/share-cards";

export default function TastePage() {
  const { showToast } = useToast();
  const [compat, setCompat] = useState<TasteCompatibilityResult | null>(null);
  const [statsCompat, setStatsCompat] = useState<FriendStatsComparison | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const statsFileRef = useRef<HTMLInputElement>(null);

  const { data: tasteRes, loading } = useApi<{ profile: TasteProfileResult }>(
    (signal) => apiFetch("/api/taste-profile", { signal }),
    []
  );

  const { data: accountRes } = useApi<{ user?: { username?: string | null } }>(
    (signal) => apiFetch("/api/auth/account", { signal }),
    []
  );

  const profile = tasteRes?.profile;
  const username = accountRes?.user?.username ?? null;

  const handleExportTastePng = async (format: ShareCardFormat) => {
    if (!profile) return;
    setExporting(`taste-${format}`);
    try {
      await downloadTasteCardPng(profile, format, username);
      showToast(`Saved Taste ${format} PNG`, "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to generate Taste PNG"), "error");
    } finally {
      setExporting(null);
    }
  };

  const handleExportTopTenPng = async (format: ShareCardFormat) => {
    setExporting(`top10-${format}`);
    try {
      const res = await apiFetch<{ items: UserMediaItem[] }>(
        "/api/media?sortBy=rating&sortOrder=desc&limit=10"
      );
      const items = res.items ?? [];
      if (items.length === 0) {
        showToast("Add titles to your library before exporting Top 10", "info");
        return;
      }
      await downloadTopTenCardPng(items, format, username);
      showToast(`Saved Top 10 ${format} PNG`, "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to generate Top 10 PNG"), "error");
    } finally {
      setExporting(null);
    }
  };

  const handleCompareFile = async (file: File | null) => {
    if (!file) return;
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/taste-profile", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as
        | { compatibility?: TasteCompatibilityResult; error?: string }
        | null;
      if (!res.ok || !data?.compatibility) {
        throw new Error(data?.error || "Could not compare this file");
      }
      setCompat(data.compatibility);
      showToast(`Compared with ${data.compatibility.friendName}`, "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Upload an MLocker .zip backup or .json taste file"), "error");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const buildLocalStatsSnapshot = async (): Promise<PortableStatsFile> => {
    const res = await apiFetch<{ items: UserMediaItem[] }>("/api/media");
    const list = res.items ?? [];
    const rated = list.filter((i) => typeof i.rating === "number" && i.rating > 0);
    const avg = rated.length ? Math.round((rated.reduce((s, i) => s + (i.rating ?? 0), 0) / rated.length) * 10) / 10 : null;
    return {
      format: "mlocker-stats",
      version: 1,
      displayName: username || "MLocker User",
      totalTitles: list.length,
      completedCount: list.filter((i) => i.status === "completed").length,
      averageRating: avg,
      activeHours: 0,
      topGenres: profile?.genreDna.slice(0, 5).map((g) => g.label) ?? [],
      titles: list.map((i) => ({
        title: i.title,
        mediaType: i.mediaType,
        status: i.status,
        rating: i.rating ?? null,
      })),
    };
  };

  const handleExportStatsSnapshot = async () => {
    try {
      const snap = await buildLocalStatsSnapshot();
      const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mlocker-stats.mlstats.json";
      a.click();
      URL.revokeObjectURL(url);
      showToast("Saved .mlstats.json snapshot", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Could not export stats snapshot"), "error");
    }
  };

  const handleCompareStatsFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const friendSnap = parsePortableStats(text);
      if (!friendSnap) throw new Error("Invalid .mlstats.json file");
      const mySnap = await buildLocalStatsSnapshot();
      const result = compareStatsSnapshots(mySnap, friendSnap);
      setStatsCompat(result);
      showToast(`Compared library snapshot with ${result.friendName}`, "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Select a valid .mlstats.json file"), "error");
    } finally {
      if (statsFileRef.current) statsFileRef.current.value = "";
    }
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="Taste Profile"
        subtitle="Your media personality, weighted genre DNA, and offline friend compatibility — generated 100% locally."
      />

      {loading && !profile ? (
        <p style={{ color: "var(--text-muted)" }}>Analyzing your library...</p>
      ) : profile ? (
        <div className="surface-card" style={{ padding: "22px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", marginBottom: "18px" }}>
            <div>
              <div style={{ fontSize: "0.72rem", letterSpacing: "0.08em", color: "var(--accent)", fontWeight: 700 }}>
                MEDIA PERSONALITY · {profile.totalTitles} TITLES
              </div>
              <h2 style={{ fontSize: "1.5rem", margin: "4px 0", color: "var(--text-main)" }}>{profile.archetype.name}</h2>
              <p style={{ fontSize: "0.88rem", color: "var(--text-secondary)", margin: 0 }}>{profile.archetype.description}</p>
            </div>
            <div style={{ display: "flex", gap: "8px", alignItems: "flex-start", flexWrap: "wrap" }}>
              <a href="/api/taste-profile?download=1" className="btn-secondary btn-sm" style={{ textDecoration: "none" }}>
                <Download size={14} /> Export .mltaste.json
              </a>
              <button type="button" className="btn-secondary btn-sm" onClick={() => void handleExportStatsSnapshot()}>
                <Download size={14} /> Export .mlstats.json
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
                <Upload size={14} /> Compare Taste
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => statsFileRef.current?.click()}>
                <Upload size={14} /> Compare .mlstats.json
              </button>
              <input ref={fileRef} type="file" accept=".zip,.json,.mltaste.json" style={{ display: "none" }} onChange={(e) => handleCompareFile(e.target.files?.[0] ?? null)} />
              <input ref={statsFileRef} type="file" accept=".json,.mlstats.json" style={{ display: "none" }} onChange={(e) => handleCompareStatsFile(e.target.files?.[0] ?? null)} />
            </div>
          </div>

          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: "8px" }}>
            Share of weighted genre profile
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px", marginBottom: "18px" }}>
            {profile.genreDna.map((g) => (
              <div key={g.key} style={{ background: "var(--bg-subtle)", padding: "10px 12px", borderRadius: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", marginBottom: "6px" }}>
                  <span style={{ color: "var(--text-main)" }}>{g.label}</span>
                  <span style={{ color: "var(--accent)", fontFamily: "var(--font-mono)" }}>{g.sharePercent}%</span>
                </div>
                <div style={{ height: "5px", background: "var(--border-subtle)", borderRadius: "4px", overflow: "hidden" }}>
                  <div style={{ width: `${g.barPercent}%`, height: "100%", background: "var(--accent)" }} />
                </div>
              </div>
            ))}
          </div>

          <div style={{ fontSize: "0.84rem", color: "var(--text-secondary)", marginBottom: "14px" }}>
            Rating style: <strong style={{ color: "var(--text-main)" }}>{profile.ratingPersonality.label}</strong>
            {profile.ratingPersonality.average !== null ? ` (avg ${profile.ratingPersonality.average}/10)` : ""} ·{" "}
            Favourite medium: <strong style={{ color: "var(--text-main)", textTransform: "capitalize" }}>{profile.favouriteMedium ?? "—"}</strong>
          </div>

          {profile.compatibleGenres.length > 0 && (
            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "14px" }}>
              Adjacent genres to explore: <strong style={{ color: "var(--text-main)" }}>{profile.compatibleGenres.join(", ")}</strong>
            </div>
          )}

          {profile.unusualFavourites.length > 0 && (
            <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "1px solid var(--border-subtle)" }}>
              <div style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)", marginBottom: "8px" }}>
                Distinctive Favourites
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {profile.unusualFavourites.map((u) => (
                  <span key={u.id} style={{ padding: "5px 10px", background: "var(--bg-subtle)", borderRadius: "6px", fontSize: "0.8rem", color: "var(--text-main)" }}>
                    {u.title} <span style={{ color: "var(--text-muted)" }}>({u.mediaType}{u.rating ? ` · ${u.rating}` : ""})</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Shareable PNG Cards */}
          <div style={{ marginTop: "18px", paddingTop: "16px", borderTop: "1px solid var(--border-subtle)", display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)" }}>
              Shareable PNG Cards (Rendered Locally in Active Palette)
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <button type="button" disabled={exporting !== null} onClick={() => handleExportTastePng("square")} className="btn-primary btn-sm">
                <ImageDown size={14} /> {exporting === "taste-square" ? "Rendering…" : "Taste Card (Square)"}
              </button>
              <button type="button" disabled={exporting !== null} onClick={() => handleExportTastePng("story")} className="btn-secondary btn-sm">
                <ImageDown size={14} /> {exporting === "taste-story" ? "Rendering…" : "Taste Card (Story)"}
              </button>
              <button type="button" disabled={exporting !== null} onClick={() => handleExportTopTenPng("square")} className="btn-secondary btn-sm">
                <ImageDown size={14} /> {exporting === "top10-square" ? "Rendering…" : "Top 10 Poster (Square)"}
              </button>
              <button type="button" disabled={exporting !== null} onClick={() => handleExportTopTenPng("story")} className="btn-secondary btn-sm">
                <ImageDown size={14} /> {exporting === "top10-story" ? "Rendering…" : "Top 10 Poster (Story)"}
              </button>
            </div>
          </div>

          {statsCompat && (
            <div style={{ marginTop: "14px", padding: "14px", borderRadius: "8px", background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
              <div style={{ fontSize: "0.75rem", color: "var(--accent)", fontWeight: 700 }}>
                SHARED LIBRARY SNAPSHOT WITH {statsCompat.friendName.toUpperCase()}
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700, color: "var(--text-main)", margin: "4px 0" }}>
                {statsCompat.overlapPercent}% overlap · {statsCompat.sharedCount} shared title(s)
              </div>
              {statsCompat.sharedBacklogPicks.length > 0 && (
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "4px" }}>
                  Watch / read together (shared backlog): {statsCompat.sharedBacklogPicks.join(", ")}
                </div>
              )}
              {statsCompat.ratingSplits.length > 0 && (
                <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "4px" }}>
                  Biggest rating splits: {statsCompat.ratingSplits.map((d) => `${d.title} (${d.yourRating} vs ${d.friendRating})`).join(" · ")}
                </div>
              )}
            </div>
          )}

          {compat && (
            <div style={{ marginTop: "18px", padding: "14px", borderRadius: "8px", background: "var(--bg-subtle)", border: "1px solid var(--accent-border)" }}>
              <div style={{ fontSize: "0.75rem", color: "var(--accent)", fontWeight: 700 }}>
                OFFLINE COMPATIBILITY WITH {compat.friendName.toUpperCase()}
              </div>
              <div style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--text-main)", margin: "4px 0" }}>
                {compat.scorePercent}% · {compat.label}
              </div>
              {compat.sharedFavourites.length > 0 && (
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "4px" }}>
                  Shared favourites: {compat.sharedFavourites.map((f) => f.title).join(", ")}
                </div>
              )}
              {compat.biggestDisagreements.length > 0 && (
                <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "4px" }}>
                  Biggest split: {compat.biggestDisagreements.map((d) => `${d.title} (${d.yourRating} vs ${d.friendRating})`).join(" · ")}
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
