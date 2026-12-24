"use client";

import { useEffect, useState } from "react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useToast } from "@/components/Toast";
import type { EcosystemPreferences } from "@/lib/domain/ecosystem-prefs";

export default function EcosystemSettingsPanel() {
  const { showToast } = useToast();
  const [prefs, setPrefs] = useState<EcosystemPreferences | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ preferences: EcosystemPreferences }>("/api/ecosystem-prefs")
      .then((res) => setPrefs(res.preferences))
      .catch(() => {});
  }, []);

  if (!prefs) return null;

  const save = async (patch: Partial<EcosystemPreferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setSaving(true);
    try {
      const res = await apiFetch<{ preferences: EcosystemPreferences }>("/api/ecosystem-prefs", {
        method: "POST",
        body: patch,
      });
      setPrefs(res.preferences);
      showToast("Saved local preferences", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Could not save preferences"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <label style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}>
        <div>
          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }}>Optional Achievements & Levels</div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Show badges and monthly challenges on Stats. Off by default.</div>
        </div>
        <input type="checkbox" checked={prefs.achievementsEnabled} disabled={saving} onChange={(e) => save({ achievementsEnabled: e.target.checked })} style={{ accentColor: "var(--accent)" }} />
      </label>

      <label style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}>
        <div>
          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }}>Local AI (Ollama Loopback Only)</div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Connect MLocker Assistant to your own local Ollama server (127.0.0.1 only).</div>
        </div>
        <input type="checkbox" checked={prefs.localAiEnabled} disabled={saving} onChange={(e) => save({ localAiEnabled: e.target.checked })} style={{ accentColor: "var(--accent)" }} />
      </label>

      {prefs.localAiEnabled && (
        <div style={{ display: "flex", gap: "8px" }}>
          <input
            value={prefs.localAiUrl}
            onChange={(e) => setPrefs({ ...prefs, localAiUrl: e.target.value })}
            onBlur={() => save({ localAiUrl: prefs.localAiUrl })}
            placeholder="http://127.0.0.1:11434"
            className="input-control"
            style={{ flex: 1, fontSize: "0.8rem" }}
          />
          <input
            value={prefs.localAiModel}
            onChange={(e) => setPrefs({ ...prefs, localAiModel: e.target.value })}
            onBlur={() => save({ localAiModel: prefs.localAiModel })}
            placeholder="llama3.2"
            className="input-control"
            style={{ width: "110px", fontSize: "0.8rem" }}
          />
        </div>
      )}

      <label style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}>
        <div>
          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }}>Discord Rich Presence (Desktop)</div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Opt-in local Discord IPC status when tracking a session.</div>
        </div>
        <input type="checkbox" checked={prefs.discordRpcEnabled} disabled={saving} onChange={(e) => save({ discordRpcEnabled: e.target.checked })} style={{ accentColor: "var(--accent)" }} />
      </label>
    </div>
  );
}
