import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_IDS, LABEL, pathFor } from "../app/nav";
import { fullTitle, titleFor } from "../app/routeTitles";
import { FALLBACK } from "../lib/breakpoints";
import type { LabExercise } from "../lib/lab";
import { setViewport } from "./viewport";
import { err, installServer, ok, renderAt } from "./practiceHelpers";

beforeAll(async () => {
  configure({ asyncUtilTimeout: 4000 });
  await import("../components/lesson/MarkdownView");
}, 60_000);
beforeEach(() => {
  localStorage.clear();
  setViewport(1440);
  document.title = "ARC";
});
afterEach(() => vi.unstubAllGlobals());

const quiet = () => installServer(() => undefined);
const hrefsIn = (el: HTMLElement) => within(el).getAllByRole("link").map((a) => a.getAttribute("href"));

describe("UI-01: the desktop navigation starts at 1440 px", () => {
  it("uses 1440 as the desktop breakpoint (CSS token and JS fallback agree)", () => {
    expect(FALLBACK.desktop).toBe(1440);
    expect(FALLBACK.tablet).toBe(768);
  });

  it.each([1440, 1536, 1920])("%i px: the single desktop top bar with nine tabs (Settings lives in the account menu)", async (w) => {
    setViewport(w);
    quiet();
    renderAt("/dashboard");
    const navs = await screen.findAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(hrefs(navs[0])).toHaveLength(9);
    expect(screen.queryByRole("button", { name: "All sections" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Account menu/ })).toBeInTheDocument();
  });

  it.each([768, 834, 1024, 1280, 1300, 1340, 1360, 1439])("%i px: the tablet pattern (five-tab strip plus a ten-destination launcher), never the desktop bar", async (w) => {
    setViewport(w);
    quiet();
    renderAt("/dashboard");
    const navs = await screen.findAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(hrefs(navs[0])).toHaveLength(5);
    expect(screen.queryByRole("button", { name: /Account menu/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All sections" }));
    const all = hrefs(screen.getByRole("region", { name: "All sections" }));
    expect(new Set(all)).toEqual(new Set(ALL_IDS.map(pathFor))); // all ten destinations stay reachable
    expect(all).toHaveLength(10);
  });

  it.each([390, 320, 767])("%i px: mobile bottom bar plus a menu with the remaining destinations", async (w) => {
    setViewport(w);
    quiet();
    renderAt("/dashboard");
    const navs = await screen.findAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(hrefs(navs[0])).toHaveLength(5);
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(hrefs(screen.getByRole("dialog", { name: "Menu" }))).toHaveLength(5);
  });

  it("switches pattern when the window crosses 1440 px, keeping the route", async () => {
    setViewport(1439);
    quiet();
    renderAt("/lab");
    expect(await screen.findByRole("button", { name: "All sections" })).toBeInTheDocument();
    setViewport(1440);
    await waitFor(() => expect(screen.queryByRole("button", { name: "All sections" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Lab" })).toHaveAttribute("aria-current", "page");
  });
  const hrefs = (el: HTMLElement) => hrefsIn(el);
});

describe("A11Y-01: document titles", () => {
  it("has a title for every route pattern", () => {
    expect(titleFor("/dashboard")).toBe("Dashboard");
    expect(titleFor("/")).toBe("Dashboard");
    expect(titleFor("/lab/")).toBe("Lab");
    expect(titleFor("/lab/lab-cw-1")).toBe("Lab exercise");
    expect(titleFor("/learning/js/closures")).toBe("Lesson");
    expect(titleFor("/practice")).toBe("Practice");
    expect(titleFor("/practice/some-exercise")).toBe("Exercise");
    expect(titleFor("/practice/interviews")).toBe("Interviews");
    expect(titleFor("/practice/interviews/abc")).toBe("Interview");
    expect(titleFor("/practice/tracks/experience")).toBe("Experience");
    expect(titleFor("/practice/tracks/communication/learn/u1")).toBe("Learning unit");
    expect(titleFor("/practice/tracks/experience/q/q1")).toBe("Question");
    expect(titleFor("/revision/abc")).toBe("Revision session");
    expect(titleFor("/nope/nothing")).toBe("Page not found");
    expect(fullTitle("Lab")).toBe("Lab | ARC");
  });

  it("sets a distinct 'Name | ARC' title on every main destination", async () => {
    quiet();
    const seen = new Map<string, string>();
    for (const id of ALL_IDS) {
      const a = renderAt(pathFor(id));
      await waitFor(() => expect(document.title).toBe(`${LABEL[id]} | ARC`));
      seen.set(id, document.title);
      a.unmount();
    }
    expect(new Set(seen.values()).size).toBe(ALL_IDS.length);
  });

  it("titles the Practice tabs by section", async () => {
    quiet();
    for (const [path, title] of [["/practice/interviews", "Interviews | ARC"], ["/practice/tracks/experience", "Experience | ARC"], ["/practice/tracks/communication", "Communication | ARC"], ["/practice", "Practice | ARC"]] as const) {
      const a = renderAt(path);
      await waitFor(() => expect(document.title).toBe(title));
      a.unmount();
    }
  });

  it("refines the title with the detail page's own heading once it has loaded", async () => {
    const ex = { id: "cw1", title: "Media component", category: "castwise", categoryLabel: "CastWise rebuilds", project: "P", order: 1, difficulty: "easy", estimatedMinutes: 10, fixture: false, objective: "o", requirements: "r", constraints: [], expectedBehaviour: "e", testScenarios: [], debuggingGuidance: "d", requirementChange: "c", explanationInstructions: "x", skills: [], warnings: { prerequisites: [], dependencies: [] }, state: { status: "not_started", checks: { independent: false, testing: false, debugging: false, requirementChange: false, explanation: false }, hintsUnlocked: 0, retryCount: 0, completionCount: 0, lastCompletedAt: null }, checkLabels: {}, hints: [], solution: null, solutionUnlocked: false, canComplete: false, missing: [], submissions: [], maxExplanationChars: 6000, aiAvailable: true } as unknown as LabExercise;
    installServer((m, p) => (p === "/lab/exercises/cw1" ? ok({ exercise: ex }) : undefined));
    renderAt("/lab/cw1");
    await waitFor(() => expect(document.title).toBe("Media component | ARC"));
  });

  it("keeps a sensible title on the sign-in page and on an unknown route", async () => {
    installServer(() => err(401, "unauthenticated", "Not signed in"));
    const a = renderAt("/login");
    await waitFor(() => expect(document.title).toBe("Sign in | ARC"));
    a.unmount();
    quiet();
    renderAt("/definitely/not/a/page");
    await waitFor(() => expect(document.title).toBe("Page not found | ARC"));
  });
});

describe("A11Y-01: route announcements", () => {
  it("announces a route change politely, once, without moving focus, and not on the first load", async () => {
    quiet();
    renderAt("/dashboard");
    const region = await screen.findByTestId("route-announcer");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveAttribute("aria-atomic", "true");
    expect(region).toHaveClass("sr-only");
    expect(region).toHaveTextContent(""); // the first load is announced by the browser
    const link = screen.getByRole("link", { name: "Lab" });
    link.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(region).toHaveTextContent("Navigated to Lab"));
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Lab" })); // existing focus behaviour is preserved
  });

  it("does not announce for query changes or ordinary updates on the same page", async () => {
    installServer((m, p) => (p.startsWith("/lab/exercises") ? ok({ items: [], summary: [], recommendedId: null, aiAvailable: true, skills: [] }) : undefined));
    renderAt("/lab");
    const region = await screen.findByTestId("route-announcer");
    expect(region).toHaveTextContent("");
    await userEvent.selectOptions(await screen.findByLabelText("Category"), "company-1"); // URL query changes only
    expect(region).toHaveTextContent("");
    await userEvent.keyboard("{Tab}");
    expect(region).toHaveTextContent("");
  });
});

describe("LAB-02: the completion status keeps its icon", () => {
  const ex = (over: Record<string, unknown>) => ({ id: "cw1", title: "Media component", category: "castwise", categoryLabel: "CastWise rebuilds", project: "Media player", order: 1, difficulty: "medium", estimatedMinutes: 60, fixture: false, objective: "o", requirements: "r", constraints: [], expectedBehaviour: "e", testScenarios: [], debuggingGuidance: "d", requirementChange: "c", explanationInstructions: "x", skills: [], warnings: { prerequisites: [], dependencies: [] }, state: { status: "completed", checks: { independent: true, testing: true, debugging: true, requirementChange: true, explanation: true }, hintsUnlocked: 0, retryCount: 0, completionCount: 1, lastCompletedAt: "2026-12-24T07:00:00Z" }, checkLabels: {}, hints: [], solution: "# S", solutionUnlocked: true, canComplete: false, missing: [], submissions: [], maxExplanationChars: 6000, aiAvailable: true, ...over } as unknown as LabExercise);
  it.each([320, 390, 768])("%i px: icon and status text share one inline element; difficulty and duration wrap on their own", async (w) => {
    setViewport(w);
    installServer((m, p) => (p === "/lab/exercises/cw1" ? ok({ exercise: ex({}) }) : undefined));
    renderAt("/lab/cw1");
    const header = (await screen.findByRole("heading", { level: 1, name: "Media component" })).ownerDocument.querySelector("[data-meta=header]") as HTMLElement;
    const status = header.querySelector("[data-meta=status]") as HTMLElement;
    const size = header.querySelector("[data-meta=size]") as HTMLElement;
    expect(status.className).toContain("inline-flex");
    expect(status.querySelector("svg")).not.toBeNull(); // the icon lives inside the status element
    expect(status.textContent).toBe("Completed 24 Dec 2026");
    expect(size.textContent).toBe("medium · about 60 min");
    expect(status.contains(size)).toBe(false);
    expect(header.className).toContain("flex-wrap");
    expect(size.className).toContain("min-w-0");
    expect(header.querySelector("svg")!.closest("[data-meta=status]")).toBe(status);
  });
  it("shows 'Completed before' while practising again, with the icon still attached to the status", async () => {
    installServer((m, p) => (p === "/lab/exercises/cw1" ? ok({ exercise: ex({ state: { status: "in_progress", checks: { independent: false, testing: false, debugging: false, requirementChange: false, explanation: false }, hintsUnlocked: 0, retryCount: 1, completionCount: 1, lastCompletedAt: "2026-12-24T07:00:00Z" } }) }) : undefined));
    renderAt("/lab/cw1");
    const header = (await screen.findByRole("heading", { level: 1, name: "Media component" })).ownerDocument.querySelector("[data-meta=header]") as HTMLElement;
    expect(header.querySelector("[data-meta=status]")!.textContent).toBe("In progress");
    expect(within(header).getByText("Completed before")).toBeInTheDocument();
  });
});
