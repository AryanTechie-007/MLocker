"use client";

import React from "react";

interface BrandMarkProps {
  size?: number;
  className?: string;
  accentColor?: string;
  bgColor?: string;
}

/**
 * Original architectural octagonal archival mark for MLocker.
 * Uses the active theme's obsidian slate, parchment ivory, and accent palette.
 */
export function BrandMark({
  size = 26,
  className,
  accentColor,
  bgColor,
}: BrandMarkProps) {
  const accent = accentColor ?? "var(--accent, #C9A66B)";
  const bg = bgColor ?? "var(--bg-sidebar, #141617)";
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
      <path
        d="M70 16H186L240 70V186L186 240H70L16 186V70L70 16Z"
        fill={bg}
        stroke={accent}
        strokeWidth="14"
        strokeLinejoin="miter"
      />
      <path
        d="M68 182V74H97L125 115L108 140L95 121V182H68Z"
        fill="var(--text-main, #EAE7DF)"
      />
      <path
        d="M188 110V182H161V149L188 110Z"
        fill="var(--text-main, #EAE7DF)"
      />
      <path
        d="M159 74H188V98L128 182L108 152L159 74Z"
        fill={accent}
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
