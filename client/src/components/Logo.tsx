import { MeridianMark } from "./MeridianMark";

// The one ARC logo.
// - default: MERIDIAN mark + B2 wordmark (top bars, menu sheet). Bars use 40px; no approved small size exists.
// - stacked: the approved lockup (mark, wordmark 28px 500/.40em, tagline), used on the login card.
// The animated activation lives in ActivationSplash and uses the same artwork.
export function Logo({ size = 40, wordmark = true, wordmarkSize = 20, variant = "inline" }: { size?: number; wordmark?: boolean; wordmarkSize?: number; variant?: "inline" | "stacked" }) {
  if (variant === "stacked") {
    return (
      <span className="flex flex-col items-center gap-[34px]">
        <MeridianMark size={104} label="ARC" />
        <span className="flex flex-col items-center gap-4">
          <span className="arc-wordmark" style={{ fontSize: 28 }}>ARC</span>
          <span className="arc-tagline">Power your transformation</span>
        </span>
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2.5">
      <MeridianMark size={size} label={wordmark ? "" : "ARC"} />
      {wordmark && (
        <span className="font-display font-bold tracking-wordmark text-arc-text" style={{ fontSize: wordmarkSize }}>
          ARC
        </span>
      )}
    </span>
  );
}
