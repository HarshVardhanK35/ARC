import type { Breakpoint } from "../hooks/useBreakpoint";

// <main> in AppShell has padding (desktop 40, tablet 32, mobile 24 vertical). A sticky bottom bar inside it would stop at the
// padding edge and float above the viewport bottom, so it is pulled down by the same amount: flush with the bottom of the scroll area.
export const MAIN_PAD_BOTTOM: Record<Breakpoint, number> = { desktop: 40, tablet: 32, mobile: 24 };
// Same reason at the top: a sticky bar at top 0 would stop at the padding edge and let content scroll into the gap above it.
export const MAIN_PAD_TOP: Record<Breakpoint, number> = { desktop: 40, tablet: 32, mobile: 24 };
export const stickyTop = (bp: Breakpoint): React.CSSProperties => ({ top: -MAIN_PAD_TOP[bp] });
export const stickyBottom = (bp: Breakpoint): React.CSSProperties => ({ bottom: -MAIN_PAD_BOTTOM[bp] });
