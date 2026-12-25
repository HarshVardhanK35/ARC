import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dashboard } from "../lib/dashboard";
import { targetText } from "../lib/dashboard";
import { DESKTOP, MOBILE, TABLET, setViewport } from "./viewport";
import { calls, err, installServer, ok, renderAt } from "./practiceHelpers";

beforeAll(() => configure({ asyncUtilTimeout: 4000 }));
beforeEach(() => {
  localStorage.clear();
  setViewport(DESKTOP);
});
afterEach(() => vi.unstubAllGlobals());

const skill = (over: Partial<NonNullable<Dashboard["activeSkill"]>> = {}): NonNullable<Dashboard["activeSkill"]> => ({
  id: "js", title: "JavaScript", priority: "P0", dual: false, percent: 8, done: 5, total: 64, topicsPublished: 18, topicsTotal: 18, contentReady: true, full: null,
  next: { kind: "lesson", title: "Lesson: Closures", stage: "Topic 2 of 18: Closures", link: "/learning/js/js.c" }, ...over,
});
const data = (over: Partial<Dashboard> = {}): Dashboard => ({
  today: "2026-12-23",
  target: { date: "2027-02-28", daysLeft: 67 },
  activeSkill: skill(),
  hasCompletedSkill: false,
  todayPlan: { stage: "Topic 2 of 18: Closures", count: 2, items: [
    { key: "lesson:js.c", kind: "lesson", title: "Lesson: Closures", meta: "JavaScript · 20 min", state: "not_started", daysLate: 0, link: "/learning/js/js.c" },
    { key: "exercise:e1", kind: "exercise", title: "Counter factory", meta: "JavaScript · 15 min", state: "in_progress", daysLate: 0, link: "/practice/e1" },
  ] },
  revisions: { overdue: 0, dueToday: 0, oldest: null, nextDueDate: "2026-12-27" },
  contentUpdates: { count: 0, items: [] },
  overall: { skillsCompleted: 2, skillsFullyCompleted: 2, skillsTotal: 49, itemsDone: 38, itemsTotal: 112 },
  ...over,
});
const serve = (d: Dashboard | ((n: number) => ReturnType<typeof ok>)) => {
  let n = 0;
  installServer((m, p) => (p === "/dashboard" ? (typeof d === "function" ? d(++n) : ok(d)) : p === "/revisions/summary" ? ok({ today: "2026-12-23", overdue: 0, due: 0, oldest: null, nextDueDate: null }) : undefined));
};

describe("Dashboard", () => {
  it("shows the active skill, Continue learning, today's tasks, revisions, overall progress and the employment target", async () => {
    serve(data());
    renderAt("/dashboard");
    const current = await screen.findByRole("region", { name: "Current skill" });
    expect(within(current).getByText("JavaScript")).toBeInTheDocument();
    expect(within(current).getByText("8%")).toBeInTheDocument();
    expect(within(current).getByText("5 of 64 required items")).toBeInTheDocument();
    expect(within(current).getByText(/Lesson: Closures/)).toBeInTheDocument();
    expect(within(current).getByRole("link", { name: "Continue learning" })).toHaveAttribute("href", "/learning/js/js.c");
    expect(within(current).queryByText(/Full syllabus:/)).not.toBeInTheDocument(); // P0 has one milestone
    const today = screen.getByRole("region", { name: "Today" });
    expect(within(today).getByRole("link", { name: "Lesson: Closures" })).toHaveAttribute("href", "/learning/js/js.c");
    expect(within(today).getByRole("link", { name: "Counter factory" })).toHaveAttribute("href", "/practice/e1");
    expect(within(today).getByRole("link", { name: "View schedule" })).toHaveAttribute("href", "/schedule");
    const revs = screen.getByRole("region", { name: "Revisions" });
    expect(within(revs).getByText("27 Dec 2026")).toBeInTheDocument();
    expect(within(revs).getByRole("link", { name: "Open Revision" })).toHaveAttribute("href", "/revision");
    const overall = screen.getByRole("region", { name: "Overall curriculum progress" });
    expect(within(overall).getByText("2 of 49 skills completed")).toBeInTheDocument();
    expect(within(overall).getByText("38 of 112 required items done")).toBeInTheDocument();
    const target = screen.getByRole("region", { name: "Employment target countdown" });
    expect(within(target).getByText("28 Feb 2027")).toBeInTheDocument();
    expect(within(target).getByText("· 67 days left")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Content updates" })).not.toBeInTheDocument(); // hidden at zero
    expect(screen.queryByText(/Overdue ·/)).not.toBeInTheDocument();
  });

  it("P1/P2: Job Readiness progress with a separate Full Syllabus line", async () => {
    serve(data({ activeSkill: skill({ title: "Git", priority: "P1", dual: true, percent: 25, done: 1, total: 4, full: { percent: 14, done: 1, total: 7 } }) }));
    renderAt("/dashboard");
    const current = await screen.findByRole("region", { name: "Current skill" });
    expect(within(current).getByText("Job Readiness", { selector: "span" })).toBeInTheDocument();
    expect(within(current).getByText("25%")).toBeInTheDocument();
    expect(within(current).getByText("1 of 4 required Job Readiness items")).toBeInTheDocument();
    expect(within(current).getByText("Full syllabus: 14% · 1 of 7 required items")).toBeInTheDocument();
    expect(within(current).getByRole("progressbar", { name: "Job Readiness progress" })).toHaveAttribute("aria-valuenow", "25");
    expect(within(current).getByRole("progressbar", { name: "Full syllabus progress" })).toHaveAttribute("aria-valuenow", "14");
  });

  it("shows the revision reminder banner (overdue first) and overdue rows in Today, without blocking anything", async () => {
    serve(data({
      revisions: { overdue: 2, dueToday: 2, oldest: { topic: "Branching and merging", daysLate: 5 }, nextDueDate: "2026-12-18" },
      todayPlan: { stage: null, count: 4, items: [
        { key: "revision:r1", kind: "revision", title: "Branching and merging", meta: "Git · Revision 5 of 6", state: "overdue", daysLate: 5, link: "/revision/r1" },
        { key: "revision:r2", kind: "revision", title: "Values and Variables", meta: "JavaScript · Revision 3 of 6", state: "due", daysLate: 0, link: "/revision/r2" },
        { key: "lesson:js.c", kind: "lesson", title: "Lesson: Closures", meta: "JavaScript", state: "not_started", daysLate: 0, link: "/learning/js/js.c" },
      ] },
    }));
    renderAt("/dashboard");
    expect(await screen.findByText("2 revisions overdue, 2 due today")).toBeInTheDocument();
    expect(screen.getByText("Oldest: Branching and merging, 5 days late.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /dismiss|close/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Go to Revision" })[0]).toHaveAttribute("href", "/revision");
    const today = screen.getByRole("region", { name: "Today" });
    expect(within(today).getByText("Overdue · 5 days late")).toBeInTheDocument();
    expect(within(today).getByText("Due today")).toBeInTheDocument();
    expect(within(today).getByRole("link", { name: "Branching and merging" })).toHaveAttribute("href", "/revision/r1");
    expect(within(today).getByText("3 of 4 tasks")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue learning" })).toBeInTheDocument(); // learning stays available
  });

  it("lists content updates across completed skills with Reopened and New tags and links, even with another skill active", async () => {
    serve(data({
      hasCompletedSkill: true,
      contentUpdates: { count: 10, items: [
        { skill: { id: "git", title: "Git" }, kind: "lesson", title: "Signed commits", reopened: false, link: "/learning/git/git.s" },
        { skill: { id: "git", title: "Git" }, kind: "assessment", title: "Git basics quiz", reopened: true, link: "/assessments?skill=git" },
        { skill: { id: "net", title: "Networking Basics" }, kind: "exercise", title: "Trace a DNS lookup", reopened: false, link: "/practice/net.e" },
      ] },
    }));
    renderAt("/dashboard");
    const cu = await screen.findByRole("region", { name: "Content updates" });
    expect(within(cu).getByRole("heading", { name: "Content updates (10)" })).toBeInTheDocument();
    expect(within(cu).getByRole("link", { name: "Open Signed commits" })).toHaveAttribute("href", "/learning/git/git.s");
    expect(within(cu).getByRole("link", { name: "Open Git basics quiz" })).toHaveAttribute("href", "/assessments?skill=git");
    expect(within(cu).getByRole("link", { name: "Open Trace a DNS lookup" })).toHaveAttribute("href", "/practice/net.e");
    expect(within(cu).getAllByText("New")).toHaveLength(2);
    expect(within(cu).getByText("Reopened")).toBeInTheDocument();
    expect(within(cu).getByText("Git · Assessment")).toBeInTheDocument();
    expect(within(cu).getByText(/7 more updates/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Current skill" })).toHaveTextContent("JavaScript"); // the active skill is unaffected
  });

  it("with no active skill: choose a first skill, link to Curriculum, nothing planned", async () => {
    serve(data({ activeSkill: null, todayPlan: { stage: null, count: 0, items: [] }, overall: { skillsCompleted: 0, skillsFullyCompleted: 0, skillsTotal: 49, itemsDone: 0, itemsTotal: 0 } }));
    renderAt("/dashboard");
    expect(await screen.findByRole("heading", { name: "Choose your first skill" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Curriculum" })).toHaveAttribute("href", "/curriculum");
    expect(screen.getByText("Nothing planned for today")).toBeInTheDocument();
    expect(screen.getByText("0 of 49 skills completed")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Continue learning" })).not.toBeInTheDocument();
  });

  it("after completing a skill, offers the next skill, with nothing planned", async () => {
    serve(data({ activeSkill: null, hasCompletedSkill: true, todayPlan: { stage: null, count: 0, items: [] } }));
    renderAt("/dashboard");
    expect(await screen.findByRole("heading", { name: "Choose your next skill" })).toBeInTheDocument();
    expect(screen.getByText("Nothing planned for today")).toBeInTheDocument();
  });

  it("an active skill with no tasks today and no revisions due shows All caught up", async () => {
    serve(data({ todayPlan: { stage: null, count: 0, items: [] } }));
    renderAt("/dashboard");
    expect(await screen.findByText("All caught up. No tasks today and no revisions due.")).toBeInTheDocument();
  });

  it("an active skill with nothing left to plan hides Continue learning", async () => {
    serve(data({ activeSkill: skill({ next: null }), todayPlan: { stage: null, count: 0, items: [] } }));
    renderAt("/dashboard");
    expect(await screen.findByText("Nothing left to plan for this skill right now.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Continue learning" })).not.toBeInTheDocument();
  });

  it("shows loading, then an error with Retry that reloads, and keeps working offline-style failures contained", async () => {
    serve((n) => (n === 1 ? err(500, "server_error", "Boom") : ok(data())));
    renderAt("/dashboard");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your dashboard");
    expect(screen.getByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("region", { name: "Current skill" })).toBeInTheDocument();
    expect(calls.filter((c) => c.path === "/dashboard").length).toBe(2);
  });

  it("refreshes when the tab becomes visible again, so progress changes appear", async () => {
    let n = 0;
    installServer((m, p) => (p === "/dashboard" ? ok(data({ activeSkill: skill({ percent: ++n === 1 ? 8 : 16 }) })) : p === "/revisions/summary" ? ok({ today: "2026-12-23", overdue: 0, due: 0, oldest: null, nextDueDate: null }) : undefined));
    renderAt("/dashboard");
    expect(await screen.findByText("8%")).toBeInTheDocument();
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(screen.getByText("16%")).toBeInTheDocument());
  });

  it.each([["desktop", DESKTOP], ["tablet", TABLET], ["mobile", MOBILE]] as const)("renders every block and a full-width primary action on mobile (%s)", async (name, w) => {
    setViewport(w);
    serve(data({ contentUpdates: { count: 1, items: [{ skill: { id: "git", title: "Git" }, kind: "lesson", title: "Signed commits", reopened: false, link: "/learning/git/git.s" }] } }));
    renderAt("/dashboard");
    const cont = await screen.findByRole("link", { name: "Continue learning" });
    expect(cont.className).toContain("max-[767px]:w-full");
    for (const r of ["Current skill", "Today", "Revisions", "Overall curriculum progress", "Content updates", "Employment target countdown"]) expect(screen.getByRole("region", { name: r })).toBeInTheDocument();
    void name;
  });
});

describe("countdown wording", () => {
  it("handles future, today and past targets", () => {
    expect(targetText({ date: "2027-02-28", daysLeft: 67 })).toBe("67 days left");
    expect(targetText({ date: "2027-02-28", daysLeft: 1 })).toBe("1 day left");
    expect(targetText({ date: "2027-02-28", daysLeft: 0 })).toBe("Today");
    expect(targetText({ date: "2027-02-28", daysLeft: -2 })).toBe("2 days past");
  });
});
