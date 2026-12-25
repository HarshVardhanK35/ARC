import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVATION_MS, Boot, FADE_MS, MAX_MS, MIN_DISPLAY_MS, resetBootForTests } from "../components/Boot";
import { ActivationSplash } from "../components/ActivationSplash";
import { AuthProvider } from "../context/AuthContext";
import { setReducedMotion } from "./viewport";

let resolveAuth: () => void;

function stubFetch(authResolvesAt: "now" | "never" | "manual") {
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (!url.endsWith("/auth/me")) return Promise.resolve(new Response("{}", { status: 200 }));
    const done = () => new Response(JSON.stringify({ user: { id: "1", email: "me@example.test" } }), { status: 200, headers: { "Content-Type": "application/json" } });
    if (authResolvesAt === "now") return Promise.resolve(done());
    return new Promise<Response>((res) => {
      if (authResolvesAt === "manual") resolveAuth = () => res(done());
    });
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
// Advances in small steps and flushes React between them, like a real clock: a timer scheduled by an effect
// (the hand-off fade) must start when the state changes, not when a large jump ends.
const advance = async (ms: number) => {
  for (let left = ms; left > 0; left -= 10) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(10, left));
    });
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  resetBootForTests();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("cold-start boot sequence", () => {
  it("shows the splash first and keeps the app away until the activation and the first core breath have played (4.35 s)", async () => {
    stubFetch("now");
    render(tree());
    expect(screen.getByRole("status", { name: "Loading ARC" })).toBeInTheDocument();
    await advance(MIN_DISPLAY_MS - 50);
    expect(screen.queryByText("APP")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading ARC" })).toBeInTheDocument();
    await advance(50 + FADE_MS + 10);
    expect(screen.getByText("APP")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading ARC" })).not.toBeInTheDocument();
  });

  it("minimum is the approved activation plus the first core breath, and the fade still ends inside the 5.4 s cap", () => {
    expect(ACTIVATION_MS).toBe(2500);
    expect(MIN_DISPLAY_MS).toBe(4350); // 72.5% of the 6 s cycle: core back at rest after its first breath
    expect(MIN_DISPLAY_MS).toBeGreaterThan(ACTIVATION_MS);
    expect(MIN_DISPLAY_MS + FADE_MS).toBeLessThanOrEqual(MAX_MS);
  });

  it("initialises in parallel: a ready session does not add time beyond the sequence", async () => {
    stubFetch("manual");
    render(tree());
    await advance(1000);
    await act(async () => resolveAuth());
    await advance(MIN_DISPLAY_MS - 1000 + FADE_MS + 10);
    expect(screen.getByText("APP")).toBeInTheDocument();
  });

  it("waits for a slow session beyond the minimum, then hands off as soon as it is ready", async () => {
    stubFetch("manual");
    render(tree());
    await advance(MIN_DISPLAY_MS + 500);
    expect(screen.queryByText("APP")).not.toBeInTheDocument();
    await act(async () => resolveAuth());
    await advance(FADE_MS + 10);
    expect(screen.getByText("APP")).toBeInTheDocument();
  });

  it("never exceeds 5.4 s in total, the hand-off fade included", async () => {
    stubFetch("never");
    render(tree());
    await advance(MAX_MS - FADE_MS - 20);
    expect(screen.queryByText("APP")).not.toBeInTheDocument();
    await advance(20 + FADE_MS);
    expect(screen.getByText("APP")).toBeInTheDocument();
  });

  it("plays exactly once under React StrictMode: not skipped, not restarted", async () => {
    stubFetch("now");
    render(tree(true));
    expect(screen.getAllByRole("status", { name: "Loading ARC" })).toHaveLength(1);
    expect(document.querySelectorAll(".act")).toHaveLength(1);
    await advance(MIN_DISPLAY_MS - 100);
    expect(screen.queryByText("APP")).not.toBeInTheDocument(); // not shortened
    await advance(100 + FADE_MS + 10);
    expect(screen.getByText("APP")).toBeInTheDocument(); // not restarted
  });

  it("never replays after it has finished (remount, navigation, login)", async () => {
    stubFetch("now");
    const first = render(tree());
    await advance(MIN_DISPLAY_MS + FADE_MS + 10);
    expect(screen.getByText("APP")).toBeInTheDocument();
    first.unmount();
    render(tree());
    expect(screen.getByText("APP")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading ARC" })).not.toBeInTheDocument();
  });

  it("clears every timer on unmount, mid-sequence and mid-fade", async () => {
    stubFetch("now");
    const a = render(tree());
    await advance(1000);
    a.unmount();
    expect(vi.getTimerCount()).toBe(0);

    stubFetch("now");
    const b = render(tree());
    await advance(MIN_DISPLAY_MS + 20); // in the fade
    b.unmount();
    expect(vi.getTimerCount()).toBe(0);
    await advance(10_000); // nothing fires after unmount (would warn or throw)
  });

  it("reduced motion: no animation scope, no overlays, the resting master mark, no minimum wait", async () => {
    setReducedMotion(true);
    stubFetch("now");
    render(tree());
    expect(document.querySelector(".act")).toBeNull();
    expect(document.querySelector("[data-anim]")).toBeNull();
    expect(document.querySelector(".forced")).toBeNull();
    const svg = document.querySelector("svg[role='img']")!;
    expect(svg).toHaveAttribute("aria-label", "ARC reactor mark");
    // the resting mark has all ten approved layers and nothing animation-only
    const layers = [...svg.querySelectorAll("[data-layer]")].map((n) => n.getAttribute("data-layer"));
    expect(layers.sort()).toEqual(["bezel", "chamber", "coils", "containment", "core", "index", "rim", "rotor-windows", "screws", "sheen"]);
    expect(screen.getByText("ARC")).toBeInTheDocument();
    expect(screen.getByText("Power your transformation")).toBeInTheDocument();
    await advance(FADE_MS + 100); // auth already ready: no minimum
    expect(screen.getByText("APP")).toBeInTheDocument();
  });

  it("reduced motion still waits for a slow session (and respects the 5.4 s cap)", async () => {
    setReducedMotion(true);
    stubFetch("never");
    render(tree());
    await advance(MAX_MS - FADE_MS - 20);
    expect(screen.queryByText("APP")).not.toBeInTheDocument();
    await advance(20 + FADE_MS);
    expect(screen.getByText("APP")).toBeInTheDocument();
  });
});

describe("activation splash markup", () => {
  it("is the approved lockup: mark, wordmark ARC, tagline, inside .act > .wrap", () => {
    render(<ActivationSplash animated />);
    const wrap = document.querySelector(".act > .wrap")!;
    expect(wrap).not.toBeNull();
    expect(wrap.querySelector(".wm")).toHaveTextContent("ARC");
    expect(wrap.querySelector(".tag")).toHaveTextContent("Power your transformation");
    expect([...wrap.querySelectorAll("[data-anim]")].map((n) => n.getAttribute("data-anim")).sort()).toEqual(["glint", "trace"]);
    expect(wrap.querySelectorAll("[data-coil]")).toHaveLength(24);
    expect(wrap.querySelectorAll("[data-screw]")).toHaveLength(6);
  });

  it("gives every instance unique gradient and filter ids, all references resolved", () => {
    render(<><ActivationSplash animated /><ActivationSplash animated={false} /></>);
    const svgs = [...document.querySelectorAll("svg[role='img']")];
    expect(svgs).toHaveLength(2);
    const idsOf = (svg: Element) => [...svg.querySelectorAll("[id]")].map((n) => n.id);
    const [a, b] = svgs.map(idsOf);
    expect(a.length).toBeGreaterThan(5);
    expect(a.filter((id) => b.includes(id))).toEqual([]);
    for (const svg of svgs) {
      const defined = new Set(idsOf(svg));
      const used = [...svg.innerHTML.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
      expect(used.length).toBeGreaterThan(0);
      for (const u of used) expect(defined.has(u)).toBe(true);
    }
  });

  it("never applies the preview-only .forced class", () => {
    render(<ActivationSplash animated />);
    expect(document.querySelector(".forced")).toBeNull();
  });
});
