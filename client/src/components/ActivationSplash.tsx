import { useId, useMemo } from "react";
import activationMarkup from "../assets/meridian/meridian-mark-activation.svg?raw";
import masterMarkup from "../assets/meridian/meridian-mark.svg?raw";

// Gradients and the bloom filter are referenced by id; every inline copy needs its own suffix or copies cross-wire.
const IDS = /arc(SteelDark|Steel|Gold|Crimson|Core|Bloom|Sheen)/g;
const suffixed = (markup: string, uid: string) => markup.replace(IDS, (m) => m + uid);

// Preview size is 470px. The package defines no responsive rule, so the mark shrinks to fit narrow and short viewports
// (lockup below the mark is ~107px tall: 34 gap + 44 wordmark + 16 gap + tagline).
const SIZE = "max(120px, min(470px, 78vw, calc(100dvh - 200px)))";

// The approved lockup: mark, 34px gap, brand block (wordmark, 16px gap, tagline), centred in a column.
// animated=true  : activation sequence (.act scope, approved CSS).
// animated=false : the resting master mark (reduced motion or the Disabled preference). No .act scope and no overlays, so nothing can animate.
// forced=true    : adds .forced to .act (the approved hook that arc-logo.css and index.css exempt from the reduced-motion rules);
//                  only the "Always enabled" preference sets it. Ignored when animated=false.
export function ActivationSplash({ animated, forced = false }: { animated: boolean; forced?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const html = useMemo(() => suffixed(animated ? activationMarkup : masterMarkup, uid), [animated, uid]);

  const lockup = (
    <div className="wrap" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 34 }}>
      <div style={{ width: SIZE, height: SIZE }} className="[&>svg]:block [&>svg]:size-full [&>svg]:overflow-visible" dangerouslySetInnerHTML={{ __html: html }} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
        <div className="wm arc-wordmark">ARC</div>
        <div className="tag arc-tagline">Power your transformation</div>
      </div>
    </div>
  );

  return animated ? <div className={forced ? "act forced" : "act"}>{lockup}</div> : lockup;
}
