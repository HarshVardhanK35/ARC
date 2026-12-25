import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Plan, PlanTask, RevisionDetail, RevisionItem, RevisionList, RevisionSummary } from "../lib/schedule";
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

const rev = (over: Partial<RevisionItem> & { id: string }): RevisionItem => ({
  topic: { id: "t1", title: "Branching and merging" }, skill: { id: "git", title: "Git" }, cycle: 5, dueDate: "2026-12-23", originalDueDate: "2026-12-23", rescheduled: false, state: "due", completedAt: null, daysLate: 0, minutes: 10, ...over,
});
const summaryOf = (over: Partial<RevisionSummary> = {}): RevisionSummary => ({ today: "2026-12-23", overdue: 0, due: 0, oldest: null, nextDueDate: null, ...over });
const list = (items: RevisionItem[], over: Partial<RevisionList["counts"]> = {}): RevisionList => {
  const n = (s: string) => items.filter((i) => i.state === s).length;
  return { today: "2026-12-23", windowDays: 14, counts: { overdue: n("overdue"), due: n("due"), upcoming: n("upcoming"), upcomingShown: n("upcoming"), suspended: n("suspended"), completed: n("completed"), ...over }, items };
};
const detail = (over: Partial<RevisionDetail> = {}): RevisionDetail => ({
  ...rev({ id: "r1", topic: { id: "js.v", title: "Values and Variables" }, skill: { id: "js", title: "JavaScript" }, cycle: 3 }),
  today: "2026-12-23", history: [],
  revision: { keyConcepts: "Key concept body.", syntax: "```js\nconst a = 1;\n```", mistakes: "A common mistake.", questions: [{ q: "What is `let`?", a: "A reassignable binding." }, { q: "Second question?", a: "Second answer." }] },
  links: { lesson: { skillId: "js", topicId: "js.v" }, exercises: 4, assessments: 1 }, ...over,
});
const task = (over: Partial<PlanTask> & { key: string }): PlanTask => ({
  kind: "lesson", title: "Lesson: Closures", skill: { id: "js", title: "JavaScript" }, topic: { id: "js.c", title: "Closures" }, minutes: 15, state: "not_started", reopened: false, isNew: false, plannedDate: null, originalDate: null, link: "/learning/js/js.c", ...over,
});
const plan = (over: Partial<Plan> = {}): Plan => ({ date: "2026-12-23", activeSkill: { id: "js", title: "JavaScript", dual: false }, overdueRevisions: [], todayRevisions: [], today: { stage: null, tasks: [] }, upNext: [], contentUpdates: [], scheduledLater: [], ...over });

describe("navigation badge and reminder banner", () => {
  const withSummary = (s: RevisionSummary) => installServer((m, p) => (p === "/revisions/summary" ? ok(s) : p === "/plan" ? ok(plan()) : undefined));

  it.each([["desktop", DESKTOP], ["tablet", TABLET], ["mobile", MOBILE]] as const)("shows an announced danger count on the Revision tab (%s)", async (_n, w) => {
    setViewport(w);
    withSummary(summaryOf({ overdue: 2, due: 1, oldest: { topic: "Git", daysLate: 5 } }));
    renderAt("/dashboard");
    const link = await screen.findByRole("link", { name: /Revision.*3 revisions due, 2 overdue/ });
    expect(link).toHaveAttribute("href", "/revision");
    expect(within(link).getByText("3")).toHaveClass("text-arc-danger");
  });

  it("is neutral when only today's revisions exist and hidden at zero", async () => {
    withSummary(summaryOf({ due: 2 }));
    const a = renderAt("/dashboard");
    const link = await screen.findByRole("link", { name: /Revision.*2 revisions due, 0 overdue/ });
    expect(within(link).getByText("2")).not.toHaveClass("text-arc-danger");
    a.unmount();
    vi.unstubAllGlobals();
    withSummary(summaryOf());
    renderAt("/dashboard");
    expect(await screen.findByRole("link", { name: "Revision" })).toBeInTheDocument();
  });

  it("shows a non-dismissible reminder on the Schedule with the oldest item", async () => {
    withSummary(summaryOf({ overdue: 2, due: 3, oldest: { topic: "Branching and merging", daysLate: 5 } }));
    renderAt("/schedule");
    expect(await screen.findByText("2 revisions overdue, 3 due today")).toBeInTheDocument();
    expect(screen.getByText("Oldest: Branching and merging, 5 days late.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /dismiss|close/i })).not.toBeInTheDocument();
  });

  it("words a due-only reminder", async () => {
    withSummary(summaryOf({ due: 1 }));
    renderAt("/schedule");
    expect(await screen.findByText("1 revision due today")).toBeInTheDocument();
    expect(screen.getByText("Nothing is overdue.")).toBeInTheDocument();
  });
});

describe("Revision list", () => {
  const items = [
    rev({ id: "o1", state: "overdue", dueDate: "2026-12-18", originalDueDate: "2026-12-18", daysLate: 5 }),
    rev({ id: "o2", topic: { id: "t2", title: "Rebasing safely" }, cycle: 4, state: "overdue", dueDate: "2026-12-21", originalDueDate: "2026-12-19", rescheduled: true, daysLate: 2 }),
    rev({ id: "d1", topic: { id: "js.v", title: "Values and Variables" }, skill: { id: "js", title: "JavaScript" }, cycle: 3, state: "due" }),
    rev({ id: "u1", topic: { id: "t3", title: "Tags and releases" }, cycle: 5, state: "upcoming", dueDate: "2026-12-30", originalDueDate: "2026-12-30" }),
    rev({ id: "s1", topic: { id: "js.t", title: "Types and values" }, skill: { id: "js", title: "JavaScript" }, cycle: 2, state: "suspended", dueDate: "2026-12-22", originalDueDate: "2026-12-22" }),
    rev({ id: "c1", topic: { id: "js.v", title: "Values and Variables" }, skill: { id: "js", title: "JavaScript" }, cycle: 2, state: "completed", completedAt: "2026-12-21T05:00:00Z", dueDate: "2026-12-21", originalDueDate: "2026-12-21" }),
  ];
  const serve = (l: RevisionList | ((path: string) => RevisionList), extra?: (m: string, p: string, b: unknown) => ReturnType<typeof ok> | undefined) =>
    installServer((m, p, b) => extra?.(m, p, b) ?? (p.startsWith("/revisions?") || p === "/revisions" ? ok(typeof l === "function" ? l(p) : l) : p === "/revisions/summary" ? ok(summaryOf({ overdue: 2, due: 1, oldest: { topic: "Branching and merging", daysLate: 5 } })) : undefined));

  it("orders overdue, due today and upcoming, with late days, original dates and the Rescheduled tag", async () => {
    serve(list(items));
    renderAt("/revision");
    const overdue = await screen.findByRole("region", { name: "Overdue" });
    const rows = within(overdue).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Branching and merging");
    expect(rows[0]).toHaveTextContent("Git · Revision 5 of 6 · Due 18 Dec 2026");
    expect(rows[0]).toHaveTextContent("Overdue · 5 days late");
    expect(rows[1]).toHaveTextContent("Originally due 19 Dec 2026");
    expect(rows[1]).toHaveTextContent("Rescheduled");
    expect(within(screen.getByRole("region", { name: "Due today" })).getByText("Values and Variables")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Upcoming" })).getByText("Tags and releases")).toBeInTheDocument();
    const order = ["Overdue", "Due today", "Upcoming"].map((n) => screen.getByRole("region", { name: n }));
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(rows[0]).getByRole("link", { name: "Start revision" })).toHaveAttribute("href", "/revision/o1");
  });

  it("keeps suspended and completed history in disclosures and never offers to start them", async () => {
    serve(list(items));
    renderAt("/revision");
    const sus = await screen.findByRole("button", { name: /Suspended/ });
    expect(sus).toHaveAttribute("aria-expanded", "false");
    expect(sus).toHaveTextContent("Lesson marked as not completed");
    await userEvent.click(sus);
    expect(screen.getByText("Types and values")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Completed/ }));
    expect(screen.getByText(/on 21 Dec 2026/)).toBeInTheDocument();
    const startLinks = screen.getAllByRole("link", { name: "Start revision" }).map((a) => a.getAttribute("href"));
    expect(startLinks).not.toContain("/revision/s1");
    expect(startLinks).not.toContain("/revision/c1");
  });

  it("limits upcoming to the 14-day window and shows every future revision on request, grouped by month", async () => {
    const later = [rev({ id: "u2", state: "upcoming", dueDate: "2027-01-09", originalDueDate: "2027-01-09", cycle: 5 }), rev({ id: "u3", state: "upcoming", dueDate: "2027-02-02", originalDueDate: "2027-02-02", cycle: 6 })];
    serve((p) => (p.includes("upcoming=all") ? list([...items.filter((i) => i.state === "upcoming"), ...later]) : list(items.filter((i) => i.state === "upcoming"), { upcoming: 3, upcomingShown: 1 })));
    renderAt("/revision");
    expect(await screen.findByText("Next 14 days · 1")).toBeInTheDocument();
    expect(screen.getByText(/2 more after 30 Dec 2026/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show all upcoming (3)" }));
    expect(await screen.findByRole("heading", { name: "January 2027" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "February 2027" })).toBeInTheDocument();
    expect(calls.some((c) => c.path.includes("upcoming=all"))).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "January 2027" })).not.toBeInTheDocument());
  });

  it("reschedules through a dialog whose earliest date is today (IST) and refreshes", async () => {
    let l = list(items);
    serve(() => l, (m, p, b) => {
      if (m === "POST" && p === "/revisions/o1/reschedule") {
        l = list(items.map((i) => (i.id === "o1" ? { ...i, state: "upcoming" as const, dueDate: (b as { date: string }).date, rescheduled: true, daysLate: 0 } : i)));
        return ok({ revision: detail({ id: "o1" }) });
      }
      return undefined;
    });
    renderAt("/revision");
    await userEvent.click(await screen.findByRole("button", { name: "Reschedule Branching and merging, revision 5" }));
    const dialog = screen.getByRole("alertdialog", { name: "Reschedule revision" });
    const input = within(dialog).getByLabelText("New date (today or later)") as HTMLInputElement;
    expect(input.min).toBe("2026-12-23");
    expect(within(dialog).getByRole("button", { name: "Save date" })).toBeDisabled();
    await userEvent.type(input, "2026-12-30");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save date" }));
    await waitFor(() => expect(calls.find((c) => c.path === "/revisions/o1/reschedule")?.body).toEqual({ date: "2026-12-30" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(within(screen.getByRole("region", { name: "Overdue" })).queryByText("Branching and merging")).not.toBeInTheDocument();
  });

  it("explains a failed reschedule and keeps the dialog open", async () => {
    serve(list(items), (m, p) => (m === "POST" && p.endsWith("/reschedule") ? err(500, "server_error", "Boom") : undefined));
    renderAt("/revision");
    await userEvent.click(await screen.findByRole("button", { name: "Reschedule Branching and merging, revision 5" }));
    await userEvent.type(screen.getByLabelText("New date (today or later)"), "2026-12-30");
    await userEvent.click(screen.getByRole("button", { name: "Save date" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save. Boom The revision is still open.");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("the skill filter is full width on mobile (capped from tablet up) and uses the shared select styling", async () => {
    serve(list(items));
    renderAt("/revision");
    const select = await screen.findByLabelText("Skill");
    const label = select.closest("label") as HTMLElement;
    expect(label.className).toContain("w-full");
    expect(label.className).toContain("tablet:max-w-xs");
    expect(label.className).not.toMatch(/(^|\s)max-w-xs/);
    expect(select.className).toContain("w-full");
    expect(select.className).toContain("min-h-11");
    expect(select.className).toContain("desktop:min-h-10");
    expect(select.className).toContain("appearance-none");
  });

  it("filters by skill, and shows empty, caught-up and error states", async () => {
    serve((p) => (p.includes("skill=js") ? list(items.filter((i) => i.skill.id === "js")) : list(items)));
    const a = renderAt("/revision");
    await userEvent.selectOptions(await screen.findByLabelText("Skill"), "js");
    await waitFor(() => expect(calls.some((c) => c.path.includes("skill=js"))).toBe(true));
    a.unmount();
    vi.unstubAllGlobals();
    serve(list([]));
    const b = renderAt("/revision");
    expect(await screen.findByText("No revisions yet. They are scheduled when you complete a lesson.")).toBeInTheDocument();
    b.unmount();
    vi.unstubAllGlobals();
    serve(list([items[3]]));
    const c = renderAt("/revision");
    expect(await screen.findByText("All caught up")).toBeInTheDocument();
    c.unmount();
    vi.unstubAllGlobals();
    let fail = true;
    serve(() => list(items), (m, p) => (p.startsWith("/revisions") && p !== "/revisions/summary" && fail ? err(500, "server_error") : undefined));
    renderAt("/revision");
    expect(await screen.findByText("Could not load revisions")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("region", { name: "Overdue" })).toBeInTheDocument();
  });
});

describe("Revision session", () => {
  const serve = (d: RevisionDetail, extra?: (m: string, p: string, b: unknown) => ReturnType<typeof ok> | undefined) => installServer((m, p, b) => extra?.(m, p, b) ?? (p === `/revisions/${d.id}` ? ok({ revision: d }) : p === "/revisions/summary" ? ok(summaryOf({ due: 1 })) : undefined));

  it("shows the authored sections with answers hidden, and reveals and hides them individually and together", async () => {
    serve(detail());
    renderAt("/revision/r1");
    expect(await screen.findByRole("heading", { level: 1, name: "Values and Variables" })).toBeInTheDocument();
    for (const h of ["Key concepts", "Important syntax", "Common mistakes", "Recall questions"]) expect(screen.getByRole("heading", { level: 2, name: h })).toBeInTheDocument();
    expect(await screen.findByText("Key concept body.")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: "Show answer" });
    expect(buttons).toHaveLength(2);
    buttons.forEach((b) => expect(b).toHaveAttribute("aria-expanded", "false"));
    const a1 = document.getElementById(buttons[0].getAttribute("aria-controls")!)!;
    expect(a1).toHaveAttribute("hidden");
    await userEvent.click(buttons[0]);
    expect(buttons[0]).toHaveTextContent("Hide answer");
    expect(buttons[0]).toHaveAttribute("aria-expanded", "true");
    expect(a1).not.toHaveAttribute("hidden");
    expect(await within(a1).findByText("A reassignable binding.")).toBeInTheDocument();
    expect(document.getElementById(buttons[1].getAttribute("aria-controls")!)).toHaveAttribute("hidden");
    await userEvent.click(buttons[0]);
    expect(a1).toHaveAttribute("hidden");
    await userEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.getAllByRole("button", { name: "Hide answer" })).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Hide all" }));
    expect(screen.getAllByRole("button", { name: "Show answer" })).toHaveLength(2);
  });

  it("links to the full lesson, exercises and assessments with counts, hiding empty ones", async () => {
    serve(detail());
    const a = renderAt("/revision/r1");
    const nav = await screen.findByRole("navigation", { name: "Related" });
    expect(within(nav).getByRole("link", { name: "Open the full lesson" })).toHaveAttribute("href", "/learning/js/js.v");
    expect(within(nav).getByRole("link", { name: "Exercises for this topic (4)" })).toHaveAttribute("href", "/practice?topic=js.v");
    expect(within(nav).getByRole("link", { name: "Assessments for this topic (1)" })).toHaveAttribute("href", "/assessments?topic=js.v");
    a.unmount();
    vi.unstubAllGlobals();
    serve(detail({ links: { lesson: { skillId: "js", topicId: "js.v" }, exercises: 0, assessments: 0 } }));
    renderAt("/revision/r1");
    const n2 = await screen.findByRole("navigation", { name: "Related" });
    expect(within(n2).queryByRole("link", { name: /Exercises/ })).not.toBeInTheDocument();
    expect(within(n2).queryByRole("link", { name: /Assessments/ })).not.toBeInTheDocument();
  });

  it("completes through the explicit action, shows the completed state, and refreshes the badge data", async () => {
    let d = detail();
    serve(d, (m, p) => {
      if (m === "POST" && p === "/revisions/r1/complete") {
        d = detail({ state: "completed", completedAt: "2026-12-23T06:00:00Z" });
        return ok({ revision: d });
      }
      return p === "/revisions/r1" ? ok({ revision: d }) : undefined;
    });
    renderAt("/revision/r1");
    const bar = await screen.findByRole("region", { name: "Revision actions" });
    expect(bar).toHaveTextContent("Due today · 23 Dec 2026");
    await userEvent.click(within(bar).getByRole("button", { name: "Mark revision completed" }));
    expect(await within(bar).findByText(/Completed 23 Dec 2026/)).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/revisions/r1/complete")!.body).toEqual({ confirmed: true });
    expect(within(bar).queryByRole("button", { name: "Mark revision completed" })).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path === "/revisions/summary").length).toBeGreaterThan(1);
  });

  it("shows the overdue line, a failed completion, and a suspended note with no actions", async () => {
    serve(detail({ state: "overdue", daysLate: 5, dueDate: "2026-12-18" }), (m) => (m === "POST" ? err(500, "server_error", "Boom") : undefined));
    const a = renderAt("/revision/r1");
    const bar = await screen.findByRole("region", { name: "Revision actions" });
    expect(bar).toHaveTextContent("Overdue · 5 days late");
    await userEvent.click(within(bar).getByRole("button", { name: "Mark revision completed" }));
    expect(await within(bar).findByRole("alert")).toHaveTextContent("Could not save. Boom The revision is still open.");
    a.unmount();
    vi.unstubAllGlobals();
    serve(detail({ state: "suspended" }));
    renderAt("/revision/r1");
    expect(await screen.findByText(/suspended because the lesson is marked as not completed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark revision completed" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reschedule" })).not.toBeInTheDocument();
  });

  it("reschedules from the session with the dialog and keeps original dates visible", async () => {
    let d = detail({ dueDate: "2026-12-23", originalDueDate: "2026-12-21", rescheduled: true });
    serve(d, (m, p, b) => {
      if (m === "POST" && p === "/revisions/r1/reschedule") {
        d = { ...d, dueDate: (b as { date: string }).date, state: "upcoming" };
        return ok({ revision: d });
      }
      return p === "/revisions/r1" ? ok({ revision: d }) : undefined;
    });
    renderAt("/revision/r1");
    expect(await screen.findByText(/originally 21 Dec 2026/)).toBeInTheDocument();
    await userEvent.click(within(await screen.findByRole("region", { name: "Revision actions" })).getByRole("button", { name: "Reschedule" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Originally due 21 Dec 2026");
    await userEvent.type(within(dialog).getByLabelText("New date (today or later)"), "2026-12-29");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save date" }));
    await waitFor(() => expect(calls.find((c) => c.path === "/revisions/r1/reschedule")?.body).toEqual({ date: "2026-12-29" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("explains missing revision content, not-found and load errors", async () => {
    serve(detail({ revision: null }));
    const a = renderAt("/revision/r1");
    expect(await screen.findByText("Revision content is not available for this lesson yet. Open the full lesson to review it.")).toBeInTheDocument();
    a.unmount();
    vi.unstubAllGlobals();
    installServer((m, p) => (p === "/revisions/zz" ? err(404, "not_found") : undefined));
    const b = renderAt("/revision/zz");
    expect(await screen.findByText("This revision is not available.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Revision" })).toHaveAttribute("href", "/revision");
    b.unmount();
    vi.unstubAllGlobals();
    let fail = true;
    installServer((m, p) => (p === "/revisions/r1" ? (fail ? err(500, "server_error") : ok({ revision: detail() })) : undefined));
    renderAt("/revision/r1");
    expect(await screen.findByText("Could not load this revision")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Values and Variables" })).toBeInTheDocument();
  });

  it.each([["tablet", TABLET], ["mobile", MOBILE]] as const)("keeps the action bar flush and usable on %s", async (_n, w) => {
    setViewport(w);
    serve(detail());
    renderAt("/revision/r1");
    const bar = await screen.findByRole("region", { name: "Revision actions" });
    expect(bar.style.bottom).toBe(w === MOBILE ? "-24px" : "-32px");
    expect(bar.className).toMatch(/sticky/);
    expect(within(bar).getByRole("button", { name: "Mark revision completed" })).toBeInTheDocument();
  });
});

describe("Schedule", () => {
  const serve = (p0: Plan, extra?: (m: string, p: string, b: unknown) => ReturnType<typeof ok> | undefined) => installServer((m, p, b) => extra?.(m, p, b) ?? (p === "/plan" ? ok(p0) : p === "/revisions/summary" ? ok(summaryOf({ overdue: p0.overdueRevisions.length, due: p0.todayRevisions.length })) : undefined));
  const full = plan({
    overdueRevisions: [rev({ id: "o1", state: "overdue", dueDate: "2026-12-18", daysLate: 5 })],
    todayRevisions: [rev({ id: "d1", topic: { id: "js.v", title: "Values and Variables" }, skill: { id: "js", title: "JavaScript" }, cycle: 3 })],
    today: { stage: "Topic 2 of 18: Closures", tasks: [task({ key: "lesson:js.c" }), task({ key: "exercise:ex1", kind: "exercise", title: "Build a once() wrapper", minutes: 25, state: "in_progress", link: "/practice/ex1" }), task({ key: "assessment:as1", kind: "assessment", title: "Closures quiz", minutes: null, link: "/assessments?skill=js" })] },
    upNext: [{ stage: "Topic 3 of 18: Objects", tasks: [task({ key: "lesson:js.o", title: "Lesson: Objects", minutes: 20, link: "/learning/js/js.o" })] }, { stage: "Skill assessments", tasks: [task({ key: "assessment:fin", kind: "assessment", title: "JavaScript final assessment", minutes: null, topic: null, link: "/assessments?skill=js" })] }],
    contentUpdates: [{ skill: { id: "git", title: "Git" }, tasks: [task({ key: "lesson:git.s", title: "Lesson: Signed commits", skill: { id: "git", title: "Git" }, topic: { id: "git.s", title: "Signed commits" }, isNew: true, link: "/learning/git/git.s" }), task({ key: "assessment:g1", kind: "assessment", title: "Git basics quiz", skill: { id: "git", title: "Git" }, reopened: true, minutes: null })] }],
    scheduledLater: [{ date: "2026-12-25", tasks: [task({ key: "exercise:ex9", kind: "exercise", title: "Debounce with a trailing call", minutes: 35, plannedDate: "2026-12-25", originalDate: "2026-12-23", link: "/practice/ex9" })] }],
  });

  it("orders overdue revisions, today's revisions and today's learning, with the stage and states", async () => {
    serve(full);
    renderAt("/schedule");
    expect(await screen.findByText("Today, 23 Dec 2026")).toBeInTheDocument();
    const order = ["Overdue revisions", "Today's revisions", "Today's learning"].map((n) => screen.getByRole("region", { name: n }));
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(order[0]).getByText(/Overdue · 5 days late/)).toBeInTheDocument();
    expect(within(order[1]).getByText("Values and Variables")).toBeInTheDocument();
    expect(within(order[2]).getByText("Topic 2 of 18: Closures")).toBeInTheDocument();
    expect(within(order[2]).getByText("Build a once() wrapper")).toBeInTheDocument();
    expect(within(order[2]).getByText("In progress")).toBeInTheDocument();
    expect(within(order[2]).getByRole("link", { name: "Open Lesson: Closures" })).toHaveAttribute("href", "/learning/js/js.c");
    expect(within(order[0]).getByRole("link", { name: "Open Branching and merging" })).toHaveAttribute("href", "/revision/o1");
  });

  it("keeps Up next, content updates and scheduled-later tasks out of today and collapsed", async () => {
    serve(full);
    renderAt("/schedule");
    const up = await screen.findByRole("button", { name: /Up next/ });
    expect(up).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(up);
    expect(screen.getByText("Topic 3 of 18: Objects")).toBeInTheDocument();
    expect(screen.getByText("Skill assessments")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Content updates/ }));
    expect(screen.getByText("Lesson: Signed commits")).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(screen.getByText("Reopened")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Scheduled later \(1\)/ }));
    expect(screen.getByText("Planned for 25 Dec 2026, originally 23 Dec 2026")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Today's learning" })).queryByText("Lesson: Objects")).not.toBeInTheDocument();
  });

  it("moves a later task to today, moves a task to another date, resets a move, and reschedules a revision", async () => {
    serve(full, (m, p) => (p.startsWith("/plan/tasks/") ? ok(full) : m === "POST" && p === "/revisions/o1/reschedule" ? ok({ revision: detail({ id: "o1" }) }) : undefined));
    renderAt("/schedule");
    await userEvent.click(await screen.findByRole("button", { name: /Up next/ }));
    await userEvent.click(screen.getByRole("button", { name: "Move to today Lesson: Objects" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT" && c.path === "/plan/tasks/lesson%3Ajs.o/reschedule")?.body).toEqual({ date: "2026-12-23" }));
    await userEvent.click(screen.getByRole("button", { name: "Move Lesson: Closures" }));
    const d = screen.getByRole("alertdialog", { name: "Move task" });
    expect((within(d).getByLabelText("New date (today or later)") as HTMLInputElement).min).toBe("2026-12-23");
    await userEvent.type(within(d).getByLabelText("New date (today or later)"), "2026-12-26");
    await userEvent.click(within(d).getByRole("button", { name: "Save date" }));
    await waitFor(() => expect(calls.some((c) => c.path === "/plan/tasks/lesson%3Ajs.c/reschedule" && (c.body as { date: string }).date === "2026-12-26")).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: /Scheduled later/ }));
    await userEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.path === "/plan/tasks/exercise%3Aex9/reschedule")).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: "Move Branching and merging" }));
    const rd = screen.getByRole("alertdialog", { name: "Reschedule revision" });
    await userEvent.type(within(rd).getByLabelText("New date (today or later)"), "2026-12-24");
    await userEvent.click(within(rd).getByRole("button", { name: "Save date" }));
    await waitFor(() => expect(calls.some((c) => c.path === "/revisions/o1/reschedule")).toBe(true));
  });

  it("explains a failed move and keeps the task where it is", async () => {
    serve(full, (m, p) => (m === "PUT" && p.startsWith("/plan/tasks/") ? err(500, "server_error", "Boom") : undefined));
    renderAt("/schedule");
    await userEvent.click(await screen.findByRole("button", { name: "Move Lesson: Closures" }));
    await userEvent.type(screen.getByLabelText("New date (today or later)"), "2026-12-26");
    await userEvent.click(screen.getByRole("button", { name: "Save date" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not move the task. It stays where it is. Boom");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("shows the empty states: no active skill, nothing planned", async () => {
    serve(plan({ activeSkill: null, todayRevisions: [rev({ id: "d1" })] }));
    const a = renderAt("/schedule");
    expect(await screen.findByText("No active skill.")).toBeInTheDocument();
    expect(screen.getByText(/Activate a skill to plan learning. Revisions still appear here./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Curriculum" })).toHaveAttribute("href", "/curriculum");
    expect(screen.getByRole("region", { name: "Today's revisions" })).toBeInTheDocument();
    a.unmount();
    vi.unstubAllGlobals();
    serve(plan());
    renderAt("/schedule");
    expect(await screen.findByText("Nothing planned for today")).toBeInTheDocument();
  });

  it("shows an error with Retry and recovers", async () => {
    let fail = true;
    installServer((m, p) => (p === "/plan" ? (fail ? err(500, "server_error") : ok(full)) : p === "/revisions/summary" ? ok(summaryOf()) : undefined));
    renderAt("/schedule");
    expect(await screen.findByText("Could not load the schedule")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Topic 2 of 18: Closures")).toBeInTheDocument();
  });

  it("uses disclosures on mobile with Today's learning open", async () => {
    setViewport(MOBILE);
    serve(full);
    renderAt("/schedule");
    const today = await screen.findByRole("button", { name: /Today's learning/ });
    expect(today).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: /Up next/ })).toHaveAttribute("aria-expanded", "false");
  });
});
