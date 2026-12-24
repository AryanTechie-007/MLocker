"use client";

import { useRef, useState } from "react";
import { Download, ChevronLeft, ChevronRight, Upload } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/Toast";
import type { WrappedSummary } from "@/lib/domain/wrapped";
import type { TasteCompatibilityResult, TasteProfileResult } from "@/lib/domain/taste-profile";

export default function WrappedPage() {
  const { showToast } = useToast();
  const nowYear = new Date().getUTCFullYear();
  const [period, setPeriod] = useState<"year" | "quarter" | "month">("year");
  const [year, setYear] = useState(nowYear);
  const [value, setValue] = useState(1);
  const [slideIdx, setSlideIdx] = useState(0);
  const [compat, setCompat] = useState<TasteCompatibilityResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
  const wrappedQuery = `period=${period}&year=${year}&value=${value}&tz=${encodeURIComponent(tz)}`;

  const { data: wrappedRes } = useApi<{ summary: WrappedSummary }>(
    (signal) => apiFetch(`/api/wrapped?${wrappedQuery}`, { signal }),
    [wrappedQuery]
  );
  const { data: tasteRes } = useApi<{ profile: TasteProfileResult }>(
    (signal) => apiFetch("/api/taste-profile", { signal }),
    []
  );

  const summary = wrappedRes?.summary;
  const profile = tasteRes?.profile;
  const slides = summary?.slides ?? [];
  const activeSlide = slides[slideIdx % Math.max(1, slides.length)];

  const downloadPngFromSvg = async (layout: "story" | "square") => {
    try {
      const res = await fetch(`/api/wrapped?${wrappedQuery}&svg=${layout}`);
      if (!res.ok) throw new Error("Export failed");
      const svgText = await res.text();
      const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 1080;
        canvas.height = layout === "story" ? 1920 : 1080;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        canvas.toBlob((png) => {
          if (!png) return;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(png);
          a.download = `mlocker-wrapped-${period}-${year}-${layout}.png`;
          a.click();
        }, "image/png");
      };
      img.src = url;
    } catch (err) {
      showToast(getErrorMessage(err, "Could not render PNG card"), "error");
    }
  };

  const handleCompareFile = async (file: File | null) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await apiFetch<{ compatibility: TasteCompatibilityResult }>("/api/taste-profile", {
        method: "POST",
        body: parsed,
      });
      setCompat(res.compatibility);
      showToast(`Compared with ${res.compatibility.friendName}`, "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Invalid .mltaste.json file"), "error");
    }
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="MLocker Wrapped & Taste Profile"
        subtitle="Generated 100% locally from your library & non-private sessions."
      />

      {/* Period Picker & Card Downloads */}
      <div className="surface-card" style={{ padding: "16px", marginBottom: "20px", display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          {(["year", "quarter", "month"] as const).map((p) => (
            <button key={p} type="button" onClick={() => { setPeriod(p); setValue(1); setSlideIdx(0); }} className={period === p ? "btn-primary btn-sm" : "btn-secondary btn-sm"} style={{ textTransform: "capitalize" }}>
              {p}
            </button>
          ))}
          <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || nowYear)} className="input-control" style={{ width: "90px" }} />
          {period === "quarter" && (
            <select value={value} onChange={(e) => setValue(Number(e.target.value))} className="input-control" style={{ width: "80px" }}>
              {[1, 2, 3, 4].map((q) => <option key={q} value={q}>Q{q}</option>)}
            </select>
          )}
          {period === "month" && (
            <select value={value} onChange={(e) => setValue(Number(e.target.value))} className="input-control" style={{ width: "90px" }}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>Month {m}</option>)}
            </select>
          )}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => downloadPngFromSvg("square")}>
            <Download size={14} /> Square PNG
          </button>
          <button type="button" className="btn-primary btn-sm" onClick={() => downloadPngFromSvg("story")}>
            <Download size={14} /> Story PNG
          </button>
        </div>
      </div>

      {/* Animated Recap Slide Viewer */}
      {activeSlide && (
        <div className="surface-card" style={{ padding: "36px 24px", textAlign: "center", marginBottom: "22px", borderColor: "var(--accent-border)" }}>
          <div style={{ fontSize: "0.72rem", letterSpacing: "0.14em", color: "var(--accent)", fontWeight: 700, marginBottom: "10px" }}>
            {activeSlide.eyebrow}
          </div>
          <div style={{ fontSize: "2.1rem", fontWeight: 800, color: "var(--text-main)", marginBottom: "8px" }}>
            {activeSlide.headline}
          </div>
          <div style={{ fontSize: "0.95rem", color: "var(--text-secondary)", marginBottom: "20px" }}>
            {activeSlide.subline}
          </div>
          <div style={{ display: "flex", justifyContent: "center", gap: "12px", alignItems: "center" }}>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setSlideIdx((i) => (i - 1 + slides.length) % slides.length)}>
              <ChevronLeft size={16} />
            </button>
            <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{(slideIdx % slides.length) + 1} / {slides.length}</span>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setSlideIdx((i) => (i + 1) % slides.length)}>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Taste Profile + Offline Compatibility */}
      {profile && (
        <div className="surface-card" style={{ padding: "20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", marginBottom: "14px" }}>
            <div>
              <div style={{ fontSize: "0.72rem", letterSpacing: "0.08em", color: "var(--accent)", fontWeight: 700 }}>
                MEDIA PERSONALITY · {profile.totalTitles} TITLES
              </div>
              <h2 style={{ fontSize: "1.4rem", margin: "4px 0", color: "var(--text-main)" }}>{profile.archetype.name}</h2>
              <p style={{ fontSize: "0.86rem", color: "var(--text-secondary)", margin: 0 }}>{profile.archetype.description}</p>
            </div>
            <div style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
              <a href="/api/taste-profile?download=1" className="btn-secondary btn-sm" style={{ textDecoration: "none" }}>
                <Download size={14} /> Export .mltaste.json
              </a>
              <button type="button" className="btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
                <Upload size={14} /> Compare Friend File
              </button>
              <input ref={fileRef} type="file" accept=".json,.mltaste.json" style={{ display: "none" }} onChange={(e) => handleCompareFile(e.target.files?.[0] ?? null)} />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px", marginBottom: "14px" }}>
            {profile.genreDna.map((g) => (
              <div key={g.key} style={{ background: "var(--bg-subtle)", padding: "10px 12px", borderRadius: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", marginBottom: "6px" }}>
                  <span style={{ color: "var(--text-main)" }}>{g.label}</span>
                  <span style={{ color: "var(--accent)", fontFamily: "var(--font-mono)" }}>{g.sharePercent}%</span>
                </div>
                <div style={{ height: "5px", background: "var(--border-subtle)", borderRadius: "4px", overflow: "hidden" }}>
                  <div style={{ width: `${g.sharePercent}%`, height: "100%", background: "var(--accent)" }} />
                </div>
              </div>
            ))}
          </div>

          <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
            Rating style: <strong style={{ color: "var(--text-main)" }}>{profile.ratingPersonality.label}</strong>
            {profile.ratingPersonality.average !== null ? ` (avg ${profile.ratingPersonality.average}/10)` : ""} ·{" "}
            Favourite medium: <strong style={{ color: "var(--text-main)", textTransform: "capitalize" }}>{profile.favouriteMedium ?? "—"}</strong>
          </div>

          {compat && (
            <div style={{ marginTop: "16px", padding: "14px", borderRadius: "8px", background: "var(--bg-subtle)", border: "1px solid var(--accent-border)" }}>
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
      )}
    </div>
  );
}
