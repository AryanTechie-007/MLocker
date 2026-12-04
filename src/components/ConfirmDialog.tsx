"use client";

import React from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  confirmVariant?: "danger" | "primary";
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  confirmVariant = "danger",
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onCancel}
      title={title}
      maxWidth="420px"
      role="alertdialog"
      disableClose={loading}
      hideHeader
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "14px" }}>
        <div
          style={{
            width: "38px",
            height: "38px",
            borderRadius: "var(--radius-control)",
            background:
              confirmVariant === "danger"
                ? "var(--status-dropped-bg)"
                : "var(--accent-soft)",
            border: `1px solid ${
              confirmVariant === "danger"
                ? "var(--status-dropped-border)"
                : "var(--accent-border)"
            }`,
            color:
              confirmVariant === "danger"
                ? "var(--status-dropped)"
                : "var(--accent)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <AlertTriangle size={18} />
        </div>
        <div style={{ minWidth: 0 }}>
          <h3
            style={{
              fontSize: "1.05rem",
              fontWeight: 600,
              color: "var(--text-main)",
              marginBottom: "6px",
            }}
          >
            {title}
          </h3>
          <p
            style={{
              color: "var(--text-secondary)",
              fontSize: "0.875rem",
              lineHeight: 1.5,
            }}
          >
            {message}
          </p>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          gap: "10px",
          marginTop: "22px",
        }}
      >
        <button
          type="button"
          onClick={onCancel}
          disabled={loading}
          className="btn-secondary btn-sm"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={confirmVariant === "danger" ? "btn-danger btn-sm" : "btn-primary btn-sm"}
        >
          {loading && <Loader2 size={14} className="spinner" />}
          {confirmText}
        </button>
      </div>
    </Dialog>
  );
}
