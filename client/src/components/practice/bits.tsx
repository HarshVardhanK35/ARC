import type { ReactNode } from "react";
import { Icon } from "../shell/Icon";
import type { ExerciseStatus } from "../../lib/practice";
import { statusLabel } from "../../lib/format";

// Status is never colour alone: shape plus text (outline = not started, half = in progress, filled check = completed).
export function StatusGlyph({ status, size = 22 }: { status: ExerciseStatus; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" className={`flex-none ${status === "not_started" ? "text-arc-text-muted" : "text-arc-text"}`}>
      <circle cx="12" cy="12" r="9" />
      {status === "in_progress" && <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />}
      {status === "completed" && (
        <>
          <circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" />
          <path d="M8 12.5l3 3 5-6" stroke="var(--arc-ground)" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

export const StatusText = ({ status }: { status: ExerciseStatus }) => <span>{statusLabel(status)}</span>;

export const badgeClass = "inline-flex h-[22px] items-center gap-1.5 rounded-arc-control border border-arc-border-strong px-2 text-xs text-arc-text-nav";

export const Badge = ({ children, icon }: { children: ReactNode; icon?: Parameters<typeof Icon>[0]["name"] }) => (
  <span className={badgeClass}>
    {icon && <Icon name={icon} size={13} />}
    {children}
  </span>
);

export const btn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-arc-button border border-arc-border-strong bg-arc-raised px-4 text-sm font-medium text-arc-text hover:bg-arc-hover-strong active:bg-arc-pressed disabled:cursor-not-allowed disabled:opacity-50 desktop:min-h-10";
export const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-arc-button bg-arc-gold px-4 text-sm font-semibold text-arc-ground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 desktop:min-h-10";
// Inline Retry next to an error message (UI-08): a compact outlined button with the retry icon, set apart from the text.
export function InlineRetry({ onClick, disabled, label = "Retry" }: { onClick: () => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-11 flex-none items-center gap-1.5 rounded-arc-control border border-arc-border-strong bg-arc-raised px-3 text-xs font-medium text-arc-text hover:bg-arc-hover-strong active:bg-arc-pressed disabled:cursor-not-allowed disabled:opacity-50 desktop:min-h-8"
    >
      <Icon name="retry" size={13} />
      {label}
    </button>
  );
}

// Native select with its own chevron: the browser arrow is hidden and a padded chevron sits inside the right edge.
export function SelectBox({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <span className={`relative block ${className}`}>
      {children}
      <Icon name="chevD" size={16} className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-arc-text-muted" />
    </span>
  );
}
export const selectClass = "appearance-none pr-10";

// Phase 4 shared pieces: plain progress bar (no chart), state chip (icon + word, never colour alone) and tag (dashed = optional or update).
export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-[3px] bg-arc-border-strong" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className="h-full bg-arc-text" style={{ width: `${value}%` }} />
    </div>
  );
}

export function Tag({ children, dashed, icon }: { children: ReactNode; dashed?: boolean; icon?: Parameters<typeof Icon>[0]["name"] }) {
  return (
    <span className={`inline-flex h-[22px] items-center gap-1.5 rounded-arc-control border px-2 text-xs text-arc-text-nav ${dashed ? "border-dashed border-arc-border-strong" : "border-arc-border-strong"}`}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </span>
  );
}

export const MilestoneTag = ({ milestone }: { milestone?: string }) =>
  milestone === "jr" ? <Tag icon="jr">Job Readiness</Tag> : milestone === "extended" ? <Tag dashed>Extended learning</Tag> : null;

export const linkClass = "text-arc-text underline decoration-arc-text-muted underline-offset-2 hover:text-arc-gold";
