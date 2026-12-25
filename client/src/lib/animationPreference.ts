// ARC-specific startup animation preference, stored on this browser only.
//   system   : follow the OS "reduce motion" setting (default)
//   always   : play the full animation even when the OS asks for reduced motion
//   disabled : never animate, show the static mark
export type AnimationPreference = "system" | "always" | "disabled";

export const ANIMATION_PREFERENCE_KEY = "arc.animationPreference";
export const DEFAULT_ANIMATION_PREFERENCE: AnimationPreference = "system";

export const isAnimationPreference = (value: unknown): value is AnimationPreference => value === "system" || value === "always" || value === "disabled";

// Synchronous. A missing, invalid or unreadable value (storage blocked, private mode, quota) is the system default.
export function readAnimationPreference(): AnimationPreference {
  try {
    const value = window.localStorage.getItem(ANIMATION_PREFERENCE_KEY);
    return isAnimationPreference(value) ? value : DEFAULT_ANIMATION_PREFERENCE;
  } catch {
    return DEFAULT_ANIMATION_PREFERENCE;
  }
}

// Returns true only when the value is really stored: the write is read back and compared, so a silent failure
// (some browsers drop writes without throwing) is never reported as saved.
export function writeAnimationPreference(value: AnimationPreference): boolean {
  try {
    window.localStorage.setItem(ANIMATION_PREFERENCE_KEY, value);
    return window.localStorage.getItem(ANIMATION_PREFERENCE_KEY) === value;
  } catch {
    return false;
  }
}

// The six combinations of preference and OS reduced motion.
//   animated : play the approved activation sequence (4.35 s minimum). Otherwise the static mark, no minimum wait.
//   forced   : add .forced to the .act wrapper, the only case where the global reduced-motion rules let the animation run.
export function resolveSplash(preference: AnimationPreference, osReducedMotion: boolean): { animated: boolean; forced: boolean } {
  if (preference === "always") return { animated: true, forced: true };
  if (preference === "disabled") return { animated: false, forced: false };
  return { animated: !osReducedMotion, forced: false };
}
