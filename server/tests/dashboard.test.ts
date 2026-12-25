import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SkillProgress } from "../src/models/SkillProgress";
import { completeLesson, undoLesson } from "../src/progress/service";
import { resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs } from "./contentFixture";
import { createSecondUser } from "./practiceFixture";
import { assessment, call, exercise, setupCatalog, skill, topic, type Any, type Ctx } from "./progressFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

const rev = "\n## Revision\n\n### Key concepts\n\nK.\n\n### Important syntax\n\n```js\nconst x = 1;\n```\n\n### Common mistakes\n\n- M.\n\n### Recall questions\n\n1. **Q:** One?\n   **A:** A.\n\n2. **Q:** Two?\n   **A:** B.\n\n3. **Q:** Three?\n   **A:** C.\n";
let now = new Date("2026-12-23T06:00:00Z"); // 11:30 IST on 23 Dec 2026
const clock = () => now;

const catalog = (): Any => ({
  schemaVersion: 1,
  contentVersion: "db-1",
  categories: [{ id: "lang", title: "Languages", order: 0 }],
  skills: [skill("s0", 1, { syllabusApproved: true }), skill("s1", 2, { priority: "P1", syllabusApproved: true }), skill("idle", 3, { syllabusApproved: true })],
  topics: [
    topic("t1", "s0", 1, { exerciseIds: ["ex1"] }),
    topic("t2", "s0", 2),
    topic("t3", "s0", 3),
    topic("fx", "s0", 4, { fixture: true, importance: "optional" }),
    topic("j1", "s1", 1, { jobReadiness: true, exerciseIds: ["ex-j"] }),
    topic("j2", "s1", 2, { jobReadiness: true }),
    topic("x1", "s1", 3, { exerciseIds: ["ex-x"] }),
    topic("i1", "idle", 1),
  ],
  exercises: [exercise("ex1", "s0", ["t1"]), exercise("ex-j", "s1", ["j1"]), exercise("ex-x", "s1", ["x1"])],
  exerciseKeys: ["ex1", "ex-j", "ex-x"].map((id) => ({ exerciseId: id, hints: ["a", "b", "c"], solutionPath: `solutions/js/${id}.md` })),
  externalAssessments: [assessment("as-1", "s0", ["t1"]), assessment("as-skill", "s0", []), assessment("as-j", "s1", ["j1"]), assessment("as-x", "s1", ["x1"])],
});
const files = (): Record<string, string> => {
  const f: Record<string, string> = { "lessons/s0/fx.md": "# Fixture\n" };
  for (const [s, ids] of Object.entries({ s0: ["t1", "t2", "t3"], s1: ["j1", "j2", "x1"], idle: ["i1"] })) for (const id of ids) f[`lessons/${s}/${id}.md`] = `# ${id}\n\nBody.\n${rev}`;
  for (const id of ["ex1", "ex-j", "ex-x"]) f[`solutions/js/${id}.md`] = "# S\n";
  return f;
};
const setup = () => setupCatalog(catalog(), files(), clock);
const C = { confirmed: true };
const act = (c: Ctx, id: string) => SkillProgress.create({ userId: c.userId, skillId: id, status: "active", activatedAt: new Date() });
const dash = async (c: Ctx) => (await call(c, "get", "/dashboard")).body;
const done = (c: Ctx, id: string, when: string) => completeLesson(c.userId, c.snapshot(), id, new Date(when));
const finishS0 = async (c: Ctx) => {
  for (const t of ["t1", "t2", "t3"]) await done(c, t, "2026-12-20T06:00:00Z");
  await call(c, "post", "/practice/exercises/ex1/complete", C);
  await call(c, "put", "/assessments/as-1/completion", C);
  await call(c, "put", "/assessments/as-skill/completion", C);
};

describe("dashboard data", () => {
  it("with no active skill: empty plan, overall totals and the IST countdown", async () => {
    const c = await setup();
    const d = await dash(c);
    expect(d).toMatchObject({ today: "2026-12-23", target: { date: "2027-02-28", daysLeft: 67 }, activeSkill: null, hasCompletedSkill: false, todayPlan: { count: 0, items: [] }, revisions: { overdue: 0, dueToday: 0, oldest: null, nextDueDate: null }, contentUpdates: { count: 0, items: [] } });
    expect(d.overall).toMatchObject({ skillsCompleted: 0, skillsTotal: 3, itemsDone: 0 });
  });

  it("counts days in fixed IST: just after midnight IST is already the next day (UTC date is still the previous one)", async () => {
    const c = await setup();
    now = new Date("2026-12-23T19:00:00Z"); // 00:30 IST on 24 Dec
    expect(await dash(c)).toMatchObject({ today: "2026-12-24", target: { daysLeft: 66 } });
    now = new Date("2027-02-28T05:00:00Z");
    expect((await dash(c)).target.daysLeft).toBe(0);
    now = new Date("2027-03-02T05:00:00Z");
    expect((await dash(c)).target.daysLeft).toBe(-2);
    now = new Date("2026-12-23T06:00:00Z");
  });

  it("P0 active skill: whole-syllabus progress, fixtures excluded, next is the first lesson, today's learning ordered lesson, exercise, assessment", async () => {
    const c = await setup();
    await act(c, "s0");
    const d = await dash(c);
    expect(d.activeSkill).toMatchObject({ id: "s0", priority: "P0", dual: false, percent: 0, done: 0, total: 6, full: null, next: { kind: "lesson", title: "Lesson: Topic t1", link: "/learning/s0/t1" } });
    expect(d.todayPlan.items.map((i: Any) => i.key)).toEqual(["lesson:t1", "exercise:ex1", "assessment:as-1"]);
    expect(d.todayPlan.count).toBe(3);
    expect(d.todayPlan.stage).toBe("Topic 1 of 3: Topic t1");
    await done(c, "t1", "2026-12-23T06:00:00Z");
    const e = await dash(c);
    expect(e.activeSkill).toMatchObject({ percent: 16, done: 1 });
    expect(e.todayPlan.items.map((i: Any) => i.kind)).toEqual(["revision", "exercise", "assessment"]); // same-day revision first, then the topic's remaining items
    expect(e.revisions).toMatchObject({ dueToday: 1, overdue: 0 });
  });

  it("P1/P2 active skill: Job Readiness progress with separate Full Syllabus progress", async () => {
    const c = await setup();
    await act(c, "s1");
    let d = await dash(c);
    expect(d.activeSkill).toMatchObject({ id: "s1", dual: true, percent: 0, total: 4, full: { percent: 0, done: 0, total: 7 } });
    expect(d.activeSkill.next).toMatchObject({ link: "/learning/s1/j1" });
    await done(c, "j1", "2026-12-23T06:00:00Z");
    d = await dash(c);
    expect(d.activeSkill).toMatchObject({ percent: 25, done: 1, full: { percent: 14, done: 1, total: 7 } });
    expect(d.todayPlan.items.map((i: Any) => i.key)).not.toContain("lesson:x1"); // extended learning never enters the plan automatically
  });

  it("revisions are independent of the active skill and show overdue before due, with the oldest item", async () => {
    const c = await setup();
    await act(c, "s0");
    await done(c, "t1", "2026-12-18T06:00:00Z"); // revisions due 18, 19, 21, 25 Dec ...
    await done(c, "t2", "2026-12-23T06:00:00Z");
    const d = await dash(c);
    expect(d.revisions.overdue).toBeGreaterThanOrEqual(3);
    expect(d.revisions.dueToday).toBe(1);
    expect(d.revisions.oldest).toMatchObject({ topic: "Topic t1" });
    expect(d.todayPlan.items[0]).toMatchObject({ kind: "revision", state: "overdue" });
    expect(d.todayPlan.items[0].link).toMatch(/^\/revision\/[a-f0-9]{24}$/);
    // switching the active skill does not hide or change the revisions
    await SkillProgress.updateOne({ skillId: "s0" }, { $set: { status: "completed", completedAt: new Date(), completionSnapshot: { contentVersion: "db-1", lessonTopicIds: ["t1", "t2", "t3"], exerciseIds: ["ex1"], assessmentIds: ["as-1", "as-skill"], completedAt: new Date() } } });
    await act(c, "s1");
    const e = await dash(c);
    expect(e.revisions.overdue).toBe(d.revisions.overdue);
    expect(e.activeSkill.id).toBe("s1");
  });

  it("lists content updates of completed skills, with reopened items, without invalidating completion", async () => {
    const c = await setup();
    await act(c, "s0");
    await finishS0(c);
    expect((await dash(c)).hasCompletedSkill).toBe(true);
    await undoLesson(c.userId, c.snapshot(), "t2", now);
    const d = await dash(c);
    expect(d.activeSkill).toBeNull();
    expect(d.overall.skillsCompleted).toBe(1);
    expect(d.contentUpdates).toEqual({ count: 1, items: [{ skill: { id: "s0", title: "S0" }, kind: "lesson", title: "Topic t2", reopened: true, link: "/learning/s0/t2" }] });
    expect(d.todayPlan.items.filter((i: Any) => i.kind !== "revision")).toEqual([]); // updates are not today's learning
    await act(c, "s1"); // content updates stay visible while another skill is active
    expect((await dash(c)).contentUpdates.count).toBe(1);
    await call(c, "put", "/topics/t2/lesson-completion", C);
    expect((await dash(c)).contentUpdates.count).toBe(0);
  });

  it("reflects a manually moved task: it leaves today, and Continue learning follows the plan", async () => {
    const c = await setup();
    await act(c, "s0");
    await call(c, "put", "/plan/tasks/lesson:t1/reschedule", { date: "2026-12-25" });
    const d = await dash(c);
    expect(d.todayPlan.items.map((i: Any) => i.key)).toEqual(["exercise:ex1", "assessment:as-1"]);
    expect(d.activeSkill.next).toMatchObject({ kind: "exercise", link: "/practice/ex1" });
    await call(c, "delete", "/plan/tasks/lesson:t1/reschedule");
    expect((await dash(c)).activeSkill.next).toMatchObject({ kind: "lesson" });
  });

  it("requires authentication and never mixes learners", async () => {
    const c = await setup();
    await act(c, "s0");
    await done(c, "t1", "2026-12-23T06:00:00Z");
    const anon = await (await import("supertest")).default(c.env.app).get("/api/v1/dashboard");
    expect(anon.status).toBe(401);
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    const d = (await call(c, "get", "/dashboard", undefined, other)).body;
    expect(d).toMatchObject({ activeSkill: null, todayPlan: { count: 0 }, revisions: { overdue: 0, dueToday: 0 }, contentUpdates: { count: 0 } });
    expect(d.overall.itemsDone).toBe(0);
    expect(JSON.stringify(d)).not.toMatch(/solutionPath|hints|referenceAnswer|gsk_/);
  });
});
