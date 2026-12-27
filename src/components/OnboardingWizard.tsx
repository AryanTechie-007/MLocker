"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { ArrowRight, Check, Palette, Search, X } from "lucide-react";
import ThemeCustomizationPanel from "@/components/ThemeCustomizationPanel";
import {
  LibraryImportButton,
  LibraryImportDialog,
  useLibraryImport,
} from "@/components/LibraryImport";

const ONBOARDING_KEY = "mlocker-onboarding-dismissed";

function subscribeDismissed(cb: () => void) {
  window.addEventListener("mlocker-onboarding-updated", cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener("mlocker-onboarding-updated", cb);
    window.removeEventListener("storage", cb);
  };
}

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_KEY) === "1";
  } catch {
    return false;
  }
}

export default function OnboardingWizard({ onImported }: { onImported: () => void }) {
  const dismissed = useSyncExternalStore(subscribeDismissed, readDismissed, () => true);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const imp = useLibraryImport({
    onImported: () => {
      onImported();
      setStep(3);
    },
  });

  if (dismissed) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(ONBOARDING_KEY, "1");
      window.dispatchEvent(new Event("mlocker-onboarding-updated"));
    } catch {
      // Ignore storage errors.
    }
  };

  return (
    <section
      className="surface-card"
      aria-label="First-run onboarding wizard"
      style={{
        padding: "24px",
        marginBottom: "28px",
        border: "1px solid var(--accent-border)",
        background: "var(--bg-card)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", marginBottom: "18px" }}>
        <div>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.7rem", letterSpacing: "0.08em", color: "var(--accent)", fontWeight: 700 }}>
            WELCOME TO MLOCKER · STEP {step} OF 3
          </div>
          <h2 style={{ margin: "4px 0 4px", fontSize: "1.3rem", fontWeight: 700, color: "var(--text-primary)" }}>
            {step === 1
              ? "Pick your archive's mood"
              : step === 2
                ? "Bring your existing library"
                : "You're ready to archive"}
          </h2>
          <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-secondary)" }}>
            {step === 1
              ? "Choose one of five calm, poster-first palettes — changeable anytime in Settings."
              : step === 2
                ? "Import from Letterboxd, MyAnimeList, Goodreads, AniList, Steam, Trakt, CSV, JSON, or an MLocker .zip backup."
                : "Everything stays 100% local in your SQLite database on this device."}
          </p>
        </div>
        <button type="button" onClick={dismiss} className="btn-ghost btn-sm" aria-label="Dismiss setup wizard">
          <X size={15} /> Skip
        </button>
      </div>

      {/* Step progress dots */}
      <div style={{ display: "flex", gap: "6px", marginBottom: "18px" }}>
        {[1, 2, 3].map((n) => (
          <div
            key={n}
            style={{
              height: "3px",
              flex: 1,
              borderRadius: "2px",
              background: n <= step ? "var(--accent)" : "var(--border-subtle)",
              transition: "background-color 0.2s ease",
            }}
          />
        ))}
      </div>

      {step === 1 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <ThemeCustomizationPanel />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
            <button type="button" onClick={() => setStep(2)} className="btn-primary">
              <Palette size={14} /> Continue <ArrowRight size={14} />
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div
            style={{
              padding: "16px",
              borderRadius: "var(--radius-card)",
              background: "var(--bg-primary)",
              border: "1px solid var(--border-subtle)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "14px",
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "var(--text-primary)" }}>
                One-click migration (no account upload)
              </div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "2px" }}>
                Supports `.zip`, `.csv`, `.xml`, `.gz`, `.json`, and Kindle `.txt` exports.
              </div>
            </div>
            <LibraryImportButton state={imp} className="btn-primary" label="Choose Export File" />
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" onClick={() => setStep(1)} className="btn-secondary">
              Back
            </button>
            <button type="button" onClick={() => setStep(3)} className="btn-secondary">
              Start Fresh <ArrowRight size={14} />
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--success)", fontSize: "0.9rem", fontWeight: 600 }}>
            <Check size={18} /> Setup complete
          </div>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <Link href="/search" onClick={dismiss} className="btn-primary">
              <Search size={14} /> Search &amp; Add First Title
            </Link>
            <Link href="/settings" onClick={dismiss} className="btn-secondary">
              Pair Android / Extension
            </Link>
            <Link href="/discover" onClick={dismiss} className="btn-secondary">
              Open What Next?
            </Link>
            <Link href="/taste" onClick={dismiss} className="btn-secondary">
              Taste Profile
            </Link>
            <button type="button" onClick={dismiss} className="btn-ghost">
              Finish &amp; Close
            </button>
          </div>
        </div>
      )}

      <LibraryImportDialog state={imp} />
    </section>
  );
}
