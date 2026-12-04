import React from "react";

interface ProgressIndicatorProps {
  percent: number;
  label?: string;
}

export function ProgressIndicator({ percent, label }: ProgressIndicatorProps) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div
      className="progress-track"
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || "Media progress"}
    >
      <div className="progress-fill" style={{ width: `${clamped}%` }} />
    </div>
  );
}
