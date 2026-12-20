import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Flag, Sparkles, X } from 'lucide-react';
import { apiJson } from '../lib/firebase.ts';

export const SUBJECT_COLORS = [
  { hex: '#FF8066', label: 'Coral' },
  { hex: '#FFD978', label: 'Butter' },
  { hex: '#BCE5CC', label: 'Mint' },
  { hex: '#F5D4C4', label: 'Peach' },
  { hex: '#D4A373', label: 'Sand' },
  { hex: '#8EB8A5', label: 'Sage' },
  { hex: '#F29E63', label: 'Apricot' },
  { hex: '#7D8C84', label: 'Moss' },
];

export function formatMinutes(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysUntil(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatReadableDate(iso: string | null): string {
  if (!iso) return 'No date';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: y !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

/** Crisp geometric brand mark matching the editorial book/bookmark motif */
export function BrandMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="4" width="14" height="20" rx="3" fill="#30332F" />
      <rect x="11" y="4" width="14" height="20" rx="3" fill="#FF8066" />
      <path d="M18 4v9l2.5-2 2.5 2V4h-5z" fill="#FFD978" />
    </svg>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#30332F]/14">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E8654B] mb-1.5">
            {eyebrow}
          </p>
        )}
        <h2 className="font-display text-3xl sm:text-[2.35rem] font-semibold tracking-[-0.025em] text-[#30332F] leading-[1.06] text-balance">
          {title}
        </h2>
        {description && (
          <p className="text-sm text-[#6E706A] mt-1.5 max-w-2xl leading-relaxed">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function LoadingSkeleton() {
  return (
    <div className="space-y-6 view-enter" aria-label="Loading workspace">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#30332F]/10">
        <div className="space-y-2">
          <div className="skeleton h-3 w-32 rounded" />
          <div className="skeleton h-9 w-72 rounded-md" />
          <div className="skeleton h-4 w-96 max-w-full rounded" />
        </div>
        <div className="skeleton h-10 w-36 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 skeleton h-64 rounded-xl" />
        <div className="lg:col-span-4 skeleton h-64 rounded-xl" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="skeleton h-40 rounded-xl" />
        <div className="skeleton h-40 rounded-xl" />
        <div className="skeleton h-40 rounded-xl" />
      </div>
    </div>
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'dark' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]';
  const sizes = {
    sm: 'text-xs px-3.5 py-1.5 min-h-[34px]',
    md: 'text-sm px-4 py-2 min-h-[40px]',
    lg: 'text-sm px-6 py-3 min-h-[46px]',
  };
  const variants = {
    primary: 'bg-[#FF8066] text-white hover:bg-[#E8654B]',
    dark: 'bg-[#30332F] text-[#FAF9F5] hover:bg-[#1E201D]',
    secondary:
      'bg-white text-[#30332F] border border-[#30332F]/14 hover:bg-[#F3F0E8] hover:border-[#30332F]/22',
    ghost: 'text-[#30332F]/75 hover:text-[#30332F] hover:bg-[#30332F]/6',
    danger: 'bg-[#DC2626]/10 text-[#B91C1C] hover:bg-[#DC2626]/16 border border-[#DC2626]/20',
  };
  return <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props} />;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#30332F]/35 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`modal-enter w-full ${maxWidth} max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-[#30332F]/12 shadow-xl p-6`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between gap-4 mb-5 pb-3 border-b border-[#30332F]/8">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#30332F] tracking-tight">{title}</h3>
            {subtitle && <p className="text-xs text-[#6E706A] mt-1">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-[#6E706A] hover:text-[#30332F] hover:bg-[#F3F0E8] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Delete',
  onConfirm,
  onCancel,
  loading,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <p className="text-sm text-[#6E706A] leading-relaxed mb-6">{message}</p>
      <div className="flex items-center justify-end gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={loading}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={loading}>
          {loading ? 'Working...' : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 bg-[#F3F0E8]/60 rounded-xl border border-[#30332F]/10">
      <div className="w-11 h-11 rounded-lg bg-white border border-[#30332F]/10 flex items-center justify-center text-[#FF8066] mb-4">
        {icon}
      </div>
      <h3 className="font-display text-xl font-semibold text-[#30332F] mb-1.5 tracking-tight">{title}</h3>
      <p className="text-sm text-[#6E706A] max-w-sm leading-relaxed mb-6">{description}</p>
      {action}
    </div>
  );
}

export function AiBadge({ edited, reported }: { edited?: boolean; reported?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-[#6E706A] font-medium">
      <Sparkles className="w-3 h-3 text-[#FF8066]" />
      <span>AI-generated</span>
      {edited && (
        <>
          <span aria-hidden="true">·</span>
          <span>Edited</span>
        </>
      )}
      {reported && (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-[#B91C1C]">Reported — review manually</span>
        </>
      )}
    </span>
  );
}

export function ReportAiModal({
  target,
  onClose,
  onReported,
}: {
  target: {
    targetType: 'message' | 'note_summary' | 'flashcard' | 'quiz_question' | 'timetable';
    targetId: string;
    originalExcerpt: string;
  } | null;
  onClose: () => void;
  onReported: () => void;
}) {
  const [reason, setReason] = useState<'factually_wrong' | 'incomplete' | 'wrong_source' | 'formatting' | 'other'>('factually_wrong');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!target) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr(null);
    try {
      await apiJson('/api/ai/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: target.targetType,
          targetId: target.targetId,
          reason,
          details: details.trim() || undefined,
          originalExcerpt: target.originalExcerpt.slice(0, 900),
        }),
      });
      setDetails('');
      onReported();
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to save report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={Boolean(target)} onClose={onClose} title="Report an incorrect AI answer" subtitle="Flag this response so you know to double-check it during revision." maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[#30332F]/80 mb-1.5">What went wrong?</label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value as typeof reason)}
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          >
            <option value="factually_wrong">Factually incorrect</option>
            <option value="incomplete">Missing key information</option>
            <option value="wrong_source">Misread my study material</option>
            <option value="formatting">Formatting or clarity issue</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#30332F]/80 mb-1.5">Notes (optional)</label>
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            rows={3}
            placeholder="Describe what looked inaccurate..."
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
        </div>
        {err && <p className="text-xs text-[#B91C1C]">{err}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            <Flag className="w-3.5 h-3.5" />
            {submitting ? 'Sending...' : 'Submit report'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function SafeImg({
  src,
  alt,
  className = '',
  fallbackLabel,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#F3F0E8] text-[#6E706A] text-sm font-medium p-6 ${className}`}
      >
        <span>{fallbackLabel}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-20 lg:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`modal-enter pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-sm bg-[#30332F] text-[#FAF9F5] ${
            t.kind === 'error' ? 'border-[#FF8066]/60' : 'border-[#30332F]'
          }`}
        >
          {t.kind === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#FF8066]" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#BCE5CC]" />
          )}
          <span className="flex-1 leading-snug text-xs sm:text-sm">{t.text}</span>
          <button
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
            className="text-[#FAF9F5]/55 hover:text-[#FAF9F5]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
