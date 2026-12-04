import React from "react";

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  interactive?: boolean;
  padding?: string;
}

export function Card({
  elevated = false,
  interactive = false,
  padding = "20px",
  className = "",
  style,
  children,
  ...rest
}: CardProps) {
  const baseClass = elevated ? "surface-elevated" : "surface-card";
  const interactiveClass = interactive ? "surface-card-interactive" : "";

  return (
    <div
      className={`${baseClass} ${interactiveClass} ${className}`.trim()}
      style={{ padding, ...style }}
      {...rest}
    >
      {children}
    </div>
  );
}
