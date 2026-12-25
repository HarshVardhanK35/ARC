// Breakpoints live in styles/tokens.css (--breakpoint-tablet / --breakpoint-desktop) and are read from there at runtime.
// The fallback matches tokens.css and is checked against it by tests/breakpoints.test.ts, so the two cannot drift.
export const FALLBACK = { tablet: 768, desktop: 1440 } as const;

function read(name: string, fallback: number): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const px = /^(\d+(?:\.\d+)?)px$/.exec(raw);
  return px ? Number(px[1]) : fallback;
}

export function breakpoints() {
  return { tablet: read("--breakpoint-tablet", FALLBACK.tablet), desktop: read("--breakpoint-desktop", FALLBACK.desktop) };
}
