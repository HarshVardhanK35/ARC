import { useId, useState, type ReactNode } from "react";
import { Icon } from "./shell/Icon";

// Button-based disclosure (D2): the toggle is a real button with aria-expanded and aria-controls; the region is hidden when closed.
// Controlled when `open` and `onToggle` are given, so callers can remember the state.
export function Disclosure({
  title,
  meta,
  defaultOpen = false,
  open: controlled,
  onToggle,
  children,
  className = "",
}: {
  title: ReactNode;
  meta?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}) {
  const [inner, setInner] = useState(defaultOpen);
  const open = controlled ?? inner;
  const id = useId();
  const toggle = () => (onToggle ? onToggle(!open) : setInner(!open));
  return (
    <section className={`rounded-arc-card border border-arc-border bg-arc-surface ${className}`}>
      <h2 className="m-0">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle} className="flex min-h-[52px] w-full items-center gap-3 rounded-arc-card px-4 py-3 text-left font-display text-base font-semibold text-arc-text">
          <span className="min-w-0 flex-1">{title}</span>
          {meta && <span className="text-xs font-normal text-arc-text-muted">{meta}</span>}
          <Icon name="chevR" size={14} className={`transition-transform duration-[120ms] ${open ? "rotate-90" : ""}`} />
        </button>
      </h2>
      <div id={id} hidden={!open} className="border-t border-arc-border px-4 py-4">
        {children}
      </div>
    </section>
  );
}
