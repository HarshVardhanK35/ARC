import { configure, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { activationText, type ExternalAssessment, type LessonProgress, type SkillProgress } from "../lib/progress";
import { DESKTOP, setViewport } from "./viewport";
import { installServer, ok, renderAt } from "./practiceHelpers";

// Priority model (P0 one milestone; P1/P2 Job Readiness plus Full Syllabus), client side.
beforeAll(async () => {
  configure({ asyncUtilTimeout: 4000 });
  await import("../components/lesson/MarkdownView");
}, 60_000);
beforeEach(() => setViewport(DESKTOP));
afterEach(() => vi.unstubAllGlobals());

const skill = (over: Partial<SkillProgress> & { id: string }): SkillProgress => ({
  title: over.id.toUpperCase(), status: "not_started", percent: 0, done: 0, total: 5, topicsPublished: 2, topicsTotal: 2, syllabusApproved: true, contentReady: true, completedAt: null,
  activation: { allowed: true }, pendingUpdates: 0, prerequisiteWarnings: [], ...over,
});
const topic = (id: string) => ({ id, title: `Topic ${id}`, importance: "essential", order: 1, fixture: false, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false });
const cur = (ids: string[]) => ({ schemaVersion: 1, contentVersion: "v", categories: [{ id: "c", title: "C", order: 0 }], skills: ids.map((id, i) => ({ id, categoryId: "c", title: id.toUpperCase(), priority: "P1", targetProficiency: "advanced", prerequisiteSkillIds: [], order: i + 1, outline: [], availability: { status: "available", publishedTopics: 1 }, topics: [topic(`${id}.t`)] })) });
const overview = (skills: SkillProgress[]) => ({ today: "2026-12-23", activeSkillId: null, skills, overall: { skillsCompleted: 0, skillsFullyCompleted: 0, skillsTotal: skills.length, itemsDone: 0, itemsTotal: 0 } });
const open = async (id: string) => {
  const li = (await screen.findByText(id.toUpperCase(), { selector: "h3" })).closest("li")!;
  await userEvent.click(within(li).getByRole("button", { name: id.toUpperCase() }));
  return li;
};

describe("Curriculum: Job Readiness and Full Syllabus indicators", () => {
  const serve = (skills: SkillProgress[]) => installServer((m, p) => (p === "/curriculum" ? ok(cur(skills.map((k) => k.id))) : p === "/progress" ? ok(overview(skills)) : undefined));

  it("P1/P2 skills show two separate indicators with their own counts", async () => {
    serve([skill({ id: "p1", priority: "P1", dual: true, status: "active", percent: 60, done: 3, total: 5, full: { percent: 27, done: 3, total: 11, contentReady: false, topicsPublished: 3, topicsTotal: 4, completedAt: null, pendingUpdates: 0 } })]);
    renderAt("/curriculum");
    const li = await open("p1");
    expect(within(li).getByRole("progressbar", { name: "P1 Job Readiness progress" })).toHaveAttribute("aria-valuenow", "60");
    expect(within(li).getByRole("progressbar", { name: "P1 full syllabus progress" })).toHaveAttribute("aria-valuenow", "27");
    expect(within(li).getByText("Job Readiness: 60% · 3 of 5 required")).toBeInTheDocument();
    expect(within(li).getByText("Full syllabus: 27% · 3 of 11 required")).toBeInTheDocument();
  });

  it("Job Readiness completed does not claim the full syllabus; its progress stays visible and extended updates are separate", async () => {
    serve([skill({ id: "p1", priority: "P1", dual: true, status: "completed", percent: 100, done: 5, total: 5, completedAt: "2026-12-20T05:00:00Z", full: { percent: 45, done: 5, total: 11, contentReady: true, topicsPublished: 4, topicsTotal: 4, completedAt: null, pendingUpdates: 0 }, activation: { allowed: false, reason: "already_completed" } })]);
    renderAt("/curriculum");
    const li = await open("p1");
    expect(within(li).getByText("Job Readiness completed")).toBeInTheDocument();
    expect(within(li).getByText("Job Readiness: Original completion 100% · 5 of 5 required")).toBeInTheDocument();
    expect(within(li).getByText("Full syllabus: 45% · 5 of 11 required")).toBeInTheDocument();
    expect(within(li).queryByText(/Full syllabus completed/)).not.toBeInTheDocument();
  });

  it("shows the full-syllabus completion date and extended updates once they exist", async () => {
    serve([skill({ id: "p1", priority: "P1", dual: true, status: "completed", percent: 100, done: 5, total: 5, completedAt: "2026-12-20T05:00:00Z", full: { percent: 100, done: 11, total: 11, contentReady: true, topicsPublished: 4, topicsTotal: 4, completedAt: "2026-12-22T05:00:00Z", pendingUpdates: 2 }, activation: { allowed: false, reason: "already_completed" } })]);
    renderAt("/curriculum");
    const li = await open("p1");
    expect(within(li).getByText("Full syllabus completed 22 Dec 2026")).toBeInTheDocument();
    expect(within(li).getByText("2 extended updates pending")).toBeInTheDocument();
  });

  it("P0 skills keep one indicator and no Full syllabus line", async () => {
    serve([skill({ id: "p0", priority: "P0", dual: false, status: "active", percent: 40, done: 2, total: 5 })]);
    renderAt("/curriculum");
    const li = await open("p0");
    expect(within(li).getByText("40% · 2 of 5 required")).toBeInTheDocument();
    expect(within(li).queryByText(/Full syllabus/)).not.toBeInTheDocument();
    expect(within(li).getAllByRole("progressbar")).toHaveLength(1);
  });

  it("words the activation reason by scope: Job Readiness for P1/P2, whole syllabus for P0", () => {
    const base = { topicsPublished: 3, topicsTotal: 6, exercisesPending: 1, assessmentsPending: 2 };
    expect(activationText({ allowed: false, reason: "content_not_ready", detail: { ...base, scope: "job_readiness" } })).toBe("Job Readiness content is still being published: 3 of 6 Job Readiness topics published; 1 required exercises and 2 required assessments pending");
    expect(activationText({ allowed: false, reason: "content_not_ready", detail: { ...base, scope: "full" } })).toBe("Content is still being published: 3 of 6 topics published; 1 required exercises and 2 required assessments pending");
  });

  it("labels the syllabus line as the Job Readiness syllabus for P1/P2 skills", async () => {
    serve([skill({ id: "p1", priority: "P1", dual: true, topicsPublished: 1, topicsTotal: 3, contentReady: false, activation: { allowed: false, reason: "content_not_ready", detail: { scope: "job_readiness", topicsPublished: 1, topicsTotal: 3, exercisesPending: 0, assessmentsPending: 0 } } })]);
    renderAt("/curriculum");
    const li = await open("p1");
    expect(within(li).getByText("Job Readiness syllabus: 1 of 3 topics published")).toBeInTheDocument();
    expect(within(li).getByRole("button", { name: "Activate skill" })).toBeDisabled();
  });
});

describe("milestone tags", () => {
  const lp = (milestone: LessonProgress["milestone"]): LessonProgress => ({ topicId: "t1", fixture: false, skill: { id: "p1", title: "P1", status: "completed" }, state: "not_started", completedAt: null, canComplete: true, canUndo: false, reason: null, tag: null, milestone, revisions: { scheduled: 0, suspended: false, next: null }, prerequisiteWarnings: [] });
  const lesson = { contentVersion: "v", skill: { id: "p1", title: "P1" }, topic: { id: "t1", title: "T1", importance: "essential", fixture: false, estimatedLearningMinutes: 10, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false }, markdown: "# T\n\nBody.\n", navigation: { previous: null, next: null } };

  it.each([["jr", "Job Readiness"], ["extended", "Extended learning"]] as const)("a %s lesson shows its tag; a P0 (core) lesson shows none", async (milestone, label) => {
    installServer((m, p) => (p === "/topics/t1/lesson" ? ok(lesson) : p === "/topics/t1/progress" ? ok(lp(milestone)) : undefined));
    renderAt("/learning/p1/t1");
    expect(await screen.findByText(label)).toBeInTheDocument();
  });
  it("core lessons have no milestone tag", async () => {
    installServer((m, p) => (p === "/topics/t1/lesson" ? ok(lesson) : p === "/topics/t1/progress" ? ok(lp("core")) : undefined));
    renderAt("/learning/p1/t1");
    await screen.findByText("Body.");
    expect(screen.queryByText("Job Readiness")).not.toBeInTheDocument();
    expect(screen.queryByText("Extended learning")).not.toBeInTheDocument();
  });

  it("assessments and the Learning index show the milestone", async () => {
    const a = (id: string, milestone: ExternalAssessment["milestone"]): ExternalAssessment => ({ id, title: `Assessment ${id}`, provider: "Org", url: `https://example.com/${id}`, host: "example.com", required: true, scope: "topic", skill: { id: "p1", title: "P1", order: 1 }, topics: [{ id: "t1", title: "T1" }], state: "not_started", completedAt: null, canComplete: true, canUndo: false, reasonDisabled: null, pendingUpdate: false, reopened: false, milestone });
    installServer((m, p) =>
      p === "/assessments" ? ok({ assessments: [a("a1", "jr"), a("a2", "extended")] }) :
      p === "/curriculum" ? ok(cur(["p1"])) :
      p === "/progress/topics" ? ok({ topics: [{ id: "p1.t", skillId: "p1", state: "not_started", tag: null, milestone: "extended" }] }) :
      p === "/progress" ? ok(overview([skill({ id: "p1" })])) : undefined);
    const r = renderAt("/assessments");
    const rows = await screen.findAllByRole("listitem");
    expect(within(rows[0]).getByText("Job Readiness")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Extended learning")).toBeInTheDocument();
    r.unmount();
    renderAt("/learning");
    const card = await screen.findByRole("link", { name: /Topic p1.t/ });
    expect(card).toHaveTextContent("Extended learning");
  });
});

describe("Batch 1 closure corrections", () => {
  const longTitle = "Test skill F (P1: extended topic still a draft) with a very long name";
  const curLong = () => ({ ...cur(["a", "b"]), skills: cur(["a", "b"]).skills.map((s, i) => ({ ...s, title: i === 0 ? longTitle : s.title })) });

  it("the Curriculum subtitle uses the real skill count, not a hardcoded number", async () => {
    installServer((m, p) => (p === "/curriculum" ? ok(cur(["a", "b", "c"])) : p === "/progress" ? ok(overview([])) : undefined));
    renderAt("/curriculum");
    expect(await screen.findByText("3 skills with priority, proficiency and prerequisites.")).toBeInTheDocument();
    expect(screen.queryByText(/49 skills/)).not.toBeInTheDocument();
  });

  it("long skill names wrap inside the Learning side list instead of overflowing, and stay one scrolling row on mobile", async () => {
    installServer((m, p) => (p === "/curriculum" ? ok(curLong()) : p === "/progress/topics" ? ok({ topics: [] }) : p === "/progress" ? ok(overview([])) : undefined));
    const a = renderAt("/learning");
    const side = within(await screen.findByRole("navigation", { name: "Skills with lessons" })).getByRole("link", { name: longTitle });
    expect(side.className).toMatch(/break-words/);
    expect(side.className).toMatch(/min-w-0/);
    expect(side.className).toMatch(/w-full/);
    expect(side.className).not.toMatch(/whitespace-nowrap/);
    a.unmount();
    setViewport(390);
    renderAt("/learning");
    const row = within(await screen.findByRole("navigation", { name: "Skills with lessons" })).getByRole("link", { name: longTitle });
    expect(row.className).toMatch(/whitespace-nowrap/);
  });

  it("the Dashboard counts down to 28 Feb 2027", async () => {
    installServer((m, p) => (p === "/dashboard" ? ok({ today: "2026-12-23", target: { date: "2027-02-28", daysLeft: 67 }, activeSkill: null, hasCompletedSkill: false, todayPlan: { stage: null, count: 0, items: [] }, revisions: { overdue: 0, dueToday: 0, oldest: null, nextDueDate: null }, contentUpdates: { count: 0, items: [] }, overall: { skillsCompleted: 0, skillsFullyCompleted: 0, skillsTotal: 49, itemsDone: 0, itemsTotal: 0 } }) : undefined));
    renderAt("/dashboard");
    expect(await screen.findByText("28 Feb 2027")).toBeInTheDocument();
    expect(screen.getByText("· 67 days left")).toBeInTheDocument();
  });
});
