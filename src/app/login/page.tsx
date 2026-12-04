"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Lock, Mail, User as UserIcon, ArrowRight } from "lucide-react";
import { apiFetch, getErrorMessage } from "@/lib/api-client";

export default function LoginPage() {
  const router = useRouter();
  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (isRegister) {
        await apiFetch("/api/auth/register", {
          method: "POST",
          body: { name, email, password },
          skipAuthRedirect: true,
        });

        const res = await signIn("credentials", {
          redirect: false,
          email,
          password,
        });

        if (res?.error) {
          setError("Account created, but could not sign in automatically. Please sign in.");
        } else {
          router.push("/");
          router.refresh();
        }
      } else {
        const res = await signIn("credentials", {
          redirect: false,
          email,
          password,
        });

        if (res?.error) {
          setError("Invalid email or password");
        } else {
          router.push("/");
          router.refresh();
        }
      }
    } catch (err) {
      console.error("Login/Register error:", err);
      setError(getErrorMessage(err, "An unexpected error occurred"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "calc(100vh - 48px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px",
      }}
    >
      <div
        className="surface-elevated"
        style={{
          width: "100%",
          maxWidth: "400px",
          padding: "32px",
          borderRadius: "var(--radius-dialog)",
          boxShadow: "var(--shadow-dialog)",
        }}
      >
        {/* Minimal Brand Header */}
        <div style={{ marginBottom: "24px" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", marginBottom: "14px" }}>
            <span
              aria-hidden="true"
              style={{
                width: "8px",
                height: "18px",
                borderRadius: "2px",
                background: "var(--accent)",
                display: "inline-block",
              }}
            />
            <span
              style={{
                fontFamily: "var(--font-heading)",
                fontSize: "1.125rem",
                fontWeight: 700,
                color: "var(--text-main)",
              }}
            >
              MLocker
            </span>
          </div>
          <h1
            style={{
              fontSize: "1.375rem",
              fontWeight: 700,
              color: "var(--text-main)",
              lineHeight: 1.25,
            }}
          >
            {isRegister ? "Create an account" : "Sign in"}
          </h1>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", marginTop: "4px" }}>
            {isRegister
              ? "Set up your personal media archive."
              : "Access your personal media library and session history."}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              background: "var(--status-dropped-bg)",
              border: "1px solid var(--status-dropped-border)",
              color: "var(--status-dropped)",
              padding: "10px 12px",
              borderRadius: "var(--radius-control)",
              fontSize: "0.84rem",
              marginBottom: "16px",
            }}
          >
            {error}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          {isRegister && (
            <div>
              <label className="field-label">Name</label>
              <div style={{ position: "relative" }}>
                <UserIcon
                  size={15}
                  style={{
                    position: "absolute",
                    left: "12px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--text-muted)",
                  }}
                />
                <input
                  type="text"
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input-control"
                  style={{ paddingLeft: "36px" }}
                />
              </div>
            </div>
          )}

          <div>
            <label className="field-label">Email</label>
            <div style={{ position: "relative" }}>
              <Mail
                size={15}
                style={{
                  position: "absolute",
                  left: "12px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-muted)",
                }}
              />
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input-control"
                style={{ paddingLeft: "36px" }}
              />
            </div>
          </div>

          <div>
            <label className="field-label">Password</label>
            <div style={{ position: "relative" }}>
              <Lock
                size={15}
                style={{
                  position: "absolute",
                  left: "12px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-muted)",
                }}
              />
              <input
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-control"
                style={{ paddingLeft: "36px" }}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-primary"
            style={{ width: "100%", justifyContent: "center", padding: "11px 16px", marginTop: "6px" }}
          >
            {loading ? "Please wait..." : isRegister ? "Create Account" : "Sign In"}
            <ArrowRight size={15} />
          </button>
        </form>

        <div
          style={{
            textAlign: "center",
            marginTop: "20px",
            borderTop: "1px solid var(--border-subtle)",
            paddingTop: "16px",
          }}
        >
          <button
            type="button"
            onClick={() => {
              setIsRegister(!isRegister);
              setError("");
            }}
            style={{
              background: "none",
              border: "none",
              color: "var(--accent)",
              fontSize: "0.84rem",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            {isRegister
              ? "Already have an account? Sign in"
              : "Don't have an account? Create one"}
          </button>
        </div>
      </div>
    </div>
  );
}
