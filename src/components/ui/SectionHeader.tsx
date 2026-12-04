import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionHref?: string;
  actionLabel?: string;
  rightSlot?: React.ReactNode;
}

export function SectionHeader({
  title,
  subtitle,
  actionHref,
  actionLabel,
  rightSlot,
}: SectionHeaderProps) {
  return (
    <div className="section-header">
      <div style={{ minWidth: 0 }}>
        <h2 className="section-title">{title}</h2>
        {subtitle && <p className="section-subtitle">{subtitle}</p>}
      </div>
      {rightSlot}
      {actionHref && actionLabel && (
        <Link href={actionHref} className="section-link">
          {actionLabel}
          <ArrowRight size={14} />
        </Link>
      )}
    </div>
  );
}
