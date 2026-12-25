"use client";

import React from "react";

interface BrandMarkProps {
  size?: number;
  className?: string;
  accentColor?: string;
  bgColor?: string;
}

/**
 * Bookmark M archival mark for MLocker v2.0.
 * Dynamically adapts its ribbon and cutout color to the active theme palette.
 */
export function BrandMark({
  size = 26,
  className,
  accentColor = "var(--accent, #C9A66B)",
  bgColor = "var(--bg-sidebar, #1D1B18)",
}: BrandMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ display: "block", flexShrink: 0 }}
    >
      <rect x="8" y="8" width="240" height="240" rx="56" fill={bgColor} />
      <path d="M68 42H188V214L128 172L68 214V42Z" fill={accentColor} />
      <path
        d="M85 150V66H106L128 106L150 66H171V150H150V102L128 139L106 102V150H85Z"
        fill={bgColor}
      />
    </svg>
  );
}

interface BrandWordmarkProps {
  iconSize?: number;
  showText?: boolean;
  fontSize?: string;
  gap?: string;
}

export function BrandWordmark({
  iconSize = 26,
  showText = true,
  fontSize = "1.125rem",
  gap = "9px",
}: BrandWordmarkProps) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap,
      }}
    >
      <BrandMark size={iconSize} />
      {showText && (
        <span
          style={{
            fontFamily: "var(--font-heading)",
            fontSize,
            fontWeight: 700,
            letterSpacing: "-0.02em",
            color: "var(--text-main)",
            lineHeight: 1,
          }}
        >
          MLocker
        </span>
      )}
    </span>
  );
}
