"use client";

import React, { useEffect, useId } from "react";
import { X } from "lucide-react";

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  maxWidth?: string;
  role?: "dialog" | "alertdialog";
  disableClose?: boolean;
  hideHeader?: boolean;
  children: React.ReactNode;
}

export function Dialog({
  isOpen,
  onClose,
  title,
  subtitle,
  maxWidth = "520px",
  role = "dialog",
  disableClose = false,
  hideHeader = false,
  children,
}: DialogProps) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !disableClose) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, disableClose, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="dialog-backdrop"
      onClick={() => {
        if (!disableClose) onClose();
      }}
    >
      <div
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        className="dialog-panel"
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        {!hideHeader && (
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "16px",
              marginBottom: "18px",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <h2
                id={titleId}
                style={{
                  fontSize: "1.125rem",
                  fontWeight: 700,
                  color: "var(--text-main)",
                  lineHeight: 1.3,
                }}
              >
                {title}
              </h2>
              {subtitle && (
                <p
                  style={{
                    fontSize: "0.8125rem",
                    color: "var(--text-secondary)",
                    marginTop: "4px",
                  }}
                >
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                if (!disableClose) onClose();
              }}
              disabled={disableClose}
              className="btn-icon"
              aria-label="Close dialog"
              style={{ width: "32px", height: "32px", flexShrink: 0 }}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
