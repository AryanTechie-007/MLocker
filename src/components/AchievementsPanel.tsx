"use client";

import { useEffect, useState } from "react";
import { Award } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import type { GamificationSummary } from "@/lib/domain/achievements";
import type { EcosystemPreferences } from "@/lib/domain/ecosystem-prefs";

export default function AchievementsPanel() {
  const [enabled, setEnabled] = useState(false);
  const [summary, setSummary] = useState<GamificationSummary | null>(null);

  useEffect(() => {
    apiFetch<{ preferences: EcosystemPreferences }>("/api/ecosystem-prefs")
      .then((res) => {
        if (res.preferences.achievementsEnabled) {
          setEnabled(true);
          return apiFetch<{ summary: GamificationSummary }>("/api/achievements").then((a) =>
            setSummary(a.summary)
          );
        }
      })
      .catch(() => {});
  }, []);

  if (!enabled || !summary) return null;

  return (
    <div className="surface-card" style={{ padding: "20px", marginTop: "22px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Award size={18} style={{ color: "var(--accent)" }} />
          <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--text-main)" }}>
            Achievements & Level {summary.level}
          </h3>
        </div>
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
          {summary.unlockedCount}/{summary.achievements.length} unlocked · {summary.xp} XP
        </span>
      </div>

      <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginBottom: "12px" }}>
        Monthly challenge: <strong style={{ color: "var(--text-main)" }}>{summary.monthlyChallenge.label}</strong> ({summary.monthlyChallenge.current}/{summary.monthlyChallenge.target})
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "10px" }}>
        {summary.achievements.map((a) => (
          <div
            key={a.id}
            style={{
              padding: "10px 12px",
              borderRadius: "6px",
              background: "var(--bg-subtle)",
              border: `1px solid ${a.unlocked ? "var(--accent-border)" : "var(--border-subtle)"}`,
              opacity: a.unlocked ? 1 : 0.72,
            }}
          >
            <div style={{ fontSize: "0.84rem", fontWeight: 700, color: a.unlocked ? "var(--accent)" : "var(--text-main)" }}>
              {a.name}
            </div>
            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", margin: "2px 0 6px" }}>{a.description}</div>
            <div style={{ fontSize: "0.72rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
              {a.current} / {a.target}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
