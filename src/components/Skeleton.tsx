import React from "react";

interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  borderRadius?: string | number;
  style?: React.CSSProperties;
  className?: string;
}

export function Skeleton({
  width = "100%",
  height = "20px",
  borderRadius = "var(--radius-control)",
  style,
  className = "",
}: SkeletonProps) {
  return (
    <div
      className={`skeleton ${className}`.trim()}
      style={{
        width,
        height,
        borderRadius,
        ...style,
      }}
    />
  );
}

export function MediaCardSkeleton() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <div
        className="skeleton"
        style={{
          width: "100%",
          aspectRatio: "2 / 3",
          borderRadius: "var(--radius-art)",
        }}
      />
      <Skeleton height="16px" width="84%" />
      <Skeleton height="13px" width="56%" />
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div className="surface-card" style={{ padding: "18px" }}>
      <Skeleton height="12px" width="90px" style={{ marginBottom: "10px" }} />
      <Skeleton height="28px" width="60px" style={{ marginBottom: "6px" }} />
      <Skeleton height="12px" width="110px" />
    </div>
  );
}

export function TableRowSkeleton() {
  return (
    <tr style={{ borderBottom: "1px solid var(--border-subtle)" }}>
      <td style={{ padding: "12px 16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <Skeleton width="34px" height="48px" borderRadius="4px" />
          <div style={{ flex: 1 }}>
            <Skeleton height="15px" width="160px" style={{ marginBottom: "6px" }} />
            <Skeleton height="12px" width="80px" />
          </div>
        </div>
      </td>
      <td style={{ padding: "12px 14px" }}>
        <Skeleton height="20px" width="64px" />
      </td>
      <td style={{ padding: "12px 14px" }}>
        <Skeleton height="15px" width="44px" />
      </td>
      <td style={{ padding: "12px 14px" }}>
        <Skeleton height="15px" width="70px" />
      </td>
      <td style={{ padding: "12px 16px", textAlign: "right" }}>
        <Skeleton height="28px" width="28px" style={{ marginLeft: "auto" }} />
      </td>
    </tr>
  );
}
