import { useId, useState } from "react";
import { readAnimationPreference, writeAnimationPreference, type AnimationPreference as Preference } from "../lib/animationPreference";

const OPTIONS: { value: Preference; label: string; hint: string }[] = [
  { value: "system", label: "System default", hint: "Follows your device's reduce-motion setting." },
  { value: "always", label: "Always enabled", hint: "Plays the full animation even if reduce motion is on." },
  { value: "disabled", label: "Disabled", hint: "Shows the static mark and never plays the animation." },
];

// Settings > On this device. Native radio buttons: Tab enters the group, the arrow keys move and select, focus rings come from index.css.
// The choice shown is always the one that is really stored: if the browser refuses the write, the previous value stays
// selected and the failure is announced, so the page never claims a preference that will not apply.
export function AnimationPreference() {
  const name = useId();
  const helpId = useId();
  const [value, setValue] = useState<Preference>(readAnimationPreference);
  const [failed, setFailed] = useState(false);

  const choose = (next: Preference) => {
    if (writeAnimationPreference(next)) {
      setValue(next);
      setFailed(false);
    } else {
      setFailed(true);
    }
  };

  return (
    <section aria-labelledby={`${name}-heading`} className="mb-6 rounded-arc-card border border-arc-border bg-arc-surface p-6 tablet:p-8">
      <h2 id={`${name}-heading`} className="text-base font-medium">On this device</h2>
      <fieldset className="mt-4" aria-describedby={helpId}>
        <legend className="text-sm font-medium text-arc-text">Startup animation</legend>
        <div className="mt-3 flex flex-col gap-3">
          {OPTIONS.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-start gap-3">
              <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => choose(o.value)} className="mt-1 size-4 shrink-0 accent-arc-gold" />
              <span>
                <span className="block text-sm text-arc-text">{o.label}</span>
                <span className="block text-sm text-arc-text-muted">{o.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p id={helpId} className="mt-4 max-w-2xl text-sm text-arc-text-muted">Applies to this browser only. Takes effect the next time ARC loads.</p>
      {failed && (
        <p role="alert" className="mt-3 max-w-2xl text-sm text-arc-danger">
          This browser could not save the preference, so it was not changed and will not apply the next time ARC loads.
        </p>
      )}
    </section>
  );
}
