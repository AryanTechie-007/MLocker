import React from "react";

interface MediaGridProps {
  children: React.ReactNode;
  className?: string;
}

export function MediaGrid({ children, className = "" }: MediaGridProps) {
  return <div className={`media-grid ${className}`.trim()}>{children}</div>;
}
