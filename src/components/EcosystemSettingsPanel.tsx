"use client";

import { useEffect, useState } from "react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useToast } from "@/components/Toast";
import type { EcosystemPreferences } from "@/lib/domain/ecosystem-prefs";

interface OllamaStatus {
  enabled: boolean;
  connected: boolean;
  availableModels: string[];
  reason?: string;
}

export default function EcosystemSettingsPanel() {
  const { showToast } = useToast();
  const [savedPrefs, setSavedPrefs] = useState<EcosystemPreferences | null>(null);
  const [prefs, setPrefs] = useState<EcosystemPreferences | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingOllama, setTestingOllama] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus | null>(null);

  useEffect(() => {
    apiFetch<{ preferences: EcosystemPreferences }>("/api/ecosystem-prefs")
      .then((res) => {
        setSavedPrefs(res.preferences);
        setPrefs(res.preferences);
      })
      .catch(() => {});
  }, []);

  if (!prefs || !savedPrefs) return null;

  const isDirty =
    prefs.achievementsEnabled !== savedPrefs.achievementsEnabled ||
    prefs.localAiEnabled !== savedPrefs.localAiEnabled ||
    prefs.localAiUrl !== savedPrefs.localAiUrl ||
    prefs.localAiModel !== savedPrefs.localAiModel ||
    prefs.discordRpcEnabled !== savedPrefs.discordRpcEnabled;

  const testOllama = async () => {
    setTestingOllama(true);
    try {
      const status = await apiFetch<OllamaStatus>("/api/assistant");
      setOllamaStatus(status);
      if (status.connected) {
        showToast(
          status.availableModels.length > 0
            ? `Connected to Ollama (${status.availableModels.length} model(s) found)`
            : "Connected to Ollama",
          "success"
        );
      } else {
        showToast("Could not reach local Ollama server", "error");
      }
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to test Ollama connection"), "error");
    } finally {
      setTestingOllama(false);
    }
  };

  const saveAll = async () => {
    if (saving || !isDirty) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ preferences: EcosystemPreferences }>("/api/ecosystem-prefs", {
        method: "POST",
        body: {
          achievementsEnabled: prefs.achievementsEnabled,
          localAiEnabled: prefs.localAiEnabled,
          localAiUrl: prefs.localAiUrl,
          localAiModel: prefs.localAiModel,
          discordRpcEnabled: prefs.discordRpcEnabled,
        },
      });
      setSavedPrefs(res.preferences);
      setPrefs(res.preferences);
      setOllamaStatus(null);
      showToast("Saved local preferences", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Could not save preferences"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void saveAll();
      }}
      style={{ display: "flex", flexDirection: "column", gap: "10px" }}
    >
      <label style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}>
        <div>
          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }}>Optional Achievements & Levels</div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Show badges and monthly challenges on Stats. Off by default.</div>
        </div>
        <input
          type="checkbox"
          checked={prefs.achievementsEnabled}
          disabled={saving}
          onChange={(e) => setPrefs((cur) => (cur ? { ...cur, achievementsEnabled: e.target.checked } : cur))}
          style={{ accentColor: "var(--accent)" }}
        />
      </label>

      <label style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}>
        <div>
          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }}>Local AI (Ollama Loopback Only)</div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>MLocker Assistant stays disabled until this local Ollama server (127.0.0.1 only) is enabled and connected.</div>
        </div>
        <input
          type="checkbox"
          checked={prefs.localAiEnabled}
          disabled={saving}
          onChange={(e) => setPrefs((cur) => (cur ? { ...cur, localAiEnabled: e.target.checked } : cur))}
          style={{ accentColor: "var(--accent)" }}
        />
      </label>

      {prefs.localAiEnabled && (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input
              value={prefs.localAiUrl}
              onChange={(e) => setPrefs((cur) => (cur ? { ...cur, localAiUrl: e.target.value } : cur))}
              placeholder="http://127.0.0.1:11434"
              className="input-control"
              style={{ flex: "1 1 180px", fontSize: "0.8rem" }}
            />
            <input
              value={prefs.localAiModel}
              onChange={(e) => setPrefs((cur) => (cur ? { ...cur, localAiModel: e.target.value } : cur))}
              placeholder="llama3.2"
              className="input-control"
              style={{ width: "130px", fontSize: "0.8rem" }}
            />
            <button
              type="button"
              disabled={saving || testingOllama || isDirty}
              onClick={() => void testOllama()}
              className="btn-secondary btn-sm"
              title={isDirty ? "Save changes first before testing connection" : undefined}
            >
              {testingOllama ? "Testing…" : "Test Connection"}
            </button>
          </div>
          {ollamaStatus && (
            <div style={{ fontSize: "0.74rem", color: ollamaStatus.connected ? "var(--status-completed)" : "var(--status-dropped)" }}>
              {ollamaStatus.connected
                ? `Connected${ollamaStatus.availableModels.length > 0 ? ` · Models: ${ollamaStatus.availableModels.slice(0, 5).join(", ")}` : ""}`
                : "Not reachable — make sure Ollama is running on this loopback URL."}
            </div>
          )}
        </div>
      )}

      <label style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "10px 12px", background: "var(--bg-subtle)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}>
        <div>
          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-main)" }}>Discord Rich Presence (Desktop)</div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Opt-in local Discord IPC status when tracking a session.</div>
        </div>
        <input
          type="checkbox"
          checked={prefs.discordRpcEnabled}
          disabled={saving}
          onChange={(e) => setPrefs((cur) => (cur ? { ...cur, discordRpcEnabled: e.target.checked } : cur))}
          style={{ accentColor: "var(--accent)" }}
        />
      </label>

      <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: "2px" }}>
        <button
          type="submit"
          disabled={saving || !isDirty}
          className="btn-primary btn-sm"
        >
          {saving ? "Saving…" : "Save Changes"}
        </button>
      </div>
    </form>
  );
}
