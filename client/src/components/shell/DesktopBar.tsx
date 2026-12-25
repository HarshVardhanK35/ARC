import { Fragment, useEffect, useRef, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { NavBadge } from "./NavBadge";
import { DESKTOP_ORDER, DIVIDER_AFTER, LABEL, pathFor } from "../../app/nav";
import { useAuth } from "../../context/AuthContext";
import { useFocus } from "../../context/FocusContext";
import { Logo } from "../Logo";
import { Icon } from "./Icon";
import { Avatar, ShellButton } from "./parts";

export const tabClass = ({ isActive }: { isActive: boolean }) =>
  `relative flex items-center justify-center whitespace-nowrap font-medium hover:bg-arc-hover hover:text-arc-text active:bg-arc-pressed focus-visible:outline-offset-[-3px] ${
    isActive ? "text-white [&_svg]:text-arc-gold" : "text-arc-text-nav"
  }`;

export const ActiveBar = () => <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-[3px] bg-arc-gold" />;

const menuItem = "flex min-h-11 w-full items-center gap-2.5 rounded-arc-control px-3 text-left text-sm font-medium text-arc-text hover:bg-arc-hover active:bg-arc-pressed";

export function DesktopBar() {
  const { user, logout } = useAuth();
  const { enter } = useFocus();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  return (
    <header className="relative z-10 flex h-[60px] flex-none items-center gap-5 border-b border-arc-border bg-arc-bar px-5">
      <div className="flex-none">
        <Logo />
      </div>
      <nav aria-label="Primary" className="flex h-[60px] min-w-0 flex-1 items-center">
        {DESKTOP_ORDER.map((id) => (
          <Fragment key={id}>
            <NavLink to={pathFor(id)} className={(s) => `${tabClass(s)} h-[60px] gap-1.5 px-2.5 text-[13px]`}>
              {({ isActive }) => (
                <>
                  <Icon name={id} />
                  <span>{LABEL[id]}</span>
                  <NavBadge id={id} />
                  {isActive && <ActiveBar />}
                </>
              )}
            </NavLink>
            {DIVIDER_AFTER.has(id) && <span aria-hidden="true" className="mx-1 h-5 w-px bg-arc-border-strong" />}
          </Fragment>
        ))}
      </nav>
      <div className="flex flex-none items-center gap-2.5">
        <ShellButton tone="focus" onClick={enter}>
          <Icon name="focus" />
          <span>Focus mode</span>
        </ShellButton>
        <div ref={wrap} className="relative">
          <ShellButton ref={toggle} open={open} onClick={() => setOpen((v) => !v)} aria-haspopup="true" aria-expanded={open} aria-label={`Account menu: ${user?.email ?? ""}`} className="gap-1.5 !pl-1.5 !pr-2.5">
            <Avatar size={32} />
            <Icon name="chevD" size={16} />
          </ShellButton>
          {open && (
            <div role="group" aria-label="Account" className="absolute right-0 top-[52px] w-[264px] rounded-xl border border-arc-border-strong bg-arc-raised p-2">
              <div className="mb-1.5 flex items-center gap-2.5 border-b border-arc-border px-2 pb-3 pt-2">
                <Avatar size={36} />
                <span className="min-w-0 truncate text-sm font-semibold">{user?.email}</span>
              </div>
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  setOpen(false);
                  navigate(pathFor("settings"));
                }}
              >
                <Icon name="settings" />
                <span>Account settings</span>
              </button>
              <button type="button" className={menuItem} onClick={() => void logout()}>
                <Icon name="logout" />
                <span>Log out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
