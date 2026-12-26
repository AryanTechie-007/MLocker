"use client";

import { useEffect, useState } from "react";
import { Award, Share2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import type { AchievementState, AchievementTier, GamificationSummary } from "@/lib/domain/achievements";
import type { EcosystemPreferences } from "@/lib/domain/ecosystem-prefs";
import { exportAchievementBadgePng } from "@/lib/share-cards";
import { useToast } from "@/components/Toast";

const TIER_COLORS: Record<AchievementTier, string> = {
  bronze: "#C58B61",
  silver: "#B5C0CC",
  gold: "#E2BE68",
  legend: "#C792EA",
};

export default function AchievementsPanel() {
  const { showToast } = useToast();
  const [enabled, setEnabled] = useState(false);
  const [summary, setSummary] = useState<GamificationSummary | null>(null);
  const [username, setUsername] = useState<string | undefined>(undefined);
  const [sharingId, setSharingId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ preferences: EcosystemPreferences }>("/api/ecosystem-prefs")
      .then((res) => {
        if (res.preferences.achievementsEnabled) {
          setEnabled(true);
          return Promise.all([
            apiFetch<{ summary: GamificationSummary }>("/api/achievements").then((a) =>
              setSummary(a.summary)
            ),
            apiFetch<{ user?: { username?: string | null } }>("/api/auth/account")
              .then((acc) => setUsername(acc.user?.username ?? undefined))
              .catch(() => {}),
          ]);
        }
      })
      .catch(() => {});
  }, []);

  if (!enabled || !summary) return null;

  const handleShareBadge = async (a: AchievementState) => {
    setSharingId(a.id);
    try {
      const themeId =
        typeof document !== "undefined" ? document.documentElement.dataset.theme : undefined;
      await exportAchievementBadgePng(
        {
          id: a.id,
          name: a.name,
          description: a.description,
          tier: a.tier,
          level: summary.level,
          xp: summary.xp,
          username,
        },
        themeId
      );
      showToast(`Saved "${a.name}" badge PNG`, "success");
    } catch {
      showToast("Could not export badge image", "error");
    } finally {
      setSharingId(null);
    }
  };

  return (
    <div className="surface-card" style={{ padding: "20px", marginTop: "22px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Award size={18} style={{ color: "var(--accent)" }} />
          <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--text-main)" }}>
            Achievements &amp; Level {summary.level}
          </h3>
        </div>
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
          {summary.unlockedCount}/{summary.achievements.length} unlocked · {summary.xp} XP
        </span>
      </div>

      <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginBottom: "14px" }}>
        Monthly challenge: <strong style={{ color: "var(--text-main)" }}>{summary.monthlyChallenge.label}</strong> ({summary.monthlyChallenge.current}/{summary.monthlyChallenge.target})
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: "10px" }}>
        {summary.achievements.map((a) => {
          const tierColor = TIER_COLORS[a.tier];
          return (
            <div
              key={a.id}
              style={{
                padding: "12px",
                borderRadius: "8px",
                background: "var(--bg-subtle)",
                border: `1px solid ${a.unlocked ? `${tierColor}88` : "var(--border-subtle)"}`,
                opacity: a.unlocked ? 1 : 0.72,
                display: "flex",
                flexDirection: "column",
                gap: "6px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <span style={{ fontSize: "0.86rem", fontWeight: 700, color: a.unlocked ? tierColor : "var(--text-main)" }}>
                  {a.name}
                </span>
                <span
                  style={{
                    fontSize: "0.62rem",
                    fontFamily: "var(--font-mono)",
                    textTransform: "uppercase",
                    padding: "2px 6px",
                    borderRadius: "999px",
                    color: tierColor,
                    border: `1px solid ${tierColor}66`,
                    background: `${tierColor}1A`,
                  }}
                >
                  {a.tier}
                </span>
              </div>
              <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", lineHeight: 1.35 }}>
                {a.description}
              </div>
              <div className="progress-track" style={{ height: "3px" }}>
                <div
                  className="progress-fill"
                  style={{ width: `${a.percent}%`, background: a.unlocked ? tierColor : "var(--text-muted)" }}
                />
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", marginTop: "2px" }}>
                <span style={{ fontSize: "0.72rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                  {a.current} / {a.target}
                </span>
                {a.unlocked && (
                  <button
                    type="button"
                    disabled={sharingId === a.id}
                    onClick={() => void handleShareBadge(a)}
                    className="btn-ghost btn-sm"
                    style={{ padding: "3px 8px", fontSize: "0.72rem", color: tierColor }}
                  >
                    <Share2 size={12} /> Share Badge
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
