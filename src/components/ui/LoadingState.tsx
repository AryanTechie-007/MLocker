import React from "react";
import { Loader2 } from "lucide-react";

interface LoadingStateProps {
  message?: string;
}

export function LoadingState({ message = "Loading..." }: LoadingStateProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "10px",
        padding: "48px 20px",
        color: "var(--text-secondary)",
        fontSize: "0.875rem",
      }}
    >
      <Loader2 size={18} className="spinner" style={{ color: "var(--accent)" }} />
      <span>{message}</span>
    </div>
  );
}
