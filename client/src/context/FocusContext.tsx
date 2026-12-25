import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

interface FocusValue {
  focus: boolean;
  enter: () => void;
  exit: () => void;
}

const FocusContext = createContext<FocusValue | null>(null);
const KEY = "arc.focusMode";

// Focus mode hides navigation. Browser fullscreen is optional: where it is unavailable or refused,
// the expanded layout (navigation hidden) is the fallback, so focus mode never depends on it.
export function FocusProvider({ children }: { children: ReactNode }) {
  const [focus, setFocus] = useState(() => localStorage.getItem(KEY) === "1");

  const set = useCallback((on: boolean) => {
    setFocus(on);
    localStorage.setItem(KEY, on ? "1" : "0");
    if (on) {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    } else if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && set(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus, set]);

  const value = useMemo(() => ({ focus, enter: () => set(true), exit: () => set(false) }), [focus, set]);
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

export function useFocus(): FocusValue {
  const ctx = useContext(FocusContext);
  if (!ctx) throw new Error("useFocus must be used inside FocusProvider");
  return ctx;
}
