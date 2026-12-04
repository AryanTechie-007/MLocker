"use client";

import React from "react";
import { Search, X } from "lucide-react";

interface SearchInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  rightSlot?: React.ReactNode;
}

export function SearchInput({
  value,
  onChange,
  onClear,
  rightSlot,
  placeholder = "Search...",
  style,
  className = "",
  ...rest
}: SearchInputProps) {
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", width: "100%" }}>
      <Search
        size={15}
        style={{
          position: "absolute",
          left: "12px",
          color: "var(--text-muted)",
          pointerEvents: "none",
        }}
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`input-control ${className}`.trim()}
        style={{
          paddingLeft: "36px",
          paddingRight: rightSlot ? "128px" : value ? "34px" : "12px",
          ...style,
        }}
        {...rest}
      />
      {value && !rightSlot && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            onClear?.();
          }}
          aria-label="Clear search"
          style={{
            position: "absolute",
            right: "8px",
            background: "transparent",
            border: "none",
            color: "var(--text-muted)",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "4px",
            borderRadius: "4px",
          }}
        >
          <X size={14} />
        </button>
      )}
      {rightSlot && (
        <div
          style={{
            position: "absolute",
            right: "8px",
            display: "flex",
            alignItems: "center",
            gap: "6px",
          }}
        >
          {rightSlot}
        </div>
      )}
    </div>
  );
}
