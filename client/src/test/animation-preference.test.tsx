// @ts-ignore node builtin; @types/node is not a client dependency
import { readFileSync } from "node:fs";
import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Boot, FADE_MS, MIN_DISPLAY_MS, resetBootForTests } from "../components/Boot";
import { AnimationPreference } from "../components/AnimationPreference";
import { AuthProvider } from "../context/AuthContext";
import { Settings } from "../pages/Sections";
import {
  ANIMATION_PREFERENCE_KEY,
  readAnimationPreference,
  resolveSplash,
  writeAnimationPreference,
  type AnimationPreference as Preference,
} from "../lib/animationPreference";
import { setReducedMotion } from "./viewport";

const load = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function stubAuth() {
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (!url.endsWith("/auth/me")) return Promise.resolve(new Response("{}", { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify({ user: { id: "1", email: "me@example.test" } }), { status: 200, headers: { "Content-Type": "application/json" } }));
  }));
}
const tree = (strict = false) => {
  const el = (
    <AuthProvider>
      <Boot><p>APP</p></Boot>
    </AuthProvider>
  );
  return strict ? <StrictMode>{el}</StrictMode> : el;
};
const advance = async (ms: number) => {
  for (let left = ms; left > 0; left -= 10) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(10, left));
    });
  }
};

beforeEach(() => {
  window.localStorage.clear();
  resetBootForTests();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("preference storage", () => {
  it("defaults to the system default when nothing is stored", () => {
    expect(readAnimationPreference()).toBe("system");
  });

  it.each(["system", "always", "disabled"] as Preference[])("round-trips %s under the key arc.animationPreference", (value) => {
    expect(writeAnimationPreference(value)).toBe(true);
    expect(window.localStorage.getItem(ANIMATION_PREFERENCE_KEY)).toBe(value);
    expect(readAnimationPreference()).toBe(value);
    expect(ANIMATION_PREFERENCE_KEY).toBe("arc.animationPreference");
  });

  it.each(["", "ALWAYS", "Always", "true", "enabled", "1", " always", "null", "undefined", "{}", "[\"always\"]"])("treats the invalid stored value %j as the system default", (bad) => {
    window.localStorage.setItem(ANIMATION_PREFERENCE_KEY, bad);
    expect(readAnimationPreference()).toBe("system");
  });

  it("treats an unreadable store (getItem throws) as the system default", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(readAnimationPreference()).toBe("system");
  });

  it("reports a failed write (setItem throws) as not saved, without throwing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(writeAnimationPreference("always")).toBe(false);
  });

  it("reports a silently dropped write as not saved (the value read back differs)", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => undefined);
    expect(writeAnimationPreference("always")).toBe(false);
  });
});

describe("the six preference and OS combinations", () => {
  const table: [Preference, boolean, boolean, boolean][] = [
    // preference, OS reduced motion, animated, forced
    ["system", false, true, false],
    ["system", true, false, false],
    ["always", false, true, true],
    ["always", true, true, true],
    ["disabled", false, false, false],
    ["disabled", true, false, false],
  ];

  it.each(table)("resolveSplash(%s, OS reduced=%s) -> animated=%s forced=%s", (preference, os, animated, forced) => {
    expect(resolveSplash(preference, os)).toEqual({ animated, forced });
  });

  describe.each(table)("rendered splash: %s, OS reduced=%s", (preference, os, animated, forced) => {
    beforeEach(() => {
      vi.useFakeTimers();
      window.localStorage.setItem(ANIMATION_PREFERENCE_KEY, preference);
      setReducedMotion(os);
      stubAuth();
    });

    it(animated ? "plays the approved sequence: .act in place, minimum 4.35 s" : "shows the static mark with no .act scope and no minimum wait", async () => {
      render(tree());
      const act_ = document.querySelector(".act");
      if (animated) {
        expect(act_).not.toBeNull();
        expect(document.querySelectorAll("[data-anim]").length).toBeGreaterThan(0);
      } else {
        expect(act_).toBeNull();
        expect(document.querySelector("[data-anim]")).toBeNull();
      }
      expect(Boolean(document.querySelector(".act.forced"))).toBe(forced);
      expect(document.querySelectorAll(".forced")).toHaveLength(forced ? 1 : 0);

      if (animated) {
        await advance(MIN_DISPLAY_MS - 50);
        expect(screen.queryByText("APP")).not.toBeInTheDocument();
        await advance(50 + FADE_MS + 10);
      } else {
        await advance(FADE_MS + 100); // auth is ready: nothing artificial to wait for
      }
      expect(screen.getByText("APP")).toBeInTheDocument();
    });
  });

  it("Always enabled plays exactly once under StrictMode, with .forced on the single .act wrapper", async () => {
    vi.useFakeTimers();
    window.localStorage.setItem(ANIMATION_PREFERENCE_KEY, "always");
    setReducedMotion(true);
    stubAuth();
    render(tree(true));
    expect(document.querySelectorAll(".act")).toHaveLength(1);
    expect(document.querySelector(".act")).toHaveClass("forced");
    await advance(MIN_DISPLAY_MS - 50);
    expect(screen.queryByText("APP")).not.toBeInTheDocument();
    await advance(50 + FADE_MS + 10);
    expect(screen.getByText("APP")).toBeInTheDocument();
    await advance(10_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an unreadable store behaves as the system default under both OS settings", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    stubAuth();
    setReducedMotion(false);
    render(tree());
    expect(document.querySelector(".act")).not.toBeNull();
    expect(document.querySelector(".forced")).toBeNull();
    cleanup();
    resetBootForTests();
    setReducedMotion(true);
    render(tree());
    expect(document.querySelector(".act")).toBeNull();
  });

  it("an invalid stored value behaves as the system default", () => {
    window.localStorage.setItem(ANIMATION_PREFERENCE_KEY, "sometimes");
    stubAuth();
    setReducedMotion(true);
    render(tree());
    expect(document.querySelector(".act")).toBeNull();
    expect(document.querySelector(".forced")).toBeNull();
  });
});

describe("Settings control", () => {
  it("is placed in 'On this device', above the unchanged placeholder", () => {
    render(<Settings />);
    const section = screen.getByRole("region", { name: "On this device" });
    const placeholder = screen.getByRole("region", { name: "Settings not editable yet" });
    expect(section.compareDocumentPosition(placeholder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("This section is part of a later build phase. No data or content is shown until it exists.")).toBeInTheDocument();
  });

  it("shows three radios in a labelled group, System default selected, with the help text", () => {
    render(<AnimationPreference />);
    const group = screen.getByRole("group", { name: "Startup animation" });
    expect(group).toHaveAccessibleDescription("Applies to this browser only. Takes effect the next time ARC loads.");
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["system", "always", "disabled"]);
    expect(screen.getByRole("radio", { name: /System default/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Always enabled/ })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /Disabled/ })).not.toBeChecked();
    expect(screen.getByText("Applies to this browser only. Takes effect the next time ARC loads.")).toBeInTheDocument();
  });

  it("selects and stores a choice, and the choice survives a remount (persistence)", async () => {
    const view = render(<AnimationPreference />);
    await userEvent.click(screen.getByRole("radio", { name: /Always enabled/ }));
    expect(window.localStorage.getItem(ANIMATION_PREFERENCE_KEY)).toBe("always");
    view.unmount();
    render(<AnimationPreference />);
    expect(screen.getByRole("radio", { name: /Always enabled/ })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: /Disabled/ }));
    expect(window.localStorage.getItem(ANIMATION_PREFERENCE_KEY)).toBe("disabled");
  });

  it("starts from a stored value, and from the default when the stored value is invalid", () => {
    window.localStorage.setItem(ANIMATION_PREFERENCE_KEY, "disabled");
    const view = render(<AnimationPreference />);
    expect(screen.getByRole("radio", { name: /Disabled/ })).toBeChecked();
    view.unmount();
    window.localStorage.setItem(ANIMATION_PREFERENCE_KEY, "garbage");
    render(<AnimationPreference />);
    expect(screen.getByRole("radio", { name: /System default/ })).toBeChecked();
  });

  it("is keyboard accessible: Tab reaches the group, arrow keys move and select, Space selects", async () => {
    render(<AnimationPreference />);
    await userEvent.tab();
    expect(screen.getByRole("radio", { name: /System default/ })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: /Always enabled/ })).toHaveFocus();
    expect(screen.getByRole("radio", { name: /Always enabled/ })).toBeChecked();
    expect(window.localStorage.getItem(ANIMATION_PREFERENCE_KEY)).toBe("always");
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: /Disabled/ })).toBeChecked();
    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getByRole("radio", { name: /Always enabled/ })).toBeChecked();
    // one tab stop for the whole group
    await userEvent.tab();
    expect(screen.queryAllByRole("radio").some((r) => r === document.activeElement)).toBe(false);
  });

  it("each option has a visible text label (the radio is named by it)", () => {
    render(<AnimationPreference />);
    for (const name of [/System default/, /Always enabled/, /Disabled/]) expect(screen.getByRole("radio", { name })).toBeVisible();
  });

  it("a failed write keeps the previous choice and says so (never claims it was saved)", async () => {
    render(<AnimationPreference />);
    await userEvent.click(screen.getByRole("radio", { name: /Disabled/ }));
    expect(screen.getByRole("radio", { name: /Disabled/ })).toBeChecked();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await userEvent.click(screen.getByRole("radio", { name: /Always enabled/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("could not save");
    expect(screen.getByRole("radio", { name: /Disabled/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Always enabled/ })).not.toBeChecked();
    expect(window.localStorage.getItem(ANIMATION_PREFERENCE_KEY)).toBe("disabled");
  });

  it("a silently dropped write is also reported, and the alert clears after a later successful save", async () => {
    render(<AnimationPreference />);
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => undefined);
    await userEvent.click(screen.getByRole("radio", { name: /Always enabled/ }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /System default/ })).toBeChecked();
    spy.mockRestore();
    await userEvent.click(screen.getByRole("radio", { name: /Always enabled/ }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Always enabled/ })).toBeChecked();
  });

  it("renders when the store is unreadable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    render(<AnimationPreference />);
    expect(screen.getByRole("radio", { name: /System default/ })).toBeChecked();
  });
});

describe("scope of the change", () => {
  it("scopes the global reduced-motion exemption strictly to .act.forced and its children", () => {
    const index = load("../styles/index.css");
    const rules = [...index.matchAll(/@media \(prefers-reduced-motion: reduce\)\s*\{([^}]*\{[^}]*\})\s*\}/g)];
    expect(rules).toHaveLength(1);
    const body = rules[0][1];
    expect(body).toMatch(/^\s*\*:not\(\.act\.forced\):not\(\.act\.forced \*\)\s*\{\s*animation: none !important;\s*transition: none !important;\s*\}\s*$/);
    // no other reduced-motion override in any stylesheet: exactly one rule in index.css and the approved one in arc-logo.css
    const count = (text: string) => (text.replace(/\/\*[\s\S]*?\*\//g, "").match(/@media \(prefers-reduced-motion/g) ?? []).length;
    expect({ "arc-logo.css": count(load("../styles/arc-logo.css")), "index.css": count(load("../styles/index.css")), "tokens.css": count(load("../styles/tokens.css")) }).toEqual({ "arc-logo.css": 1, "index.css": 1, "tokens.css": 0 });
  });

  it("leaves arc-logo.css, the keyframes and the timing constants as approved", () => {
    const css = load("../styles/arc-logo.css");
    expect([...css.matchAll(/@keyframes act\w+ \{/g)]).toHaveLength(52);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\{\.act:not\(\.forced\) \*\{animation:none !important\}\}/);
    const boot = load("../components/Boot.tsx");
    expect(boot).toMatch(/MIN_DISPLAY_MS = 4350/);
    expect(boot).toMatch(/MAX_MS = 5400/);
    expect(boot).toMatch(/FADE_MS = 150/);
    expect(boot).toMatch(/ACTIVATION_MS = 2500/);
  });

  it("does not touch the login page or add the control anywhere except Settings", () => {
    const login = load("../pages/Login.tsx");
    expect(login).not.toMatch(/AnimationPreference|animationPreference|localStorage/);
    const settings = load("../pages/Sections.tsx");
    expect(settings.match(/<AnimationPreference \/>/g)).toHaveLength(1);
  });
});
