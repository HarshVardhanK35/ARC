import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadRelease } from "../src/content/loader";
import { extractRevision } from "../src/content/revision";
import { PlanOverride } from "../src/models/PlanOverride";
import { Revision } from "../src/models/Revision";
import { SkillProgress } from "../src/models/SkillProgress";
import { istDate } from "../src/progress/ist";
import { completeLesson, undoLesson } from "../src/progress/service";
import { resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs, makeContentDir } from "./contentFixture";
import { createSecondUser } from "./practiceFixture";
import { assessment, call, exercise, setupCatalog, skill, topic, type Any, type Ctx } from "./progressFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

const section = (n = 3) =>
  `\n## Revision\n\n### Key concepts\n\nKey concept text.\n\n### Important syntax\n\n\`\`\`js\nconst x = 1;\n\`\`\`\n\n### Common mistakes\n\n- A common mistake.\n\n### Recall questions\n\n${Array.from({ length: n }, (_, i) => `${i + 1}. **Q:** Question ${i + 1}?\n   **A:** Answer ${i + 1} with \`code\`.`).join("\n\n")}\n`;
const lessonMd = (id: string) => `# ${id}\n\nBody.\n${section()}`;

let now = new Date("2026-12-23T06:00:00Z"); // 11:30 IST on 23 Dec 2026
const clock = () => now;
const at = (iso: string) => (now = new Date(iso));

function catalog(): Any {
  return {
    schemaVersion: 1,
    contentVersion: "rp-1",
    categories: [{ id: "lang", title: "Languages", order: 0 }],
    skills: [skill("s0", 1, { syllabusApproved: true }), skill("s1", 2, { priority: "P1", syllabusApproved: true }), skill("idle", 3, { syllabusApproved: true })],
    topics: [
      topic("t1", "s0", 1, { exerciseIds: ["ex1", "ex-cross"] }),
      topic("t2", "s0", 2),
      topic("t3", "s0", 3, { exerciseIds: ["ex-cross"] }),
      topic("fx", "s0", 4, { fixture: true, importance: "optional" }),
      topic("j1", "s1", 1, { jobReadiness: true, exerciseIds: ["ex-j"] }),
      topic("j2", "s1", 2, { jobReadiness: true }),
      topic("x1", "s1", 3, { exerciseIds: ["ex-x"] }),
      topic("i1", "idle", 1),
    ],
    exercises: [exercise("ex1", "s0", ["t1"]), exercise("ex-cross", "s0", ["t1", "t3"]), exercise("ex-j", "s1", ["j1"]), exercise("ex-x", "s1", ["x1"])],
    exerciseKeys: ["ex1", "ex-cross", "ex-j", "ex-x"].map((id) => ({ exerciseId: id, hints: ["a", "b", "c"], solutionPath: `solutions/js/${id}.md` })),
    externalAssessments: [assessment("as-1", "s0", ["t1"]), assessment("as-skill", "s0", []), assessment("as-j", "s1", ["j1"]), assessment("as-x", "s1", ["x1"])],
  };
}
const files = (extra: Record<string, string> = {}): Record<string, string> => {
  const f: Record<string, string> = { "lessons/s0/fx.md": "# Fixture\n" };
  for (const [s, ids] of Object.entries({ s0: ["t1", "t2", "t3"], s1: ["j1", "j2", "x1"], idle: ["i1"] })) for (const id of ids) f[`lessons/${s}/${id}.md`] = lessonMd(id);
  for (const id of ["ex1", "ex-cross", "ex-j", "ex-x"]) f[`solutions/js/${id}.md`] = "# S\n";
  return { ...f, ...extra };
};
const setup = async (cat = catalog(), f = files()) => setupCatalog(cat, f, clock);
const activate = (c: Ctx, id: string) => SkillProgress.create({ userId: c.userId, skillId: id, status: "active", activatedAt: new Date() });
const done = (c: Ctx, topicId: string, when: string) => completeLesson(c.userId, c.snapshot(), topicId, new Date(when));
const revs = (c: Ctx, q = "") => call(c, "get", `/revisions${q}`);
const rows = (c: Ctx, topicId: string) => Revision.find({ userId: c.userId, topicId }).sort({ cycle: 1 }).lean<Any[]>();
const idOf = async (c: Ctx, topicId: string, cycle: number) => String((await rows(c, topicId))[cycle]._id);
const C = { confirmed: true };

describe("Revision section parsing (decision D7)", () => {
  const md = (s: string) => `# T\n\nBody\n${s}`;
  it("parses the four sections and the recall pairs, including indented answers", () => {
    const r = extractRevision(md(section(4)));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.content.questions).toHaveLength(4);
      expect(r.content.questions[0]).toEqual({ q: "Question 1?", a: "Answer 1 with `code`." });
      expect(r.content.syntax).toContain("const x = 1;");
      expect(r.content.keyConcepts).toBe("Key concept text.");
    }
  });
  it("reports a missing section separately from malformed ones", () => {
    expect(extractRevision("# T\n\nBody")).toMatchObject({ ok: false, missing: true });
    const bad = (s: string, re: RegExp) => {
      const r = extractRevision(md(s));
      expect(r).toMatchObject({ ok: false, missing: false });
      if (!r.ok) expect(r.error).toMatch(re);
    };
    bad(section(2), /3 to 8/);
    bad(section(9), /3 to 8/);
    bad(section().replace("### Important syntax", "### Syntax"), /exactly these H3/);
    bad(section().replace(/### Common mistakes[\s\S]*?### Recall/, "### Recall").replace("### Important syntax", "### Important syntax"), /exactly these H3/);
    bad(section() + "\n## Later\n", /last H2/);
    bad(section() + section(), /more than one/);
    bad(section().replace("**A:** Answer 2 with `code`.", "no answer"), /question 2/);
    bad(section().replace(/### Key concepts\n\nKey concept text\.\n/, "### Key concepts\n"), /empty/);
  });
  it("does not read headings inside code fences", () => {
    const fenced = section().replace("const x = 1;", "## Not a heading\n### Common mistakes");
    expect(extractRevision(md(fenced)).ok).toBe(true);
  });
  it("loading a release: a malformed section is an error, a missing section only a warning, fixtures are exempt", () => {
    const d = makeContentDir(catalog(), files({ "lessons/s0/t2.md": "# t2\n\nNo revision here.\n" }));
    const ok = loadRelease(d.dir, { requireLock: false });
    expect(ok.ok).toBe(true);
    expect(ok.warnings.join(" ")).toMatch(/topic t2: lesson has no Revision section/);
    expect(ok.warnings.join(" ")).not.toMatch(/topic fx/);
    expect(ok.snapshot!.revisionContent.has("t1")).toBe(true);
    expect(ok.snapshot!.revisionContent.has("t2")).toBe(false);
    const bad = makeContentDir(catalog(), files({ "lessons/s0/t3.md": `# t3\n${section(2)}` }));
    const r = loadRelease(bad.dir, { requireLock: false });
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/topic t3: Revision section: Recall questions needs 3 to 8/);
  });
});

describe("revision list, ordering and the IST day", () => {
  it("orders overdue, due, upcoming; hides later upcoming by default; shows all on request; counts everything", async () => {
    const c = await setup();
    await activate(c, "s0");
    await done(c, "t1", "2026-12-10T06:00:00Z"); // IST 10 Dec: due 10, 11, 13, 17, 24, 9 Jan
    at("2026-12-23T06:00:00Z");
    const r = (await revs(c)).body;
    expect(r.today).toBe("2026-12-23");
    expect(r.items.map((i: Any) => [i.cycle, i.dueDate, i.state, i.daysLate])).toEqual([
      [1, "2026-12-10", "overdue", 13], [2, "2026-12-11", "overdue", 12], [3, "2026-12-13", "overdue", 10], [4, "2026-12-17", "overdue", 6], // oldest first
      [5, "2026-12-24", "upcoming", 0], // inside the 14-day window
    ]);
    expect(r.counts).toMatchObject({ overdue: 4, due: 0, upcoming: 2, upcomingShown: 1 });
    const all = (await revs(c, "?upcoming=all")).body;
    expect(all.items.at(-1)).toMatchObject({ cycle: 6, dueDate: "2027-01-09", state: "upcoming" });
    expect(all.counts.upcomingShown).toBe(2);
    expect((await revs(c, "?upcoming=nope")).status).toBe(400);
  });

  it("changes state exactly at midnight IST", async () => {
    const c = await setup();
    await activate(c, "s0");
    await done(c, "t1", "2026-12-23T06:00:00Z"); // cycle 1 due 23 Dec
    at("2026-12-23T18:29:00Z"); // 23:59 IST
    expect((await revs(c)).body.items[0]).toMatchObject({ dueDate: "2026-12-23", state: "due" });
    at("2026-12-23T18:31:00Z"); // 00:01 IST on 24 Dec
    expect((await revs(c)).body.items[0]).toMatchObject({ dueDate: "2026-12-23", state: "overdue", daysLate: 1 });
    expect(istDate(new Date("2026-12-23T18:31:00Z"))).toBe("2026-12-24");
  });

  it("includes revisions of every studied skill, ignores fixtures, and filters by skill", async () => {
    const c = await setup();
    await activate(c, "s0");
    await done(c, "t1", "2026-12-20T06:00:00Z");
    await SkillProgress.updateOne({ skillId: "s0" }, { $set: { status: "completed", completedAt: new Date() } });
    await activate(c, "s1");
    await done(c, "j1", "2026-12-22T06:00:00Z");
    at("2026-12-23T06:00:00Z");
    const r = (await revs(c)).body;
    expect(new Set(r.items.map((i: Any) => i.skill.id))).toEqual(new Set(["s0", "s1"])); // s0 is no longer active but its revisions continue
    expect((await revs(c, "?skill=s1")).body.items.every((i: Any) => i.skill.id === "s1")).toBe(true);
    const sum = (await call(c, "get", "/revisions/summary")).body;
    expect(sum).toMatchObject({ today: "2026-12-23", overdue: 3, due: 2 });
    expect(sum.oldest).toMatchObject({ topic: "Topic t1", daysLate: 3 });
  });

  it("hides revisions of topics that are no longer published", async () => {
    const c = await setup();
    await activate(c, "s0");
    await done(c, "t1", "2026-12-23T06:00:00Z");
    await Revision.create({ userId: c.userId, topicId: "gone-topic", cycle: 0, dueDate: "2026-12-01", originalDueDate: "2026-12-01" });
    expect((await revs(c)).body.items.every((i: Any) => i.topic.id === "t1")).toBe(true);
  });
});

describe("completing, rescheduling and the session", () => {
  async function seeded() {
    const c = await setup();
    await activate(c, "s0");
    await done(c, "t1", "2026-12-20T06:00:00Z");
    at("2026-12-23T06:00:00Z");
    return c;
  }

  it("completes only with a confirmation, once, even concurrently, and keeps it across reads", async () => {
    const c = await seeded();
    const id = await idOf(c, "t1", 0);
    expect((await call(c, "post", `/revisions/${id}/complete`, {})).status).toBe(400);
    const rs = await Promise.all([1, 2, 3, 4].map(() => call(c, "post", `/revisions/${id}/complete`, C)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    const doc = (await Revision.findById(id).lean<Any>())!;
    expect(doc.completedAt).not.toBeNull();
    const first = doc.completedAt;
    await call(c, "post", `/revisions/${id}/complete`, C);
    expect((await Revision.findById(id).lean<Any>())!.completedAt).toEqual(first);
    const list = (await revs(c)).body.items;
    expect(list.find((i: Any) => i.id === id)).toMatchObject({ state: "completed" });
    expect(list.at(-1).state).toBe("completed"); // completed history sorts last
    expect(await Revision.countDocuments({ topicId: "t1" })).toBe(6); // never creates cycles
  });

  it("reschedules with history and a fixed original date, and validates the date", async () => {
    const c = await seeded();
    const id = await idOf(c, "t1", 3); // due 27 Dec
    const move = (date: unknown) => call(c, "post", `/revisions/${id}/reschedule`, { date });
    const a = await move("2026-12-30");
    expect(a.status).toBe(200);
    expect(a.body.revision).toMatchObject({ dueDate: "2026-12-30", originalDueDate: "2026-12-27", rescheduled: true });
    await move("2027-01-05");
    const d = (await call(c, "get", `/revisions/${id}`)).body.revision;
    expect(d.dueDate).toBe("2027-01-05");
    expect(d.originalDueDate).toBe("2026-12-27");
    expect(d.history.map((h: Any) => [h.from, h.to])).toEqual([["2026-12-27", "2026-12-30"], ["2026-12-30", "2027-01-05"]]);
    await move("2027-01-05"); // same date: no new history entry
    expect((await call(c, "get", `/revisions/${id}`)).body.revision.history).toHaveLength(2);
    expect((await move("2026-12-22")).body.error.code).toBe("invalid_date"); // before today
    expect((await move("2028-12-30")).body.error.code).toBe("invalid_date"); // too far ahead
    expect((await move("23-12-2026")).status).toBe(400);
    expect((await call(c, "post", `/revisions/${id}/reschedule`, { date: "2026-12-30", extra: 1 })).status).toBe(400);
    expect((await move("2026-12-23")).status).toBe(200); // today is allowed
  });

  it("overdue revisions can be moved, which preserves their original date", async () => {
    const c = await seeded();
    const id = await idOf(c, "t1", 0); // due 20 Dec: overdue
    expect((await revs(c)).body.items.find((i: Any) => i.id === id).state).toBe("overdue");
    await call(c, "post", `/revisions/${id}/reschedule`, { date: "2026-12-25" });
    const item = (await revs(c)).body.items.find((i: Any) => i.id === id);
    expect(item).toMatchObject({ state: "upcoming", originalDueDate: "2026-12-20", dueDate: "2026-12-25", rescheduled: true });
  });

  it("completed and suspended revisions cannot be completed or moved; undo suspends, restoration keeps dates and history", async () => {
    const c = await seeded();
    const id0 = await idOf(c, "t1", 0);
    const id1 = await idOf(c, "t1", 1);
    await call(c, "post", `/revisions/${id0}/complete`, C);
    expect((await call(c, "post", `/revisions/${id0}/reschedule`, { date: "2026-12-30" })).body.error.code).toBe("completed");
    await call(c, "post", `/revisions/${id1}/reschedule`, { date: "2026-12-28" });
    await undoLesson(c.userId, c.snapshot(), "t1", now);
    const list = (await revs(c)).body;
    expect(list.items.filter((i: Any) => i.state === "suspended")).toHaveLength(5);
    expect(list.counts).toMatchObject({ overdue: 0, due: 0, suspended: 5, completed: 1 });
    expect((await call(c, "get", "/revisions/summary")).body).toMatchObject({ overdue: 0, due: 0 }); // suspended never count as due
    expect((await call(c, "post", `/revisions/${id1}/complete`, C)).body.error.code).toBe("suspended");
    expect((await call(c, "post", `/revisions/${id1}/reschedule`, { date: "2026-12-30" })).body.error.code).toBe("suspended");
    await completeLesson(c.userId, c.snapshot(), "t1", new Date("2026-12-23T06:00:00Z"));
    const back = (await revs(c, "?upcoming=all")).body.items;
    expect(back.filter((i: Any) => i.state === "suspended")).toHaveLength(0);
    expect(back.find((i: Any) => i.id === id1)).toMatchObject({ dueDate: "2026-12-28", originalDueDate: "2026-12-21" }); // stored dates, reschedule kept
    expect(back.find((i: Any) => i.id === id0).state).toBe("completed");
    expect(back.find((i: Any) => i.cycle === 2).state).toBe("upcoming");
    expect(await Revision.countDocuments({ topicId: "t1" })).toBe(6);
  });

  it("the session carries the authored revision content, hidden-answer data and links", async () => {
    const c = await seeded();
    const d = (await call(c, "get", `/revisions/${await idOf(c, "t1", 1)}`)).body.revision;
    expect(d.revision.questions).toHaveLength(3);
    expect(d.revision.questions[1]).toEqual({ q: "Question 2?", a: "Answer 2 with `code`." });
    expect(d.revision.keyConcepts).toContain("Key concept");
    expect(d.links).toEqual({ lesson: { skillId: "s0", topicId: "t1" }, exercises: 2, assessments: 1 });
    expect(d).toMatchObject({ cycle: 2, topic: { id: "t1" }, skill: { id: "s0" }, state: "overdue" });
  });

  it("a lesson without a valid Revision section still opens a session without content", async () => {
    const c = await setup(catalog(), files({ "lessons/s0/t2.md": "# t2\n\nNo revision section.\n" }));
    await activate(c, "s0");
    await done(c, "t2", "2026-12-23T06:00:00Z");
    const d = (await call(c, "get", `/revisions/${await idOf(c, "t2", 0)}`)).body.revision;
    expect(d.revision).toBeNull();
    expect(d.links.lesson.topicId).toBe("t2");
  });

  it("authentication, ownership and validation", async () => {
    const c = await seeded();
    const id = await idOf(c, "t1", 0);
    for (const [m, p] of [["get", "/revisions"], ["get", "/revisions/summary"], ["get", `/revisions/${id}`], ["post", `/revisions/${id}/complete`], ["post", `/revisions/${id}/reschedule`], ["get", "/plan"], ["put", "/plan/tasks/lesson:t1/reschedule"], ["delete", "/plan/tasks/lesson:t1/reschedule"]] as const) {
      const r = await (await import("supertest")).default(c.env.app)[m](`/api/v1${p}`).send({});
      expect(r.status, `${m} ${p}`).toBe(401);
    }
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    expect((await call(c, "get", `/revisions/${id}`, undefined, other)).status).toBe(404);
    expect((await call(c, "post", `/revisions/${id}/complete`, C, other)).status).toBe(404);
    expect((await call(c, "post", `/revisions/${id}/reschedule`, { date: "2026-12-30" }, other)).status).toBe(404);
    expect((await call(c, "get", "/revisions", undefined, other)).body.items).toEqual([]);
    expect((await Revision.findById(id).lean<Any>())!.completedAt).toBeNull();
    expect((await call(c, "get", "/revisions/not-an-id")).status).toBe(404);
    expect((await call(c, "post", `/revisions/${"a".repeat(24)}/complete`, C)).status).toBe(404);
  });
});

describe("daily plan", () => {
  const plan = async (c: Ctx) => (await call(c, "get", "/plan")).body;
  const keys = (ts: Any[]) => ts.map((t) => t.key);

  it("with no active skill shows only revisions", async () => {
    const c = await setup();
    const p = await plan(c);
    expect(p).toMatchObject({ date: "2026-12-23", activeSkill: null, today: { stage: null, tasks: [] }, upNext: [], contentUpdates: [], scheduledLater: [] });
  });

  it("P0: plans every required item in syllabus order; cross-topic and skill-level items wait for their stage", async () => {
    const c = await setup();
    await activate(c, "s0");
    const p = await plan(c);
    expect(p.activeSkill).toEqual({ id: "s0", title: "S0", dual: false });
    expect(p.today.stage).toBe("Topic 1 of 3: Topic t1");
    expect(keys(p.today.tasks)).toEqual(["lesson:t1", "exercise:ex1", "assessment:as-1"]); // lesson, then exercises, then assessments (regression: alphabetical order put the assessment first); // ex-cross waits for t3 (its last topic)
    expect(p.upNext.map((s: Any) => s.stage)).toEqual(["Topic 2 of 3: Topic t2", "Topic 3 of 3: Topic t3", "Skill assessments"]);
    expect(keys(p.upNext[1].tasks).sort()).toEqual(["exercise:ex-cross", "lesson:t3"]);
    expect(keys(p.upNext[2].tasks)).toEqual(["assessment:as-skill"]);
    expect(p.today.tasks.find((t: Any) => t.key === "lesson:t1")).toMatchObject({ link: "/learning/s0/t1", minutes: 20, state: "not_started", skill: { id: "s0" } });
  });

  it("orders each stage lesson, exercises, assessments, including up-next stages and tasks moved to today", async () => {
    const c = await setup();
    await activate(c, "s0");
    let p = await plan(c);
    const rank = (k: string) => ({ lesson: 0, exercise: 1, assessment: 2 })[k.split(":")[0] as "lesson"];
    const sorted = (ts: Any[]) => ts.every((t, i) => i === 0 || rank(ts[i - 1].key) <= rank(t.key));
    for (const st of [{ tasks: p.today.tasks }, ...p.upNext]) expect(sorted(st.tasks)).toBe(true);
    // a lesson moved to a later date and pulled back keeps its place ahead of the exercise and assessment
    await call(c, "put", "/plan/tasks/lesson:t1/reschedule", { date: "2026-12-24" });
    await call(c, "put", "/plan/tasks/lesson:t1/reschedule", { date: "2026-12-23" });
    p = await plan(c);
    expect(keys(p.today.tasks)).toEqual(["lesson:t1", "exercise:ex1", "assessment:as-1"]);
  });

  it("reflects completion: the next stage becomes today's learning", async () => {
    const c = await setup();
    await activate(c, "s0");
    await done(c, "t1", "2026-12-23T06:00:00Z");
    await call(c, "post", "/practice/exercises/ex1/complete", C);
    await call(c, "put", "/assessments/as-1/completion", C);
    const p = await plan(c);
    expect(p.today.stage).toBe("Topic 2 of 3: Topic t2");
    expect(keys(p.today.tasks)).toEqual(["lesson:t2"]);
    expect(p.upNext.map((s: Any) => s.stage)).toEqual(["Topic 3 of 3: Topic t3", "Skill assessments"]);
    await call(c, "post", "/practice/exercises/ex-cross/start", {}).catch(() => undefined);
  });

  it("P1/P2: only Job Readiness items are planned; extended learning never enters automatically", async () => {
    const c = await setup();
    await activate(c, "s1");
    const p = await plan(c);
    const all = [...p.today.tasks, ...p.upNext.flatMap((s: Any) => s.tasks)];
    expect(keys(all).sort()).toEqual(["assessment:as-j", "exercise:ex-j", "lesson:j1", "lesson:j2"]);
    expect(keys(all)).not.toContain("lesson:x1");
    expect(keys(all)).not.toContain("exercise:ex-x");
    expect(keys(all)).not.toContain("assessment:as-x");
    expect(p.activeSkill.dual).toBe(true);
  });

  it("includes due and overdue revisions of previously studied skills in the plan", async () => {
    const c = await setup();
    await activate(c, "s0");
    await done(c, "t1", "2026-12-20T06:00:00Z");
    await done(c, "t2", "2026-12-23T06:00:00Z");
    await SkillProgress.updateOne({ skillId: "s0" }, { $set: { status: "completed", completedAt: new Date() } });
    await activate(c, "s1");
    const p = await plan(c);
    expect(p.overdueRevisions.map((r: Any) => r.topic.id)).toEqual(["t1", "t1"]); // cycles 1 (20 Dec) and 2 (21 Dec)
    expect(p.todayRevisions.map((r: Any) => r.topic.id)).toEqual(["t1", "t2"]); // t1 cycle 3 and t2 cycle 1 fall on 23 Dec
    expect(p.overdueRevisions[0]).toMatchObject({ state: "overdue", daysLate: 3 });
    expect(p.activeSkill.id).toBe("s1");
  });

  it("moves tasks to another date and back, keeping the original date", async () => {
    const c = await setup();
    await activate(c, "s0");
    const move = (key: string, date: string) => call(c, "put", `/plan/tasks/${key}/reschedule`, { date });
    let p = (await move("lesson:t1", "2026-12-25")).body;
    expect(keys(p.today.tasks)).not.toContain("lesson:t1");
    expect(p.scheduledLater).toEqual([{ date: "2026-12-25", tasks: [expect.objectContaining({ key: "lesson:t1", plannedDate: "2026-12-25", originalDate: "2026-12-23" })] }]);
    p = (await move("lesson:t1", "2026-12-28")).body;
    expect(p.scheduledLater[0]).toMatchObject({ date: "2026-12-28" });
    expect(p.scheduledLater[0].tasks[0].originalDate).toBe("2026-12-23"); // first move date is kept
    p = (await move("lesson:t2", "2026-12-23")).body; // pull a later task into today
    expect(keys(p.today.tasks)).toContain("lesson:t2");
    expect(p.upNext.flatMap((s: Any) => keys(s.tasks))).not.toContain("lesson:t2");
    p = (await call(c, "delete", "/plan/tasks/lesson:t1/reschedule")).body;
    expect(keys(p.today.tasks)).toContain("lesson:t1");
    expect(p.scheduledLater).toEqual([]);
  });

  it("a moved task returns to today when its date arrives, and completed tasks drop their move", async () => {
    const c = await setup();
    await activate(c, "s0");
    await call(c, "put", "/plan/tasks/lesson:t1/reschedule", { date: "2026-12-25" });
    at("2026-12-25T06:00:00Z");
    let p = await plan(c);
    expect(keys(p.today.tasks)).toContain("lesson:t1");
    expect(p.today.tasks.find((t: Any) => t.key === "lesson:t1")).toMatchObject({ plannedDate: "2026-12-25", originalDate: "2026-12-23" });
    await done(c, "t1", "2026-12-25T06:00:00Z");
    p = await plan(c);
    expect(keys(p.today.tasks)).not.toContain("lesson:t1");
    expect(p.scheduledLater).toEqual([]);
    at("2026-12-23T06:00:00Z");
  });

  it("validates moves: key, date, task membership and body; resets are harmless", async () => {
    const c = await setup();
    await activate(c, "s0");
    const move = (key: string, body: Any) => call(c, "put", `/plan/tasks/${key}/reschedule`, body);
    expect((await move("lesson:t1", { date: "2026-12-22" })).body.error.code).toBe("invalid_date");
    expect((await move("lesson:t1", { date: "2028-01-01" })).body.error.code).toBe("invalid_date");
    expect((await move("lesson:t1", { date: "x" })).status).toBe(400);
    expect((await move("lesson:t1", { date: "2026-12-25", z: 1 })).status).toBe(400);
    expect((await move("BAD KEY", { date: "2026-12-25" })).status).toBeGreaterThanOrEqual(400);
    expect((await move("lesson:x1", { date: "2026-12-25" })).status).toBe(404); // extended item of an inactive skill: not in the plan
    expect((await move("lesson:i1", { date: "2026-12-25" })).status).toBe(404); // skill not active
    expect((await call(c, "delete", "/plan/tasks/lesson:t1/reschedule")).status).toBe(200);
    expect(await PlanOverride.countDocuments()).toBe(0);
  });

  it("lists pending content updates of completed skills separately, with new and reopened items, and never as today's learning", async () => {
    const c = await setup();
    await activate(c, "s0");
    for (const t of ["t1", "t2", "t3"]) await done(c, t, "2026-12-20T06:00:00Z");
    for (const id of ["ex1", "ex-cross"]) await call(c, "post", `/practice/exercises/${id}/complete`, C);
    await call(c, "put", "/assessments/as-1/completion", C);
    await call(c, "put", "/assessments/as-skill/completion", C);
    expect((await call(c, "get", "/progress")).body.skills.find((k: Any) => k.id === "s0").status).toBe("completed");
    await undoLesson(c.userId, c.snapshot(), "t2", now);
    const p = await plan(c);
    expect(p.contentUpdates).toEqual([{ skill: { id: "s0", title: "S0" }, tasks: [expect.objectContaining({ key: "lesson:t2", reopened: true, isNew: false, link: "/learning/s0/t2" })] }]);
    expect(p.today.tasks).toEqual([]);
    expect(p.activeSkill).toBeNull();
    const m = (await call(c, "put", "/plan/tasks/lesson:t2/reschedule", { date: "2026-12-30" })).body;
    expect(m.contentUpdates).toEqual([]);
    expect(m.scheduledLater[0].tasks[0].key).toBe("lesson:t2");
  });

  it("marks an exercise in progress, and keeps plans per learner", async () => {
    const c = await setup();
    await activate(c, "s0");
    await call(c, "put", "/practice/exercises/ex1/start", {});
    expect((await plan(c)).today.tasks.find((t: Any) => t.key === "exercise:ex1").state).toBe("in_progress");
    await call(c, "put", "/plan/tasks/lesson:t1/reschedule", { date: "2026-12-25" });
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    const p = (await call(c, "get", "/plan", undefined, other)).body;
    expect(p.activeSkill).toBeNull();
    expect(p.scheduledLater).toEqual([]);
    expect((await call(c, "delete", "/plan/tasks/lesson:t1/reschedule", {}, other)).status).toBe(200);
    expect(await PlanOverride.countDocuments()).toBe(1); // the other learner's reset did not touch it
  });
});
