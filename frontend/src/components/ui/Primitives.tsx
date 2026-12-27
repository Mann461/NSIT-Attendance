"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Info, Loader2, X } from "lucide-react";

// --- Button ---
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "success";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  className = "",
  disabled,
  children,
  ...props
}: ButtonProps) {
  const base =
    "inline-flex items-center justify-center gap-2 font-medium rounded-[10px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]/30 disabled:opacity-55 disabled:cursor-not-allowed active:scale-[0.985]";
  const sizes = {
    sm: "text-xs px-3 py-1.5",
    md: "text-xs sm:text-sm px-4 py-2",
    lg: "text-sm px-5 py-2.5",
  }[size];
  const variants = {
    primary: "bg-[#4F46E5] hover:bg-[#4338CA] text-white shadow-sm",
    secondary: "bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#4F46E5]",
    outline: "bg-white hover:bg-[#F7F8FC] text-[#171B2C] border border-[#E8EAF1]",
    ghost: "bg-transparent hover:bg-[#EEF2FF]/60 text-[#64748B] hover:text-[#171B2C]",
    danger: "bg-[#DC5555] hover:bg-[#C64545] text-white shadow-sm",
    success: "bg-[#16A37A] hover:bg-[#128966] text-white shadow-sm",
  }[variant];

  return (
    <button
      disabled={disabled || loading}
      className={`${base} ${sizes} ${variants} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

// --- Badge ---
export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: "neutral" | "primary" | "success" | "warning" | "danger";
  children: React.ReactNode;
  className?: string;
}) {
  const map = {
    neutral: "bg-[#F1F3F9] text-[#64748B] border-[#E8EAF1]",
    primary: "bg-[#EEF2FF] text-[#4F46E5] border-[#C7D2FE]",
    success: "bg-[#ECFDF5] text-[#16A37A] border-[#A7F3D0]",
    warning: "bg-[#FFFBEB] text-[#B4761A] border-[#FDE68A]",
    danger: "bg-[#FEF2F2] text-[#DC5555] border-[#FECACA]",
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold tracking-wide whitespace-nowrap ${map} ${className}`}
    >
      {children}
    </span>
  );
}

// --- Card ---
export function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-white border border-[#E8EAF1] rounded-[14px] shadow-card ${className}`}
    >
      {children}
    </div>
  );
}

// --- StatCard ---
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "primary",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: "primary" | "success" | "warning" | "danger" | "neutral";
}) {
  const iconStyles = {
    primary: "bg-[#EEF2FF] text-[#4F46E5]",
    success: "bg-[#ECFDF5] text-[#16A37A]",
    warning: "bg-[#FFFBEB] text-[#E9A23B]",
    danger: "bg-[#FEF2F2] text-[#DC5555]",
    neutral: "bg-[#F1F3F9] text-[#64748B]",
  }[tone];

  const valColors = {
    primary: "text-[#171B2C]",
    success: "text-[#16A37A]",
    warning: "text-[#C28121]",
    danger: "text-[#DC5555]",
    neutral: "text-[#171B2C]",
  }[tone];

  return (
    <Card className="p-4 sm:p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-[#737B90]">{label}</p>
        {Icon && (
          <div
            className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${iconStyles}`}
          >
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>
      <div>
        <p
          className={`text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums leading-none ${valColors}`}
        >
          {value}
        </p>
        {hint && <p className="text-[11px] text-[#737B90] mt-1.5">{hint}</p>}
      </div>
    </Card>
  );
}

// --- Alert ---
export function Alert({
  tone = "info",
  children,
  className = "",
  onDismiss,
}: {
  tone?: "info" | "success" | "warning" | "danger";
  children: React.ReactNode;
  className?: string;
  onDismiss?: () => void;
}) {
  const styles = {
    info: "bg-[#EEF2FF] border-[#C7D2FE] text-[#312E81]",
    success: "bg-[#ECFDF5] border-[#A7F3D0] text-[#0F5D46]",
    warning: "bg-[#FFFBEB] border-[#FDE68A] text-[#8A5A11]",
    danger: "bg-[#FEF2F2] border-[#FECACA] text-[#9B2C2C]",
  }[tone];
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "danger" || tone === "warning"
      ? AlertCircle
      : Info;

  return (
    <div
      role="alert"
      className={`sa-animate-in flex items-start gap-2.5 px-3.5 py-3 rounded-[10px] border text-xs leading-relaxed ${styles} ${className}`}
    >
      <Icon className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="p-0.5 rounded opacity-70 hover:opacity-100"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

// --- Skeleton ---
export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div aria-hidden="true" className={`sa-skeleton rounded-lg ${className}`} />;
}

// --- EmptyState ---
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center flex flex-col items-center justify-center gap-2.5">
      <div className="w-11 h-11 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="text-sm font-semibold text-[#171B2C]">{title}</h3>
      <p className="text-xs text-[#737B90] max-w-sm leading-relaxed">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

// --- PasswordInput ---
interface PasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: string;
}

export function PasswordInput({
  label,
  className = "",
  id,
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-[#171B2C]">
          {label}
        </label>
      )}
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          className={`w-full px-3.5 py-2.5 pr-10 rounded-[10px] bg-white border border-[#E8EAF1] text-sm text-[#171B2C] placeholder:text-[#9CA3B5] focus:outline-none focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 transition ${className}`}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#737B90] hover:text-[#171B2C] hover:bg-[#F7F8FC] transition"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}

// --- Modal ---
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#171B2C]/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className={`sa-animate-in w-full ${maxWidth} bg-white border border-[#E8EAF1] rounded-2xl shadow-modal overflow-hidden max-h-[90vh] flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#171B2C]">{title}</h2>
            {subtitle && <p className="text-xs text-[#737B90] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg hover:bg-[#F7F8FC] text-[#737B90] hover:text-[#171B2C]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

// --- ConfirmDialog ---
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  confirmVariant = "danger",
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  confirmVariant?: "primary" | "danger" | "success";
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <p className="text-sm text-[#64748B] leading-relaxed">{message}</p>
      <div className="flex items-center justify-end gap-2.5 mt-6">
        <Button variant="outline" onClick={onCancel} disabled={loading}>
          Cancel
        </Button>
        <Button variant={confirmVariant} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export const fieldInputClass =
  "w-full px-3.5 py-2.5 rounded-[10px] bg-white border border-[#E8EAF1] text-sm text-[#171B2C] placeholder:text-[#9CA3B5] focus:outline-none focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 transition";

export const fieldSelectClass =
  "w-full px-3.5 py-2.5 rounded-[10px] bg-white border border-[#E8EAF1] text-sm text-[#171B2C] focus:outline-none focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 transition";
