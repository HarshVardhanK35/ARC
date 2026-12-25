import { useEffect, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { NavBadge } from "./NavBadge";
import { LABEL, LAUNCHER_ORDER, PRIMARY, pathFor } from "../../app/nav";
import { useAuth } from "../../context/AuthContext";
import { useFocus } from "../../context/FocusContext";
import { Logo } from "../Logo";
import { ActiveBar, tabClass } from "./DesktopBar";
import { Icon } from "./Icon";
import { Identity, ShellButton } from "./parts";

export const tileClass = ({ isActive }: { isActive: boolean }) =>
  `relative flex flex-col items-start justify-end gap-2.5 rounded-arc-card text-sm text-arc-text bg-arc-raised hover:bg-arc-hover-strong active:bg-arc-pressed ${
    isActive ? "border-2 border-arc-gold p-[13px] font-semibold [&_svg:first-child]:text-arc-gold" : "border border-arc-border-strong p-3.5 font-medium"
  }`;

export const Tick = () => <Icon name="check" strokeWidth={2.25} className="absolute right-2.5 top-2.5 text-arc-gold" />;

// Two-tier tablet header: brand + Focus + All sections, then the five daily-workflow tabs.
// The launcher state is local, so it closes by itself when the viewport changes pattern.
export function TabletBar() {
  const { logout } = useAuth();
  const { enter } = useFocus();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => setOpen(false);

  return (
    <>
      <header className="relative z-30 flex-none bg-arc-bar">
        <div className="flex h-[60px] items-center justify-between border-b border-arc-border px-4">
          <Logo />
          <div className="flex items-center gap-2">
            <ShellButton tone="focus" onClick={enter}>
              <Icon name="focus" />
              <span>Focus mode</span>
            </ShellButton>
            <ShellButton ref={toggle} open={open} onClick={() => setOpen((v) => !v)} aria-haspopup="true" aria-expanded={open}>
              <Icon name="grid" />
              <span>All sections</span>
            </ShellButton>
          </div>
        </div>
        <nav aria-label="Primary" className="flex border-b border-arc-border px-2">
          {PRIMARY.map((id) => (
            <NavLink key={id} to={pathFor(id)} className={(s) => `${tabClass(s)} h-[52px] min-w-0 flex-1 gap-2 px-1 text-sm`}>
              {({ isActive }) => (
                <>
                  <Icon name={id} />
                  <span>{LABEL[id]}</span>
                  <NavBadge id={id} />
                  {isActive && <ActiveBar />}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </header>
      {open && (
        <>
          <button type="button" aria-label="Close all sections menu" onClick={close} className="absolute inset-0 z-20 h-full w-full cursor-default bg-arc-scrim" />
          <section aria-label="All sections" className="absolute right-4 top-[68px] z-40 w-[456px] max-w-[calc(100%-2rem)] rounded-arc-panel border border-arc-border-strong bg-arc-surface p-4">
            <div className="mb-3 flex items-baseline justify-between">
              <span className="font-display text-base font-semibold">All sections</span>
              <span className="text-xs text-arc-text-muted">Power your transformation.</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {LAUNCHER_ORDER.map((id) => (
                <NavLink key={id} to={pathFor(id)} onClick={close} className={(s) => `${tileClass(s)} min-h-[92px]`}>
                  {({ isActive }) => (
                    <>
                      <Icon name={id} size={24} />
                      <span>{LABEL[id]}</span>
                      {isActive && <Tick />}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
            <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-arc-border pt-3.5">
              <Identity />
              <ShellButton onClick={() => void logout()}>
                <Icon name="logout" />
                <span>Log out</span>
              </ShellButton>
            </div>
          </section>
        </>
      )}
    </>
  );
}
