import { ICON_PATHS, type IconName } from "../../assets/icons";

// Decorative by default (a visible text label always accompanies it); icon-only buttons carry their own aria-label.
export function Icon({ name, size = 18, strokeWidth = 1.75, className }: { name: IconName; size?: number; strokeWidth?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`flex-none ${className ?? ""}`}>
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
