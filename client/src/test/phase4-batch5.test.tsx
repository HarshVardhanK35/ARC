import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LabExercise, LabList, LabListItem } from "../lib/lab";
import { DESKTOP, MOBILE, TABLET, setViewport } from "./viewport";
import { calls, err, installServer, ok, renderAt } from "./practiceHelpers";

beforeAll(async () => {
  configure({ asyncUtilTimeout: 4000 });
  await import("../components/lesson/MarkdownView");
}, 60_000);
beforeEach(() => {
  localStorage.clear();
  setViewport(DESKTOP);
});
afterEach(() => vi.unstubAllGlobals());

const item = (over: Partial<LabListItem> = {}): LabListItem => ({
  id: "cw1", title: "Media component", category: "castwise", project: "Media player", order: 1, difficulty: "medium", estimatedMinutes: 90, status: "not_started", checksDone: 0, hintsUnlocked: 0, retryCount: 0,
  completedBefore: false, fixture: false, recommended: false, warningCount: 0, skills: [{ id: "js", title: "JavaScript" }], ...over,
});
const list = (over: Partial<LabList> = {}): LabList => ({
  items: [item({ recommended: true, warningCount: 2 }), item({ id: "wp1", title: "Cart feature", category: "company-1", project: "Retail cart", status: "in_progress", checksDone: 3, hintsUnlocked: 1 }), item({ id: "g1", title: "Utility", category: "general", project: "Utilities", status: "completed", completedBefore: true })],
  summary: [
    { category: "castwise", label: "CastWise rebuilds", total: 2, completed: 0, unpublished: 1, projects: [{ project: "Media player", total: 2, completed: 0 }] },
    { category: "company-1", label: "Company 1 rebuilds", total: 1, completed: 0, unpublished: 0, projects: [{ project: "Retail cart", total: 1, completed: 0 }] },
    { category: "general", label: "General engineering", total: 1, completed: 1, unpublished: 0, projects: [{ project: "Utilities", total: 1, completed: 1 }] },
  ],
  recommendedId: "cw1", aiAvailable: true, skills: [{ id: "js", title: "JavaScript" }, { id: "git", title: "Git" }], ...over,
});
const checks = (over: Partial<LabExercise["state"]["checks"]> = {}) => ({ independent: false, testing: false, debugging: false, requirementChange: false, explanation: false, ...over });
const ex = (over: Partial<LabExercise> = {}): LabExercise => ({
  id: "cw1", title: "Media component", category: "castwise", categoryLabel: "CastWise rebuilds", project: "Media player", order: 1, difficulty: "medium", estimatedMinutes: 90, fixture: false,
  objective: "Build a small component.", requirements: "Requirement text here.", constraints: ["No libraries"], expectedBehaviour: "Expected behaviour text.",
  testScenarios: [{ kind: "positive", name: "Happy", description: "Valid", expected: "Works" }, { kind: "negative", name: "Bad", description: "Invalid", expected: "Rejected" }, { kind: "edge", name: "Empty", description: "Nothing", expected: "Handled" }],
  debuggingGuidance: "Start from the symptom.", requirementChange: "Add one change.", explanationInstructions: "Explain your approach.",
  skills: [{ id: "js", title: "JavaScript", status: "active", link: "/learning/js/t1" }],
  warnings: { prerequisites: [{ id: "git", title: "Git", status: "not_started", link: "/curriculum" }], dependencies: [{ id: "cw0", title: "Earlier exercise" }] },
  state: { status: "in_progress", checks: checks(), hintsUnlocked: 0, retryCount: 0, completionCount: 0, lastCompletedAt: null },
  checkLabels: { independent: "I implemented this independently in my own editor", testing: "I tested positive, negative and edge cases", debugging: "I diagnosed and fixed problems independently", requirementChange: "I implemented the small requirement change", explanation: "My written explanation was evaluated" },
  hints: [], solution: null, solutionUnlocked: false, canComplete: false, missing: ["independent", "testing", "debugging", "requirementChange", "explanation"],
  submissions: [], maxExplanationChars: 6000, aiAvailable: true, ...over,
});

describe("Lab navigation", () => {
  const empty = () => installServer((m, p) => (p.startsWith("/lab/exercises") ? ok(list({ items: [] })) : undefined));
  it("desktop: Lab is a top-level tab between Practice and Assessments, not hidden inside Practice", async () => {
    empty();
    renderAt("/lab");
    const nav = await screen.findByRole("navigation", { name: /primary/i });
    const names = within(nav).getAllByRole("link").map((l) => l.textContent);
    expect(names.indexOf("Lab")).toBe(names.indexOf("Practice") + 1);
    expect(within(nav).getByRole("link", { name: "Lab" })).toHaveAttribute("href", "/lab");
    expect(within(nav).getByRole("link", { name: "Lab" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("navigation", { name: "Practice sections" })).not.toBeInTheDocument();
  });
  it("tablet launcher and mobile menu include Lab", async () => {
    setViewport(TABLET);
    empty();
    const a = renderAt("/dashboard");
    await userEvent.click(await screen.findByRole("button", { name: "All sections" }));
    expect(within(screen.getByRole("region", { name: "All sections" })).getByRole("link", { name: "Lab" })).toHaveAttribute("href", "/lab");
    a.unmount();
    setViewport(MOBILE);
    renderAt("/dashboard");
    await userEvent.click(await screen.findByRole("button", { name: "Open menu" }));
    expect(within(screen.getByRole("dialog", { name: "Menu" })).getByRole("link", { name: "Lab" })).toHaveAttribute("href", "/lab");
  });
});

describe("Lab page", () => {
  it("shows category and project progress, the recommended next exercise, warnings and the unpublished distinction", async () => {
    installServer((m, p) => (p.startsWith("/lab/exercises") ? ok(list()) : undefined));
    renderAt("/lab");
    const prog = await screen.findByRole("region", { name: "Lab progress" });
    expect(within(prog).getByText("0 of 2 completed")).toBeInTheDocument();
    expect(within(prog).getByText("1 more not published yet")).toBeInTheDocument(); // its own line, apart from the count
    expect(within(prog).getByText("1 of 1 completed")).toBeInTheDocument();
    expect(within(prog).getByText("Media player")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Recommended next" })).getByRole("link", { name: "Open recommended exercise" })).toHaveAttribute("href", "/lab/cw1");
    const cw = screen.getByRole("region", { name: "CastWise rebuilds" });
    expect(within(cw).getByText("2 warnings")).toBeInTheDocument();
    expect(within(cw).getByText("Recommended next")).toBeInTheDocument();
    const wp = screen.getByRole("region", { name: "Company 1 rebuilds" });
    expect(within(wp).getByText("In progress")).toBeInTheDocument();
    expect(within(wp).getByText("Checks 3/5 · Hints 1/3")).toBeInTheDocument();
    expect(within(wp).getByText("medium · 90 min")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "General engineering" })).getByText(/Completed/)).toBeInTheDocument();
    expect(within(wp).getByRole("link", { name: "Open Cart feature" })).toHaveAttribute("href", "/lab/wp1");
  });

  it.each([["mobile", MOBILE], ["tablet", TABLET], ["desktop", DESKTOP]] as const)("compact rows: title alone, size and status together, progress and warnings together, nothing lost (%s)", async (_n, w) => {
    setViewport(w);
    installServer((m, p) => (p.startsWith("/lab/exercises") ? ok(list({ items: [item({ id: "cw1", title: "A very long exercise title that must wrap rather than clip or overflow the row", status: "in_progress", completedBefore: true, retryCount: 2, recommended: true, warningCount: 1, checksDone: 4, hintsUnlocked: 3 })] })) : undefined));
    renderAt("/lab");
    const link = await screen.findByRole("link", { name: /^Open A very long exercise title/ });
    const row = link.closest("li") as HTMLElement;
    const q = (sel: string) => row.querySelector(sel) as HTMLElement;
    expect(q("[data-row=title]").textContent).toContain("A very long exercise title"); // the title has its own line
    expect(q("[data-row=title]").className).toContain("break-words");
    expect(q("[data-row=primary]").contains(q("[data-meta=size]"))).toBe(true);
    expect(q("[data-row=primary]").contains(q("[data-meta=status]"))).toBe(true);
    expect(q("[data-meta=size]").textContent).toBe("medium · 90 min");
    expect(q("[data-meta=status]").textContent).toBe("In progress · Completed before");
    expect(q("[data-row=secondary]").contains(q("[data-meta=progress]"))).toBe(true);
    expect(q("[data-row=secondary]").contains(q("[data-meta=tags]"))).toBe(true);
    expect(q("[data-meta=progress]").textContent).toBe("Checks 4/5 · Hints 3/3 · Practised again 2×"); // compact notation, retry count kept
    expect(within(q("[data-meta=tags]")).getByText("Recommended next")).toBeInTheDocument();
    expect(within(q("[data-meta=tags]")).getByText("1 warning")).toBeInTheDocument();
    // below 768 px the groups sit at opposite ends and the button is full width; from 768 px they read left to right and the button is right-aligned and centred
    expect(row.className).toContain("flex-col");
    expect(row.className).toContain("tablet:flex-row");
    expect(row.className).toContain("tablet:items-center");
    for (const r of ["primary", "secondary"]) {
      expect(q(`[data-row=${r}]`).className).toContain("flex-wrap"); // natural wrapping, no overflow
      expect(q(`[data-row=${r}]`).className).toContain("justify-between");
      expect(q(`[data-row=${r}]`).className).toContain("tablet:justify-start");
    }
    expect(link.className).toMatch(/\bw-full\b/);
    expect(link.className).toContain("tablet:w-auto");
    expect(link.className).toContain("tablet:flex-none");
    expect(link.className).toMatch(/min-h-11/); // touch target kept
    // the category cards keep their alignment correction
    const cards = screen.getByRole("region", { name: "Lab progress" });
    const reserved = [...cards.querySelectorAll("[data-meta=unpublished]")] as HTMLElement[];
    expect(reserved.every((n) => n.className.includes("tablet:min-h-9"))).toBe(true);
    expect((within(cards).getByText("Media player").closest("li") as HTMLElement).className).toContain("grid-cols-[minmax(0,1fr)_auto]");
  });

  it("omits the tag group when there is nothing to show and keeps plain statuses short", async () => {
    installServer((m, p) => (p.startsWith("/lab/exercises") ? ok(list({ items: [item({ id: "cw1", title: "Plain", status: "not_started" })] })) : undefined));
    renderAt("/lab");
    const row = (await screen.findByRole("link", { name: "Open Plain" })).closest("li") as HTMLElement;
    expect(row.querySelector("[data-meta=tags]")).toBeNull();
    expect(row.querySelector("[data-meta=status]")!.textContent).toBe("Not started");
    expect(row.querySelector("[data-meta=progress]")!.textContent).toBe("Checks 0/5 · Hints 0/3");
  });

  it("filters by category, skill and status through the URL and the server", async () => {
    installServer((m, p) => (p.startsWith("/lab/exercises") ? ok(list()) : undefined));
    renderAt("/lab");
    await screen.findByRole("region", { name: "Lab progress" });
    await userEvent.selectOptions(screen.getByLabelText("Category"), "company-1");
    await waitFor(() => expect(calls.some((c) => c.path === "/lab/exercises?category=company-1")).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText("Skill"), "git");
    await waitFor(() => expect(calls.some((c) => c.path === "/lab/exercises?category=company-1&skill=git")).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText("Status"), "completed");
    await waitFor(() => expect(calls.some((c) => c.path === "/lab/exercises?category=company-1&skill=git&status=completed")).toBe(true));
  });

  it("shows empty, filtered-empty and error states with Retry", async () => {
    installServer((m, p) => (p.startsWith("/lab/exercises") ? ok(list({ items: [], summary: [] })) : undefined));
    const a = renderAt("/lab");
    expect(await screen.findByText("No Lab exercises published yet")).toBeInTheDocument();
    a.unmount();
    vi.unstubAllGlobals();
    installServer((m, p) => (p.startsWith("/lab/exercises") ? ok(list({ items: [] })) : undefined));
    const b = renderAt("/lab?category=company-1");
    expect(await screen.findByText("No exercises match these filters")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
    b.unmount();
    vi.unstubAllGlobals();
    let n = 0;
    installServer((m, p) => (p.startsWith("/lab/exercises") ? (++n === 1 ? err(500, "server_error", "Boom") : ok(list())) : undefined));
    renderAt("/lab");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the Lab");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("region", { name: "Lab progress" })).toBeInTheDocument();
  });
});

describe("Lab workspace", () => {
  const serve = (state: { cur: LabExercise }, onCall?: (m: string, p: string, b: any) => ReturnType<typeof ok> | undefined) => installServer((m, p, b) => onCall?.(m, p, b) ?? (p === "/lab/exercises/cw1" ? ok({ exercise: state.cur }) : undefined));

  it("shows the statement, scenarios, persistent prerequisite warnings with statuses and links, and never blocks the exercise", async () => {
    serve({ cur: ex() });
    renderAt("/lab/cw1");
    expect(await screen.findByRole("heading", { level: 1, name: "Media component" })).toBeInTheDocument();
    const note = screen.getByRole("note", { name: "Prerequisite warnings" });
    expect(within(note).getByText("You can still do this exercise.")).toBeInTheDocument();
    expect(within(note).getByRole("link", { name: "Git" })).toHaveAttribute("href", "/curriculum");
    expect(note).toHaveTextContent("Git (Not started)");
    expect(within(note).getByRole("link", { name: "Earlier exercise" })).toHaveAttribute("href", "/lab/cw0");
    expect(screen.getByRole("link", { name: "JavaScript" })).toHaveAttribute("href", "/learning/js/t1");
    expect(await screen.findByText("Requirement text here.")).toBeInTheDocument();
    expect(await screen.findByText("Expected behaviour text.")).toBeInTheDocument();
    expect(screen.getByText("Positive")).toBeInTheDocument();
    expect(screen.getByText("Negative")).toBeInTheDocument();
    expect(screen.getByText("Edge case")).toBeInTheDocument();
    expect(screen.getByText(/ARC does not run, review or verify your code/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show hint 1" })).toBeEnabled();
    expect(screen.getAllByRole("checkbox").every((c) => !(c as HTMLInputElement).disabled)).toBe(true);
  });

  it("unlocks hints one at a time and shows only the unlocked ones", async () => {
    const s = { cur: ex() };
    serve(s, (m, p, b) => {
      if (p === "/lab/exercises/cw1") return ok({ exercise: s.cur });
      if (p === "/lab/exercises/cw1/hints/next") {
        s.cur = ex({ hints: Array.from({ length: b.level }, (_, i) => `Hint text ${i + 1}`), state: { ...s.cur.state, hintsUnlocked: b.level } });
        return ok({ exercise: s.cur });
      }
      return undefined;
    });
    renderAt("/lab/cw1");
    await userEvent.click(await screen.findByRole("button", { name: "Show hint 1" }));
    expect(await screen.findByText("Hint text 1")).toBeInTheDocument();
    expect(screen.queryByText("Hint text 2")).not.toBeInTheDocument();
    expect(screen.getByText(/1 of 3 used/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show hint 2" }));
    await userEvent.click(await screen.findByRole("button", { name: "Show hint 3" }));
    expect(await screen.findByText("Hint text 3")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show hint/ })).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path === "/lab/exercises/cw1/hints/next").map((c) => c.body.level)).toEqual([1, 2, 3]);
  });

  it("persists a self-attested check, and enables completion only when all five are satisfied", async () => {
    const s = { cur: ex() };
    serve(s, (m, p, b) => {
      if (p === "/lab/exercises/cw1") return ok({ exercise: s.cur });
      if (p === "/lab/exercises/cw1/checks") {
        s.cur = ex({ state: { ...s.cur.state, checks: { ...s.cur.state.checks, [b.check]: b.value } } });
        return ok({ exercise: s.cur });
      }
      return undefined;
    });
    renderAt("/lab/cw1");
    const done = await screen.findByRole("button", { name: "Mark exercise completed" });
    expect(done).toBeDisabled();
    expect(screen.getByText("All five checks are required.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "I tested positive, negative and edge cases" }));
    await waitFor(() => expect(calls.find((c) => c.path === "/lab/exercises/cw1/checks")?.body).toEqual({ check: "testing", value: true }));
    expect(await screen.findByRole("checkbox", { name: "I tested positive, negative and edge cases" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Mark exercise completed" })).toBeDisabled();
  });

  it("evaluates a written explanation: score and feedback appear, the fifth check turns on, a low score still counts", async () => {
    const s = { cur: ex({ state: { status: "in_progress", checks: checks({ independent: true, testing: true, debugging: true, requirementChange: true }), hintsUnlocked: 0, retryCount: 0, completionCount: 0, lastCompletedAt: null } }) };
    serve(s, (m, p, b) => {
      if (p === "/lab/exercises/cw1") return ok({ exercise: s.cur });
      if (p === "/lab/exercises/cw1/submissions") {
        const submission = { id: "s1", attempt: 1, explanation: b.explanation, status: "evaluated" as const, createdAt: "2026-12-24T06:00:00Z", evaluatedAt: null, evaluation: { score: 12, dimensions: { accuracy: 1, reasoning: 2 }, summary: "Thin explanation.", strengths: ["Honest"], mistakes: ["Wrong queue"], gaps: ["No testing detail"], improvements: ["Explain the edge case"] } };
        s.cur = ex({ state: { ...s.cur.state, checks: { ...s.cur.state.checks, explanation: true } }, canComplete: true, missing: [], submissions: [submission] });
        return ok({ submission, exercise: s.cur });
      }
      if (p === "/lab/exercises/cw1/complete") {
        s.cur = ex({ state: { ...s.cur.state, status: "completed", completionCount: 1, lastCompletedAt: "2026-12-24T07:00:00Z" }, solution: "# Solution\n\nREFERENCE BODY", solutionUnlocked: true, submissions: s.cur.submissions, canComplete: false, missing: [] });
        return ok({ exercise: s.cur });
      }
      return undefined;
    });
    renderAt("/lab/cw1");
    expect(await screen.findByText(/Locked until all five checks/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Your explanation/), "I used a queue.");
    await userEvent.click(screen.getByRole("button", { name: "Submit for evaluation" }));
    expect(await screen.findByText(/Score 12/)).toBeInTheDocument();
    expect(screen.getByText(/not a pass mark/)).toBeInTheDocument();
    for (const t of ["Thin explanation.", "Honest", "Wrong queue", "No testing detail", "Explain the edge case", "Technical accuracy"]) expect(screen.getByText(t)).toBeInTheDocument();
    expect(screen.getByLabelText(/Your explanation/)).toHaveValue("");
    const btn = screen.getByRole("button", { name: "Mark exercise completed" });
    await waitFor(() => expect(btn).toBeEnabled());
    await userEvent.click(btn);
    expect(await screen.findByText("REFERENCE BODY")).toBeInTheDocument(); // unlocked, whatever the score
    expect(screen.queryByText(/Locked until/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Practise again" })).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/lab/exercises/cw1/complete")?.body).toEqual({ confirmed: true });
  });

  it("keeps the explanation after a failed evaluation, says 'saved' once and retries with the same id", async () => {
    const ids: string[] = [];
    let n = 0;
    const s = { cur: ex() };
    serve(s, (m, p, b) => {
      if (p === "/lab/exercises/cw1") return ok({ exercise: s.cur });
      if (p === "/lab/exercises/cw1/submissions") {
        ids.push(b.clientSubmissionId);
        if (++n === 1) return { status: 502, body: { error: { code: "ai_invalid_response", message: "The evaluation could not be read. Your answer is saved; try again.", requestId: "r" }, exercise: ex({ submissions: [{ id: "s1", attempt: 1, explanation: b.explanation, status: "pending", createdAt: null, evaluatedAt: null, evaluation: null }] }) } };
        return ok({ submission: { id: "s1", attempt: 1, explanation: b.explanation, status: "evaluated", createdAt: null, evaluatedAt: null, evaluation: { score: 70, dimensions: {}, summary: "Fine.", mistakes: [], improvements: [] } }, exercise: ex() });
      }
      return undefined;
    });
    renderAt("/lab/cw1");
    await userEvent.type(await screen.findByLabelText(/Your explanation/), "My explanation");
    await userEvent.click(screen.getByRole("button", { name: "Submit for evaluation" }));
    const alert = await screen.findByRole("alert");
    expect((alert.textContent ?? "").match(/saved/gi)).toHaveLength(1);
    expect(screen.getByLabelText(/Your explanation/)).toHaveValue("My explanation");
    expect(await screen.findByText(/Saved, not evaluated yet/)).toBeInTheDocument(); // the stored attempt is visible
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(ids).toHaveLength(2));
    expect(ids[1]).toBe(ids[0]);
  });

  it("practise again asks for confirmation and keeps the solution visible", async () => {
    const s = { cur: ex({ state: { status: "completed", checks: checks({ independent: true, testing: true, debugging: true, requirementChange: true, explanation: true }), hintsUnlocked: 2, retryCount: 0, completionCount: 1, lastCompletedAt: "2026-12-24T07:00:00Z" }, solution: "# Sol\n\nKEPT SOLUTION", solutionUnlocked: true, missing: [], hints: ["h1", "h2"] }) };
    serve(s, (m, p) => {
      if (p === "/lab/exercises/cw1") return ok({ exercise: s.cur });
      if (p === "/lab/exercises/cw1/retry") {
        s.cur = ex({ state: { status: "in_progress", checks: checks(), hintsUnlocked: 2, retryCount: 1, completionCount: 1, lastCompletedAt: "2026-12-24T07:00:00Z" }, solution: "# Sol\n\nKEPT SOLUTION", solutionUnlocked: true, hints: ["h1", "h2"] });
        return ok({ exercise: s.cur });
      }
      return undefined;
    });
    renderAt("/lab/cw1");
    expect(await screen.findByText("KEPT SOLUTION")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Practise again" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("kept");
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Practise again" }));
    expect(await screen.findByRole("button", { name: "Mark exercise completed" })).toBeDisabled();
    expect(screen.getByText("KEPT SOLUTION")).toBeInTheDocument(); // never relocked during a retry
    expect(screen.getByText("Completed before")).toBeInTheDocument();
  });

  it("shows a conflict's refreshed state, a not-available message and an error with Retry", async () => {
    const s = { cur: ex() };
    serve(s, (m, p) => (p === "/lab/exercises/cw1/hints/next" ? { status: 409, body: { error: { code: "hint_out_of_order", message: "That hint is not the next one. The exercise was refreshed.", requestId: "r" }, exercise: ex({ hints: ["Fresh hint"], state: { ...s.cur.state, hintsUnlocked: 1 } }) } } : p === "/lab/exercises/cw1" ? ok({ exercise: s.cur }) : undefined));
    const a = renderAt("/lab/cw1");
    await userEvent.click(await screen.findByRole("button", { name: "Show hint 1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The exercise was refreshed");
    expect(screen.getByText("Fresh hint")).toBeInTheDocument();
    a.unmount();
    vi.unstubAllGlobals();
    installServer(() => undefined);
    const b = renderAt("/lab/missing");
    expect(await screen.findByText("This exercise is not available.")).toBeInTheDocument();
    b.unmount();
    vi.unstubAllGlobals();
    let n = 0;
    installServer((m, p) => (p === "/lab/exercises/cw1" ? (++n === 1 ? err(500, "server_error", "Boom") : ok({ exercise: ex() })) : undefined));
    renderAt("/lab/cw1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this exercise");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Media component" })).toBeInTheDocument();
  });

  it("is usable on mobile: full-width primary actions and no horizontal-only controls", async () => {
    setViewport(MOBILE);
    serve({ cur: ex({ canComplete: true, missing: [] }) });
    renderAt("/lab/cw1");
    expect((await screen.findByRole("button", { name: "Mark exercise completed" })).className).toContain("max-[767px]:w-full");
    expect(screen.getByRole("button", { name: "Submit for evaluation" }).className).toContain("max-[767px]:w-full");
  });
});
