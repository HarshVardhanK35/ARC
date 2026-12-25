// @ts-ignore node builtin; @types/node is not a client dependency
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FALLBACK } from "../lib/breakpoints";

const load = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");

// tokens.css is the single source of the breakpoints; the JS fallback must equal it.
describe("breakpoint configuration", () => {
  const css = load("../styles/tokens.css");
  const read = (name: string) => Number(new RegExp(`--breakpoint-${name}:\\s*(\\d+)px`).exec(css)?.[1]);

  it("JS fallback values match tokens.css", () => {
    expect(read("tablet")).toBe(FALLBACK.tablet);
    expect(read("desktop")).toBe(FALLBACK.desktop);
  });

  it("is the only place that defines breakpoints in styles", () => {
    expect(load("../styles/index.css")).not.toMatch(/--breakpoint-/);
  });
});
