import React from "react";

interface MediaShelfProps {
  children: React.ReactNode;
  className?: string;
}

export function MediaShelf({ children, className = "" }: MediaShelfProps) {
  return <div className={`media-shelf ${className}`.trim()}>{children}</div>;
}
