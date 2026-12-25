import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { fullTitle, titleFor } from "../app/routeTitles";
import { WifiOff } from "lucide-react";
import { useBreakpoint } from "../hooks/useBreakpoint";
import { useFocus } from "../context/FocusContext";
import { useOnline } from "../hooks/useOnline";
import { DesktopBar } from "./shell/DesktopBar";
import { TabletBar } from "./shell/TabletBar";
import { MobileBottomNav, MobileTopBar } from "./shell/MobileBar";
import { FocusBar } from "./shell/parts";
import { RevisionSummaryProvider } from "../hooks/useRevisionSummary";

// One responsive frame. Exactly one navigation pattern is rendered at a time (no duplicate landmarks).
// <main> sits at the same place in every pattern, so its scroll position survives focus mode and viewport changes.
export function AppShell() {
  const bp = useBreakpoint();
  const { focus } = useFocus();
  const online = useOnline();
  const { pathname } = useLocation();
  const [announcement, setAnnouncement] = useState("");
  const first = useRef(true);
  // Route change: set the generic title first (layout effect, before the page's own effects), then announce it politely. Not on the first load
  // (the browser announces that) and not for query changes or ordinary updates, because only the pathname is watched.
  useLayoutEffect(() => {
    document.title = fullTitle(titleFor(pathname));
  }, [pathname]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setAnnouncement(`Navigated to ${titleFor(pathname)}`);
  }, [pathname]);
  const pad = bp === "desktop" ? "p-10" : bp === "tablet" ? "p-8" : "px-5 py-6";

  return (
    <RevisionSummaryProvider>
    <div className="relative flex h-dvh flex-col overflow-hidden bg-arc-ground text-arc-text">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-arc-gold focus:px-3 focus:py-2 focus:text-arc-ground">
        Skip to content
      </a>
      {focus ? <FocusBar bp={bp} /> : bp === "desktop" ? <DesktopBar /> : bp === "tablet" ? <TabletBar /> : <MobileTopBar />}
      {!online && (
        <div role="status" className="flex flex-none items-center gap-2 border-b border-arc-border-strong bg-arc-surface px-4 py-2 text-sm text-arc-text-muted">
          <WifiOff size={16} aria-hidden="true" /> You are offline. Changes will not save until you reconnect.
        </div>
      )}
      <div data-testid="route-announcer" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
      <main id="main" tabIndex={-1} className={`min-h-0 flex-1 overflow-auto ${pad}`}>
        <div className="mx-auto w-full max-w-[1120px]">
          <Outlet />
        </div>
      </main>
      {!focus && bp === "mobile" && <MobileBottomNav />}
    </div>
    </RevisionSummaryProvider>
  );
}
