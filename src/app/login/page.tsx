"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Lock, User as UserIcon, ArrowRight } from "lucide-react";
import { BrandWordmark } from "@/components/ui/BrandMark";
import { apiFetch, getErrorMessage } from "@/lib/api-client";

export default function LoginPage() {
  const router = useRouter();
  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const cleanUsername = username.trim();
      if (isRegister) {
        await apiFetch("/api/auth/register", {
          method: "POST",
          body: {
            name: name.trim() || undefined,
            username: cleanUsername,
            password,
          },
          skipAuthRedirect: true,
        });
      }

      const res = await signIn("credentials", {
        redirect: false,
        username: cleanUsername,
        password,
      });

      if (res?.error) {
        setError(
          isRegister
            ? "Account created, but could not sign in automatically. Please sign in."
            : "Invalid username or password"
        );
      } else {
        router.push("/");
        router.refresh();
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
        <div style={{ marginBottom: "24px" }}>
          <div style={{ marginBottom: "14px" }}>
            <BrandWordmark iconSize={28} fontSize="1.15rem" gap="10px" />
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
              ? "Pick a local username and password to start your archive."
              : "Enter your username and password to open your archive."}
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
          <div>
            <label className="field-label">Username</label>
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
                required
                autoComplete="username"
                placeholder={isRegister ? "e.g. Nyt_Ryder" : "Your username"}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input-control"
                style={{ paddingLeft: "36px" }}
              />
            </div>
          </div>

          {isRegister && (
            <div>
              <label className="field-label">Display Name (optional)</label>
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
                  placeholder="How you want to be shown"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input-control"
                  style={{ paddingLeft: "36px" }}
                />
              </div>
            </div>
          )}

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
                autoComplete={isRegister ? "new-password" : "current-password"}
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
