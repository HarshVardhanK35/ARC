// @ts-ignore node builtin; @types/node is not a client dependency
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const load = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = load("../styles/arc-logo.css");

const sources = import.meta.glob("../**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("arc-logo.css (approved Meridian CSS)", () => {
  it("is imported exactly once, from styles/index.css, and nowhere else", () => {
    const hits = Object.entries(sources).filter(([path, text]) => !path.includes("/test/") && text.includes("arc-logo.css"));
    // only the explanatory comment in Boot/other files must not import it; no TS/TSX file imports it
    expect(hits.filter(([, text]) => /import[^;\n]*arc-logo\.css/.test(text))).toEqual([]);
    const index = load("../styles/index.css");
    expect(index.match(/@import "\.\/arc-logo\.css"/g)).toHaveLength(1);
    expect(load("../styles/tokens.css")).not.toMatch(/arc-logo\.css/);
  });

  it("keeps all 52 approved activation keyframe blocks", () => {
    expect([...css.matchAll(/@keyframes act\w+ \{/g)]).toHaveLength(52);
  });

  it("omits the unapproved idle/busy sections and preview-only rules", () => {
    expect(css).not.toMatch(/@keyframes (spin|spinBack|breathe|glint|sp|spB|pulse|fadeUp)\b/);
    expect(css).not.toMatch(/^\.anim\s*[^\n]*\{[^\n]*animation/m);
    expect(css).not.toMatch(/^\.busy\{/m);
    expect(css).not.toMatch(/^body\s*\{/m);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/\.replay|\.lab\{/);
    expect(css).not.toMatch(/^:root\s*\{/m); // tokens live in tokens.css only
  });

  it("every looping .act rule is covered by the one-shot override, keyframes untouched", () => {
    const marker = css.indexOf("/* 9. ONE-SHOT PLAYBACK");
    expect(marker).toBeGreaterThan(0);
    const approved = css.slice(0, marker);
    const override = css.slice(marker);
    expect(override).toMatch(/animation-iteration-count:\s*1/);
    expect(override).toMatch(/animation-fill-mode:\s*both/);
    expect(override).not.toMatch(/@keyframes/);
    const covered = ["\\.act \\.wrap", "\\.act \\[data-layer\\]", "\\.act \\[data-anim\\]", "\\.act \\[data-anim\\] path", "\\.act \\[data-coil\\]", "\\.act \\[data-screw\\]", "\\.act \\.wm", "\\.act \\.tag"];
    for (const c of covered) expect(override).toMatch(new RegExp(c));
    const selectors = approved.split("\n").filter((l) => /^\.act[^{]*\{[^}]*infinite/.test(l)).map((l) => l.slice(0, l.indexOf("{")).trim());
    expect(selectors.length).toBeGreaterThan(40);
    const norm = (s: string) => s.replace(/\[data-(coil|screw)="\d+"\]/, "[data-$1]").replace(/\[data-layer="[a-z-]+"\]/, "[data-layer]").replace(/\[data-anim="[a-z]+"\]/, "[data-anim]");
    for (const s of selectors) expect(covered.some((c) => new RegExp(`^${c}$`).test(norm(s)))).toBe(true);
  });

  it("core breath timing the 4.35 s minimum relies on: first breath peaks at 55% and returns to rest at 72.5% of the 6 s cycle", () => {
    const core = /@keyframes actCore \{([\s\S]*?)\n\}/.exec(css)![1];
    expect(core).toMatch(/55\.0000% \{ opacity:1; transform:scale\(1\.055\) \}/);
    expect(core).toMatch(/72\.5000% \{ opacity:1; transform:scale\(1\) \}/);
    expect(0.725 * 6000).toBe(4350);
  });

  it("keeps the approved reduced-motion rule and never ships .forced as a style hook on its own", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\{\.act:not\(\.forced\) \*\{animation:none !important\}\}/);
  });
});
