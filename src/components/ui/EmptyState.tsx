import React from "react";

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  compact?: boolean;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className="surface-card"
      style={{
        padding: compact ? "36px 20px" : "52px 24px",
        textAlign: "center",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: "44px",
          height: "44px",
          borderRadius: "8px",
          background: "var(--bg-elevated)",
          border: "1px solid var(--border-subtle)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-secondary)",
          marginBottom: "14px",
        }}
      >
        {icon}
      </div>
      <h3
        style={{
          fontSize: "1rem",
          fontWeight: 600,
          color: "var(--text-main)",
          marginBottom: "6px",
        }}
      >
        {title}
      </h3>
      <p
        style={{
          color: "var(--text-secondary)",
          fontSize: "0.875rem",
          maxWidth: "400px",
          lineHeight: 1.5,
          marginBottom: action ? "18px" : 0,
        }}
      >
        {description}
      </p>
      {action}
    </div>
  );
}
