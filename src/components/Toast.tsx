"use client";

import React, { createContext, useContext, useState, useCallback } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

export type ToastType = "success" | "error" | "info";

export interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = "success") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      setToasts((prev) => [...prev, { id, message, type }]);

      setTimeout(() => {
        removeToast(id);
      }, 3500);
    },
    [removeToast]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="toast-container"
      >
        {toasts.map((toast) => {
          let borderColor = "var(--divider)";
          let iconColor = "var(--accent)";
          let Icon = Info;

          if (toast.type === "success") {
            borderColor = "var(--status-completed-border)";
            iconColor = "var(--status-completed)";
            Icon = CheckCircle2;
          } else if (toast.type === "error") {
            borderColor = "var(--status-dropped-border)";
            iconColor = "var(--status-dropped)";
            Icon = AlertCircle;
          }

          return (
            <div
              key={toast.id}
              className="toast-enter"
              style={{
                pointerEvents: "auto",
                padding: "12px 14px",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                borderRadius: "var(--radius-card)",
                background: "var(--bg-elevated)",
                border: `1px solid ${borderColor}`,
                boxShadow: "var(--shadow-popover)",
              }}
            >
              <Icon size={16} color={iconColor} style={{ flexShrink: 0 }} />
              <p
                style={{
                  margin: 0,
                  fontSize: "0.85rem",
                  color: "var(--text-main)",
                  fontWeight: 500,
                  flex: 1,
                  lineHeight: 1.4,
                }}
              >
                {toast.message}
              </p>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                aria-label="Dismiss notification"
                style={{
                  background: "none",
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
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
