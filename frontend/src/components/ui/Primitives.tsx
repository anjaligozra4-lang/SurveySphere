import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';
import type { ReactNode } from 'react';

export function MotionPage({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
      className={`min-w-0 max-w-full ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function MetricCard({
  label,
  value,
  sub,
  icon,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon?: ReactNode;
  tone?: 'default' | 'teal' | 'amber' | 'coral' | 'violet';
}) {
  const accentColor =
    tone === 'amber'
      ? 'var(--ss-amber)'
      : tone === 'coral'
        ? 'var(--ss-coral)'
        : tone === 'violet'
          ? 'var(--ss-violet)'
          : 'var(--ss-accent)';

  return (
    <div className="ss-glass rounded-2xl p-5 transition-all duration-200 hover:border-[var(--ss-border-strong)] min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ss-text-muted)]">
          {label}
        </span>
        {icon && (
          <span
            className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--ss-accent-soft)',
              color: accentColor,
            }}
          >
            {icon}
          </span>
        )}
      </div>
      <p className="mt-3 font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--ss-text-primary)] truncate">
        {value}
      </p>
      {sub && <p className="mt-1 text-xs text-[var(--ss-text-muted)] truncate">{sub}</p>}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  live: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  approved: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  published: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  stale: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
  in_progress: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
  correction_requested: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
  offline: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  last_known: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  stopped: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  draft: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  unavailable: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  permission_denied: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  rejected: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  task_completed: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
};

export function StatusPill({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const style =
    STATUS_STYLES[status] ??
    'bg-[var(--ss-accent-soft)] text-[var(--ss-text-primary)] border-[var(--ss-border)]';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize whitespace-nowrap ${style}`}
    >
      {status === 'live' && (
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
      )}
      {label ?? status.replace(/_/g, ' ')}
    </span>
  );
}

export function SkeletonBlock({ className = 'h-24 w-full' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-2xl bg-[var(--ss-border)]/70 ${className}`}
      aria-hidden="true"
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="ss-glass rounded-2xl p-8 text-center space-y-2.5">
      {icon && (
        <div className="mx-auto h-10 w-10 rounded-xl bg-[var(--ss-accent-soft)] text-[var(--ss-accent)] flex items-center justify-center">
          {icon}
        </div>
      )}
      <h3 className="font-display font-bold text-sm">{title}</h3>
      <p className="text-xs text-[var(--ss-text-muted)] max-w-md mx-auto">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-[#E06E5B]/45 bg-[#E06E5B]/15 text-[var(--ss-text-primary)] px-4 py-3 text-xs font-medium flex items-center gap-2.5"
    >
      <AlertTriangle className="h-4 w-4 text-[#E06E5B] shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.16 }}
            onClick={onCancel}
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
          />
          <motion.div
            initial={reduced ? false : { opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
            className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--ss-border-strong)] bg-[var(--ss-bg-surface-solid)] text-[var(--ss-text-primary)] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="confirm-dialog-title" className="font-display text-lg font-bold">
                {title}
              </h3>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Close dialog"
                className="p-1 rounded-lg hover:bg-[var(--ss-border)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm text-[var(--ss-text-muted)] leading-relaxed">{description}</p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-[var(--ss-border-strong)] px-4 py-2 text-xs font-semibold hover:bg-[var(--ss-border)]/40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={onConfirm}
                className={`rounded-lg px-4 py-2 text-xs font-bold transition-opacity disabled:opacity-50 ${
                  destructive
                    ? 'bg-[#E06E5B] text-white'
                    : 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
                }`}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
