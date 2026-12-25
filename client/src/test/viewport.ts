import { act } from "@testing-library/react";

// Minimal matchMedia for jsdom, driven by a settable viewport width. Supports (min-width: Npx) queries.
let width = 1440;
let reducedMotion = false;
const lists = new Set<{ q: string; mql: MediaQueryList; fire: () => void }>();

const matches = (q: string) => {
  if (/prefers-reduced-motion:\s*reduce/.test(q)) return reducedMotion;
  const m = /\(min-width:\s*(\d+(?:\.\d+)?)px\)/.exec(q);
  return m ? width >= Number(m[1]) : false;
};

export function installMatchMedia() {
  window.matchMedia = ((q: string) => {
    const handlers = new Set<(e: MediaQueryListEvent) => void>();
    let last = matches(q);
    const mql = {
      media: q,
      get matches() {
        return matches(q);
      },
      onchange: null,
      addEventListener: (_: string, h: (e: MediaQueryListEvent) => void) => handlers.add(h),
      removeEventListener: (_: string, h: (e: MediaQueryListEvent) => void) => handlers.delete(h),
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
    lists.add({
      q,
      mql,
      fire: () => {
        const now = matches(q);
        if (now !== last) {
          last = now;
          handlers.forEach((h) => h({ matches: now, media: q } as MediaQueryListEvent));
        }
      },
    });
    return mql;
  }) as typeof window.matchMedia;
}

// Sets the viewport width and notifies listeners, like resizing the browser window.
export function setViewport(w: number) {
  width = w;
  act(() => lists.forEach((l) => l.fire()));
}

// Toggles the OS "reduce motion" preference (read once at boot by Boot.tsx).
export function setReducedMotion(on: boolean) {
  reducedMotion = on;
  act(() => lists.forEach((l) => l.fire()));
}

export const DESKTOP = 1440;
export const TABLET = 834;
export const MOBILE = 390;
