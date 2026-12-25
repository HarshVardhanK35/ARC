import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { NavBadge } from "./NavBadge";
import { LABEL, PRIMARY, SECONDARY, navIdFor, pathFor } from "../../app/nav";
import { useAuth } from "../../context/AuthContext";
import { useFocus } from "../../context/FocusContext";
import { Logo } from "../Logo";
import { Icon } from "./Icon";
import { IconButton, Identity, ShellButton } from "./parts";
import { Tick, tileClass } from "./TabletBar";

// Top bar plus the full-screen menu sheet. Sheet state is local, so it closes when the viewport changes pattern.
export function MobileTopBar() {
  const { enter } = useFocus();
  const { logout } = useAuth();
  const { pathname } = useLocation();
  const id = navIdFor(pathname);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };

  useEffect(() => {
    if (open) sheet.current?.querySelector<HTMLElement>("button,a")?.focus();
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return close();
    if (e.key !== "Tab" || !sheet.current) return;
    const items = Array.from(sheet.current.querySelectorAll<HTMLElement>("button,a"));
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <header className="flex min-h-14 flex-none items-center justify-between border-b border-arc-border bg-arc-bar pb-0 pl-1 pr-2 pt-[env(safe-area-inset-top,0px)]">
        <div className="flex h-14 min-w-0 items-center gap-1.5">
          <IconButton ref={opener} onClick={() => setOpen(true)} aria-label="Open menu" aria-haspopup="dialog" aria-expanded={open}>
            <Icon name="menu" size={24} />
          </IconButton>
          <span className="whitespace-nowrap font-display font-semibold" style={{ fontSize: 19 }}>
            {id ? LABEL[id] : "ARC"}
          </span>
        </div>
        <IconButton tone="focus" onClick={enter} aria-label="Enter focus mode" title="Focus mode">
          <Icon name="focus" size={22} />
        </IconButton>
      </header>
      {open && (
        <div ref={sheet} role="dialog" aria-modal="true" aria-label="Menu" onKeyDown={onKeyDown} className="absolute inset-0 z-20 flex flex-col bg-arc-ground">
          <div className="flex min-h-14 flex-none items-center gap-1.5 border-b border-arc-border bg-arc-bar pl-1 pr-2 pt-[env(safe-area-inset-top,0px)]">
            <IconButton onClick={close} aria-label="Close menu">
              <Icon name="close" size={24} />
            </IconButton>
            <Logo size={36} wordmarkSize={19} />
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-5 pt-6">
            <p className="mb-5 text-[13px] text-arc-text-muted">Power your transformation.</p>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-arc-text-muted">More destinations</h2>
            <div className="grid grid-cols-2 gap-3">
              {SECONDARY.map((s) => (
                <NavLink key={s} to={pathFor(s)} onClick={close} className={(st) => `${tileClass(st)} min-h-[104px]`}>
                  {({ isActive }) => (
                    <>
                      <Icon name={s} size={26} />
                      <span>{LABEL[s]}</span>
                      {isActive && <Tick />}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
          <div className="flex flex-none flex-col gap-3 border-t border-arc-border bg-arc-bar px-5 pb-[calc(env(safe-area-inset-bottom,0px)+16px)] pt-4">
            <Identity avatar={40} />
            <ShellButton onClick={() => void logout()} className="min-h-12 w-full">
              <Icon name="logout" />
              <span>Log out</span>
            </ShellButton>
          </div>
        </div>
      )}
    </>
  );
}

export function MobileBottomNav() {
  return (
    <nav aria-label="Primary" className="flex flex-none border-t border-arc-border bg-arc-bar px-1 pb-[calc(env(safe-area-inset-bottom,0px)+6px)]">
      {PRIMARY.map((id) => (
        <NavLink
          key={id}
          to={pathFor(id)}
          className={({ isActive }) =>
            `flex min-h-[60px] flex-1 flex-col items-center justify-start gap-1 pb-1.5 pt-2 text-center text-[11px] leading-[1.2] focus-visible:outline-offset-[-3px] ${
              isActive ? "font-semibold text-white" : "font-medium text-arc-text-nav hover:text-arc-text"
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className={`flex h-8 w-14 items-center justify-center rounded-2xl ${isActive ? "bg-arc-gold-tint text-arc-gold shadow-[inset_0_0_0_1.5px_var(--arc-gold)]" : "active:bg-arc-pressed"}`}>
                <Icon name={id} size={22} />
              </span>
              <span className="inline-flex items-center gap-1">
                {LABEL[id]}
                <NavBadge id={id} />
              </span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
