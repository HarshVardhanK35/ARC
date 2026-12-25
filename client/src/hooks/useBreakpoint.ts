import { useEffect, useState } from "react";
import { breakpoints } from "../lib/breakpoints";

export type Breakpoint = "mobile" | "tablet" | "desktop";

function queries() {
  const b = breakpoints();
  return { tablet: window.matchMedia(`(min-width: ${b.tablet}px)`), desktop: window.matchMedia(`(min-width: ${b.desktop}px)`) };
}

const current = (q: ReturnType<typeof queries>): Breakpoint => (q.desktop.matches ? "desktop" : q.tablet.matches ? "tablet" : "mobile");

// Exactly one shell pattern is rendered at a time, so layout is decided in JS from the same breakpoint values as the CSS.
export function useBreakpoint(): Breakpoint {
  const [bp, setBp] = useState<Breakpoint>(() => current(queries()));
  useEffect(() => {
    const q = queries();
    const update = () => setBp(current(q));
    q.tablet.addEventListener("change", update);
    q.desktop.addEventListener("change", update);
    update();
    return () => {
      q.tablet.removeEventListener("change", update);
      q.desktop.removeEventListener("change", update);
    };
  }, []);
  return bp;
}
