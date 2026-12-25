import { useEffect, useId, useRef, type ReactNode } from "react";
import { btn, btnPrimary } from "./practice/bits";

// Accessible confirmation (alertdialog): focus starts on Cancel, Tab stays inside, Esc cancels, focus returns to the trigger.
// Shared by clearing a conversation and by undoing a lesson or an assessment.
export function ConfirmDialog({ title, children, confirmLabel, onCancel, onConfirm, busy = false, confirmDisabled = false }: { title: string; children: ReactNode; confirmLabel: string; onCancel: () => void; onConfirm: () => void; busy?: boolean; confirmDisabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    cancel.current?.focus();
    return () => prev?.focus?.();
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCancel();
    } else if (e.key === "Tab") {
      const els = ref.current?.querySelectorAll<HTMLElement>("button:not([disabled])");
      if (!els || els.length === 0) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-arc-scrim p-4" onKeyDown={onKey}>
      <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-[420px] rounded-arc-panel border border-arc-border-strong bg-arc-surface p-5">
        <h2 id={titleId} className="font-display text-lg font-semibold">
          {title}
        </h2>
        <div className="mt-2 text-sm text-arc-text-muted">{children}</div>
        <div className="mt-5 flex justify-end gap-3">
          <button ref={cancel} type="button" className={btn} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={onConfirm} disabled={busy || confirmDisabled}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
