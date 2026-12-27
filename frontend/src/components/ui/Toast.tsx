"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

type ToastKind = "success" | "error" | "info" | "warning";

interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  description?: string;
}

interface ToastContextValue {
  pushToast: (kind: ToastKind, title: string, description?: string) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (kind: ToastKind, title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [...prev.slice(-4), { id, kind, title, description }]);
      setTimeout(() => remove(id), kind === "error" ? 5500 : 3800);
    },
    [remove]
  );

  const value: ToastContextValue = {
    pushToast,
    success: (t, d) => pushToast("success", t, d),
    error: (t, d) => pushToast("error", t, d),
    info: (t, d) => pushToast("info", t, d),
    warning: (t, d) => pushToast("warning", t, d),
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2.5 w-[min(360px,calc(100vw-2rem))] pointer-events-none"
      >
        {items.map((item) => {
          const styles = {
            success: "bg-white border-[#A7F3D0] text-[#171B2C]",
            error: "bg-white border-[#FECACA] text-[#171B2C]",
            warning: "bg-white border-[#FDE68A] text-[#171B2C]",
            info: "bg-white border-[#C7D2FE] text-[#171B2C]",
          }[item.kind];

          const Icon =
            item.kind === "success"
              ? CheckCircle2
              : item.kind === "error" || item.kind === "warning"
              ? AlertCircle
              : Info;
          const iconColor = {
            success: "text-[#16A37A]",
            error: "text-[#DC5555]",
            warning: "text-[#E9A23B]",
            info: "text-[#4F46E5]",
          }[item.kind];

          return (
            <div
              key={item.id}
              role="status"
              className={`pointer-events-auto sa-animate-in flex items-start gap-3 p-3.5 rounded-xl border shadow-modal ${styles}`}
            >
              <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#171B2C]">{item.title}</p>
                {item.description && (
                  <p className="text-xs text-[#737B90] mt-0.5 leading-relaxed">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => remove(item.id)}
                aria-label="Dismiss notification"
                className="p-0.5 rounded hover:bg-[#F7F8FC] text-[#737B90]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      pushToast: () => {},
      success: () => {},
      error: () => {},
      info: () => {},
      warning: () => {},
    };
  }
  return ctx;
}
