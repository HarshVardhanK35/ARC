import type { ComponentProps, ReactNode } from "react";
import { Icon } from "./Icon";
import { useAuth } from "../../context/AuthContext";
import { useFocus } from "../../context/FocusContext";
import type { Breakpoint } from "../../hooks/useBreakpoint";

const btnBase =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-arc-button border bg-arc-raised px-3.5 text-sm font-medium text-arc-text hover:bg-arc-hover-strong active:bg-arc-pressed";

type Tone = "default" | "focus";

// Shell button. tone="focus" is the cyan focus-mode control; open marks a menu toggle that is currently open (gold border).
export function ShellButton({ tone = "default", open = false, className = "", ...rest }: { tone?: Tone; open?: boolean } & ComponentProps<"button">) {
  const border = open ? "border-arc-gold" : tone === "focus" ? "border-arc-cyan-line [&_svg:first-child]:text-arc-cyan" : "border-arc-border-strong";
  return <button type="button" className={`${btnBase} ${border} ${className}`} {...rest} />;
}

export function IconButton({ tone = "default", className = "", ...rest }: { tone?: Tone } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={`inline-flex size-12 items-center justify-center rounded-arc-button hover:bg-arc-hover active:bg-arc-pressed ${tone === "focus" ? "text-arc-cyan" : "text-arc-text-nav hover:text-arc-text"} ${className}`}
      {...rest}
    />
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <span aria-hidden="true" className="rounded border border-arc-border-strong px-1.5 py-0.5 text-[11px] text-arc-text-muted">{children}</span>;
}

// Initials from the signed-in email. ARC has no display name or role, so none is invented.
export const initialsOf = (email: string) => (email.split("@")[0].replace(/[^a-z0-9]/gi, "").slice(0, 2) || "?").toUpperCase();

export function Avatar({ size = 36 }: { size?: number }) {
  const { user } = useAuth();
  return (
    <span aria-hidden="true" style={{ width: size, height: size }} className="flex flex-none items-center justify-center rounded-full border border-arc-border-strong bg-arc-raised text-xs font-semibold text-arc-text">
      {initialsOf(user?.email ?? "")}
    </span>
  );
}

export function Identity({ avatar = 36 }: { avatar?: number }) {
  const { user } = useAuth();
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar size={avatar} />
      <span className="truncate text-sm font-semibold">{user?.email}</span>
    </span>
  );
}

// Replaces all navigation while focus mode is on. The exit button is always visible and focusable; Esc also exits (FocusContext).
export function FocusBar({ bp }: { bp: Breakpoint }) {
  const { exit } = useFocus();
  const height = bp === "desktop" ? "min-h-[52px]" : "min-h-14";
  const pad = bp === "desktop" ? "px-5" : bp === "tablet" ? "px-4" : "pl-4 pr-2";
  return (
    <header className={`flex flex-none items-center justify-between border-b border-arc-cyan-line bg-arc-bar pt-[env(safe-area-inset-top,0px)] ${height} ${pad}`}>
      <div className="flex items-center gap-3">
        <Icon name="focus" className="text-arc-cyan" />
        <span className="text-[13px] font-semibold">Focus mode</span>
        {bp === "desktop" && <span className="text-[13px] text-arc-text-muted">Navigation hidden</span>}
      </div>
      <ShellButton tone="focus" onClick={exit} aria-keyshortcuts="Escape" className={bp === "desktop" ? "min-h-10" : ""}>
        <Icon name="close" />
        <span>{bp === "mobile" ? "Exit" : "Exit focus mode"}</span>
        {bp === "desktop" && <Kbd>Esc</Kbd>}
      </ShellButton>
    </header>
  );
}
