import markUrl from "../assets/meridian/meridian-mark.svg";

// Static MERIDIAN mark (the approved 96-tooth master). Rendered as an image: no inline DOM, no gradient-id clashes, cached.
// Decorative when a visible "ARC" wordmark sits next to it; otherwise pass a label.
export function MeridianMark({ size, label = "" }: { size: number; label?: string }) {
  return <img src={markUrl} width={size} height={size} alt={label} draggable={false} className="block flex-none" />;
}
