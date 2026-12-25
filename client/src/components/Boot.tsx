import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { readAnimationPreference, resolveSplash } from "../lib/animationPreference";
import { ActivationSplash } from "./ActivationSplash";

// Cold-start sequence (INTEGRATION.md "Startup rules"):
//  - plays on a full page load only; once it has finished it never plays again (route changes, login, remounts);
//  - the app initialises in parallel (AuthProvider is already fetching the session);
//  - hands off at max(4.35s, auth ready), and always finishes, fade included, by 5.4s (before the approved 90% fade);
//    4.35s = the 2.5s activation plus the first full core breath of the approved hold (core returns to rest at 72.5% of 6s);
//  - static mark (OS reduce motion with the System default preference, or the Disabled preference): no sequence, no minimum wait,
//    the resting mark shows until auth is ready. "Always enabled" plays the full sequence even under OS reduce motion (.forced).
//    The preference (localStorage, this browser only) is read synchronously, before the first render of the splash.
export const ACTIVATION_MS = 2500; // approved activation length (the last stage, the tagline, completes here)
export const MIN_DISPLAY_MS = 4350; // minimum time before the hand-off fade starts: activation + first core breath
export const MAX_MS = 5400;
export const FADE_MS = 150;

// Set only when the hand-off has FINISHED, so React StrictMode's mount/unmount/mount cannot skip the sequence.
let completed = false;
export const resetBootForTests = () => {
  completed = false;
};

const prefersReducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Phase = "splash" | "fading" | "done";

export function Boot({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const ready = status !== "loading";
  const [mode] = useState(() => {
    const preference = readAnimationPreference();
    const osReduced = prefersReducedMotion();
    return { preference, osReduced, ...resolveSplash(preference, osReduced) };
  });
  const reduced = !mode.animated; // true = static mark, no minimum wait
  const [phase, setPhase] = useState<Phase>(completed ? "done" : "splash");
  // Survives StrictMode's effect re-run, so the second run computes the remaining time instead of restarting.
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    if (phase !== "splash") return;
    startedAt.current ??= performance.now();
    const elapsed = performance.now() - startedAt.current;
    const minimum = reduced ? 0 : MIN_DISPLAY_MS;
    const latestFadeStart = MAX_MS - FADE_MS; // the fade is part of the 5.4s budget
    const wait = Math.max((ready ? minimum : latestFadeStart) - elapsed, 0);
    const timer = setTimeout(() => setPhase("fading"), wait);
    return () => clearTimeout(timer);
  }, [phase, ready, reduced]);

  useEffect(() => {
    if (phase !== "fading") return;
    const timer = setTimeout(() => {
      completed = true;
      setPhase("done");
    }, FADE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  if (phase === "done") return <>{children}</>;

  return (
    <div role="status" aria-label="Loading ARC" className="fixed inset-0 z-50 grid place-items-center overflow-hidden bg-arc-ground" style={{ opacity: phase === "fading" ? 0 : 1, transition: `opacity ${FADE_MS}ms linear` }}>
      <ActivationSplash animated={mode.animated} forced={mode.forced} />
    </div>
  );
}
