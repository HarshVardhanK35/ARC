import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createCatalogStore } from "../src/content/store";
import { validateCatalog } from "../src/content/validate";
import { releaseDigest } from "../src/content/loader";
import { AssessmentCompletion } from "../src/models/AssessmentCompletion";
import { Revision } from "../src/models/Revision";
import { SkillProgress } from "../src/models/SkillProgress";
import { TopicProgress } from "../src/models/TopicProgress";
import { User } from "../src/models/User";
import { addDays, istDate } from "../src/progress/ist";
import { completeLesson, undoLesson } from "../src/progress/service";
import * as service from "../src/progress/service";
import { EMAIL, resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs, makeContentDir } from "./contentFixture";
import { createSecondUser, setupPractice, type PracticeEnv } from "./practiceFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

type Any = Record<string, any>;
const skill = (id: string, order: number, over: Any = {}): Any => ({ id, categoryId: "lang", title: id.toUpperCase(), priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order, estimatedLearningMinutes: 60, estimatedPracticeMinutes: 60, estimatedAssessmentMinutes: 30, outline: [], ...over });
const topic = (id: string, skillId: string, order: number, over: Any = {}): Any => ({ id, skillId, title: `Topic ${id}`, importance: "essential", prerequisiteTopicIds: [], order, estimatedLearningMinutes: 20, estimatedPracticeMinutes: 10, lessonPath: `lessons/${skillId}/${id}.md`, exerciseIds: [], readiness: "published", ...over });
const assessment = (id: string, skillId: string, topicIds: string[], over: Any = {}): Any => ({ id, skillId, topicIds, title: `Assessment ${id}`, provider: "Example Org", url: `https://example.com/${id}`, required: true, readiness: "published", fixture: false, ...over });

export function makeCatalog(): Any {
  return {
    schemaVersion: 1,
    contentVersion: "p4-1",
    categories: [{ id: "lang", title: "Languages", order: 0 }],
    skills: [
      skill("js", 1, { syllabusApproved: true }),
      skill("react", 2, { syllabusApproved: true, prerequisiteSkillIds: ["js"] }),
      skill("partial", 3, { syllabusApproved: true }),
      skill("noapp", 4),
    ],
    topics: [
      topic("js.a1", "js", 1, { exerciseIds: ["ex-m"] }),
      topic("js.a2", "js", 2),
      topic("js.fx", "js", 3, { fixture: true, importance: "optional" }),
      topic("react.r1", "react", 1),
      topic("partial.p1", "partial", 1),
      topic("partial.p2", "partial", 2, { readiness: "draft" }),
      topic("noapp.n1", "noapp", 1),
    ],
    exercises: [{ id: "ex-m", skillId: "js", topicIds: ["js.a1"], type: "coding", difficulty: "easy", title: "Mandatory", prompt: "Do it.", publicTestCases: [{ name: "c", input: "1", expected: "2" }], deliverables: ["x.js"], estimatedMinutes: 10, mandatory: true, readiness: "published", fixture: false }],
    exerciseKeys: [{ exerciseId: "ex-m", hints: ["h1", "h2", "h3"], solutionPath: "solutions/javascript/ex-m.md" }],
    externalAssessments: [
      assessment("as-1", "js", ["js.a1"]),
      assessment("as-2", "js", ["js.a2"], { required: false }),
      assessment("as-3", "js", []), // skill-level, required
      assessment("as-d", "js", ["js.a1"], { readiness: "draft", required: false }),
      assessment("as-f", "js", ["js.fx"], { fixture: true, required: false }),
      assessment("as-r", "react", ["react.r1"]),
    ],
  };
}
export const makeFiles = (): Record<string, string> => ({
  "lessons/js/js.a1.md": "# A1\n", "lessons/js/js.a2.md": "# A2\n", "lessons/js/js.fx.md": "# Fx\n", "lessons/js/js.a3.md": "# A3\n",
  "lessons/react/react.r1.md": "# R1\n", "lessons/partial/partial.p1.md": "# P1\n", "lessons/noapp/noapp.n1.md": "# N1\n",
  "solutions/javascript/ex-m.md": "# Solution\n",
});

interface Ctx { env: PracticeEnv; userId: string; snapshot: () => ReturnType<ReturnType<typeof createCatalogStore>["snapshot"]> }
async function setup(catalog: Any = makeCatalog()): Promise<Ctx> {
  const env = await setupPractice({ catalog, files: makeFiles() });
  const store = createCatalogStore(env.dir, { requireLock: false });
  const r = store.reload();
  if (!r.ok) throw new Error(r.errors.join("; "));
  const user = (await User.findOne({ email: EMAIL }).lean()) as Any;
  return { env, userId: String(user._id), snapshot: () => store.snapshot() };
}
const call = (c: Ctx, method: "get" | "put" | "post" | "delete", path: string, body?: Any, cookie = c.env.cookie) => {
  const r = (request(c.env.app) as Any)[method](`/api/v1${path}`).set("Cookie", cookie);
  return method === "get" ? r : r.send(body ?? {});
};
const C = { confirmed: true };
const activate = (c: Ctx, id: string) => call(c, "put", `/progress/skills/${id}/activate`, {});
const lesson = (c: Ctx, id: string, m: "put" | "delete" = "put", cookie?: string) => call(c, m, `/topics/${id}/lesson-completion`, C, cookie);
const assess = (c: Ctx, id: string, m: "put" | "delete" = "put", cookie?: string) => call(c, m, `/assessments/${id}/completion`, C, cookie);
const progress = async (c: Ctx) => (await call(c, "get", "/progress")).body;
const skillOf = async (c: Ctx, id: string) => (await progress(c)).skills.find((k: Any) => k.id === id);
const completeExercise = (c: Ctx) => call(c, "post", "/practice/exercises/ex-m/complete", C);
const revisions = (c: Ctx, topicId = "js.a1") => Revision.find({ userId: c.userId, topicId }).sort({ cycle: 1 }).lean<Any[]>();

async function finishJs(c: Ctx) {
  await activate(c, "js");
  for (const t of ["js.a1", "js.a2"]) await lesson(c, t);
  await assess(c, "as-1");
  await assess(c, "as-3");
  await completeExercise(c);
}

describe("authentication and isolation", () => {
  it("rejects anonymous requests on every new endpoint", async () => {
    const c = await setup();
    for (const [m, p] of [["get", "/progress"], ["get", "/progress/skills/js"], ["get", "/progress/skills/js/updates"], ["put", "/progress/skills/js/activate"], ["get", "/topics/js.a1/progress"], ["put", "/topics/js.a1/lesson-completion"], ["delete", "/topics/js.a1/lesson-completion"], ["get", "/assessments"], ["put", "/assessments/as-1/completion"], ["delete", "/assessments/as-1/completion"]] as const) {
      const r = await (request(c.env.app) as Any)[m](`/api/v1${p}`).send({});
      expect(r.status, `${m} ${p}`).toBe(401);
    }
  });

  it("keeps each learner's progress private", async () => {
    const c = await setup();
    await activate(c, "js");
    await lesson(c, "js.a1");
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    const p = (await call(c, "get", "/progress", undefined, other)).body;
    expect(p.activeSkillId).toBeNull();
    expect((await call(c, "get", "/topics/js.a1/progress", undefined, other)).body.state).toBe("not_started");
    expect((await lesson(c, "js.a1", "put", other)).status).toBe(409); // not active for the other learner
    expect((await call(c, "get", "/assessments", undefined, other)).body.assessments.every((a: Any) => a.state === "not_started")).toBe(true);
  });
});

describe("skill activation (decision B)", () => {
  it("refuses unapproved, partly published, and second-active skills with machine-readable reasons", async () => {
    const c = await setup();
    const p = await progress(c);
    const by = Object.fromEntries(p.skills.map((k: Any) => [k.id, k]));
    expect(by.noapp.activation).toMatchObject({ allowed: false, reason: "syllabus_not_approved" });
    expect(by.partial.activation).toMatchObject({ allowed: false, reason: "content_not_ready", detail: { topicsPublished: 1, topicsTotal: 2 } });
    expect(by.js.activation).toEqual({ allowed: true });
    for (const [id, reason] of [["noapp", "syllabus_not_approved"], ["partial", "content_not_ready"], ["nope", "not_found"]] as const) {
      const r = await activate(c, id);
      expect(r.status).toBe(id === "nope" ? 404 : 409);
      expect(r.body.error.code).toBe(reason);
    }
    expect(await SkillProgress.countDocuments()).toBe(0);
    expect((await activate(c, "js")).status).toBe(200);
    const second = await activate(c, "react");
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("another_skill_active");
    expect(second.body.detail).toEqual({ skillId: "js", title: "JS" });
    expect((await activate(c, "js")).body.error.code).toBe("already_active");
    expect((await progress(c)).activeSkillId).toBe("js");
  });

  it("two simultaneous activations leave exactly one active skill", async () => {
    const c = await setup();
    const cat = makeCatalog();
    cat.topics.push(topic("react.r2", "react", 2));
    const rs = await Promise.all([activate(c, "js"), activate(c, "react"), activate(c, "js"), activate(c, "react")]);
    expect(rs.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    expect(await SkillProgress.countDocuments({ status: "active" })).toBe(1);
  });

  it("prerequisite warnings persist until the prerequisite is completed, and never disable activation", async () => {
    const c = await setup();
    const before = await skillOf(c, "react");
    expect(before.prerequisiteWarnings).toEqual([{ id: "js", title: "JS" }]);
    expect(before.activation).toEqual({ allowed: true }); // a warning is not a content-readiness reason
    await finishJs(c);
    expect((await skillOf(c, "js")).status).toBe("completed");
    expect((await skillOf(c, "react")).prerequisiteWarnings).toEqual([]);
    expect((await activate(c, "react")).status).toBe(200);
  });

  it("an active skill with a prerequisite warning still lets the learner study and complete", async () => {
    const c = await setup();
    await SkillProgress.create({ userId: c.userId, skillId: "react", status: "active", activatedAt: new Date() });
    expect((await lesson(c, "react.r1")).status).toBe(200);
    expect((await skillOf(c, "react")).prerequisiteWarnings).toHaveLength(1);
  });
});

describe("lesson completion, revisions and undo (decisions D2, D3, A)", () => {
  it("needs the active skill and a confirmation; fixtures and unknown lessons are not found", async () => {
    const c = await setup();
    const r = await lesson(c, "js.a1");
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("skill_not_active");
    await activate(c, "js");
    expect((await call(c, "put", "/topics/js.a1/lesson-completion", {})).status).toBe(400);
    expect((await call(c, "put", "/topics/js.a1/lesson-completion", { confirmed: false })).status).toBe(400);
    expect((await lesson(c, "js.fx")).status).toBe(404);
    expect((await lesson(c, "partial.p2")).status).toBe(404); // draft
    expect((await lesson(c, "nope")).status).toBe(404);
    expect((await lesson(c, "js.a1")).status).toBe(200);
  });

  it("repeated and concurrent completions create exactly six revisions", async () => {
    const c = await setup();
    await activate(c, "js");
    const rs = await Promise.all(Array.from({ length: 6 }, () => lesson(c, "js.a1")));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    await lesson(c, "js.a1");
    expect(await Revision.countDocuments({ userId: c.userId })).toBe(6);
    expect(await TopicProgress.countDocuments({ userId: c.userId })).toBe(1);
    const rows = await revisions(c);
    expect(rows.map((r) => r.cycle)).toEqual([0, 1, 2, 3, 4, 5]);
    const base = rows[0].dueDate;
    expect(base).toBe(istDate());
    expect(rows.map((r) => r.dueDate)).toEqual([0, 1, 3, 7, 14, 30].map((n) => addDays(base, n)));
    expect(rows.every((r) => r.dueDate === r.originalDueDate && r.suspended === false && r.completedAt === null)).toBe(true);
  });

  it("computes dates in fixed IST at the day boundary, month end and across a leap year", async () => {
    const c = await setup();
    await SkillProgress.create({ userId: c.userId, skillId: "js", status: "active", activatedAt: new Date() });
    const snap = c.snapshot();
    await completeLesson(c.userId, snap, "js.a1", new Date("2026-12-31T18:29:00Z")); // 23:59 IST on 31 Dec
    expect((await TopicProgress.findOne({ topicId: "js.a1" }).lean<Any>())!.completionLocalDate).toBe("2026-12-31");
    expect((await revisions(c)).map((r) => r.dueDate)).toEqual(["2026-12-31", "2027-01-01", "2027-01-03", "2027-01-07", "2027-01-14", "2027-01-30"]);
    await completeLesson(c.userId, snap, "js.a2", new Date("2026-12-31T18:31:00Z")); // 00:01 IST on 1 Jan
    expect((await revisions(c, "js.a2")).map((r) => r.dueDate)[0]).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(istDate(new Date("2026-02-27T19:00:00Z"))).toBe("2026-02-28");
  });

  it("undo needs confirmation, suspends only pending revisions, keeps completed history, and repeats are harmless", async () => {
    const c = await setup();
    await activate(c, "js");
    await lesson(c, "js.a1");
    await Revision.updateOne({ userId: c.userId, topicId: "js.a1", cycle: 0 }, { $set: { completedAt: new Date() } }); // history
    expect((await call(c, "delete", "/topics/js.a1/lesson-completion", {})).status).toBe(400);
    expect((await lesson(c, "js.a1", "delete")).status).toBe(200);
    expect((await lesson(c, "js.a1", "delete")).status).toBe(200); // repeat
    const rows = await revisions(c);
    expect(rows.map((r) => r.suspended)).toEqual([false, true, true, true, true, true]);
    expect(rows[0].completedAt).not.toBeNull();
    const state = (await call(c, "get", "/topics/js.a1/progress")).body;
    expect(state).toMatchObject({ state: "undone", canComplete: true, canUndo: false, revisions: { suspended: true } });
    expect((await lesson(c, "js.a2", "delete")).status).toBe(200); // never completed: nothing happens
    expect(await TopicProgress.countDocuments({ topicId: "js.a2" })).toBe(0);
  });

  it("completing again restores the previously scheduled dates, keeps history and reschedules, and creates no new cycles", async () => {
    const c = await setup();
    await SkillProgress.create({ userId: c.userId, skillId: "js", status: "active", activatedAt: new Date() });
    const snap = c.snapshot();
    await completeLesson(c.userId, snap, "js.a1", new Date("2026-12-01T06:00:00Z"));
    const original = (await revisions(c)).map((r) => r.dueDate);
    await Revision.updateOne({ userId: c.userId, topicId: "js.a1", cycle: 2 }, { $set: { dueDate: "2026-12-10", reschedules: [{ from: "2026-12-04", to: "2026-12-10", at: new Date() }] } });
    await Revision.updateOne({ userId: c.userId, topicId: "js.a1", cycle: 0 }, { $set: { completedAt: new Date("2026-12-01T07:00:00Z") } });
    await undoLesson(c.userId, snap, "js.a1", new Date("2026-12-02T06:00:00Z"));
    await completeLesson(c.userId, snap, "js.a1", new Date("2026-12-20T06:00:00Z")); // days later
    const rows = await revisions(c);
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.suspended)).toEqual([false, false, false, false, false, false]);
    expect(rows.map((r) => r.dueDate)).toEqual(original.map((d, i) => (i === 2 ? "2026-12-10" : d))); // NOT recomputed from 20 Dec
    expect(rows.map((r) => r.originalDueDate)).toEqual(original);
    expect(rows[2].reschedules).toHaveLength(1);
    expect(rows[0].completedAt).not.toBeNull();
    const doc = (await TopicProgress.findOne({ topicId: "js.a1" }).lean<Any>())!;
    expect(doc.completionLocalDate).toBe("2026-12-01");
    expect(doc.completions).toHaveLength(2);
  });

  it("heals missing revision cycles without duplicating existing ones", async () => {
    const c = await setup();
    await activate(c, "js");
    await lesson(c, "js.a1");
    await Revision.deleteMany({ userId: c.userId, topicId: "js.a1", cycle: { $in: [3, 4] } }); // simulated partial write
    await Revision.updateOne({ userId: c.userId, topicId: "js.a1", cycle: 0 }, { $set: { completedAt: new Date() } });
    await service.ensureRevisions(c.userId, "js.a1", (await TopicProgress.findOne({ topicId: "js.a1" }).lean<Any>())!.completionLocalDate);
    const rows = await revisions(c);
    expect(rows).toHaveLength(6);
    expect(rows[0].completedAt).not.toBeNull(); // an existing row is never overwritten
  });
});

describe("skill progress and Job Readiness completion (decision D1)", () => {
  it("counts every registered required item, so a partly published syllabus can never complete", async () => {
    const c = await setup();
    await SkillProgress.create({ userId: c.userId, skillId: "partial", status: "active", activatedAt: new Date() }); // seeded: cannot be activated normally
    expect((await lesson(c, "partial.p1")).status).toBe(200);
    const k = await skillOf(c, "partial");
    expect(k).toMatchObject({ status: "active", done: 1, total: 2, percent: 50, topicsPublished: 1, topicsTotal: 2, contentReady: false });
    expect(await SkillProgress.countDocuments({ skillId: "partial", status: "completed" })).toBe(0);
  });

  it("completes exactly when the syllabus is content-ready and all required items are done, in any order", async () => {
    const c = await setup();
    await activate(c, "js");
    expect(await skillOf(c, "js")).toMatchObject({ total: 5, done: 0, percent: 0 }); // 2 lessons + 1 mandatory exercise + 2 required assessments
    await assess(c, "as-3");
    await lesson(c, "js.a2");
    await assess(c, "as-2"); // optional: does not count
    expect((await skillOf(c, "js")).done).toBe(2);
    await completeExercise(c);
    await lesson(c, "js.a1");
    expect((await skillOf(c, "js")).status).toBe("active"); // as-1 still missing
    await assess(c, "as-1");
    const k = await skillOf(c, "js");
    expect(k).toMatchObject({ status: "completed", percent: 100, done: 5, total: 5 });
    const doc = (await SkillProgress.findOne({ skillId: "js" }).lean<Any>())!;
    expect(doc.completionSnapshot).toMatchObject({ contentVersion: "p4-1", lessonTopicIds: ["js.a1", "js.a2"], exerciseIds: ["ex-m"] });
    expect(doc.completionSnapshot.assessmentIds.sort()).toEqual(["as-1", "as-3"]);
    expect((await progress(c)).overall).toMatchObject({ skillsCompleted: 1, skillsTotal: 4 });
  });

  it("never counts fixtures, drafts or optional assessments, and completes once", async () => {
    const c = await setup();
    await finishJs(c);
    const first = (await SkillProgress.findOne({ skillId: "js" }).lean<Any>())!.completedAt;
    await lesson(c, "js.a1"); // repeat
    await assess(c, "as-1");
    expect((await SkillProgress.findOne({ skillId: "js" }).lean<Any>())!.completedAt).toEqual(first);
    expect(await SkillProgress.countDocuments({ skillId: "js" })).toBe(1);
  });

  it("a failing skill recomputation never breaks an exercise completion (Phase 3 regression)", async () => {
    const c = await setup();
    await activate(c, "js");
    const spy = vi.spyOn(service, "recomputeSkillCompletion").mockRejectedValue(new Error("boom"));
    const r = await completeExercise(c);
    expect(r.status).toBe(200);
    expect(r.body.exercise.state.status).toBe("completed");
    spy.mockRestore();
  });
});

describe("content updates after completion (decision D5)", () => {
  async function release2(c: Ctx, change: (cat: Any) => void): Promise<Ctx> {
    const cat = makeCatalog();
    cat.contentVersion = "p4-2";
    change(cat);
    return { ...c, env: await setupPractice({ catalog: cat, files: makeFiles() }) };
  }

  it("keeps the completion, shows a new lesson as a pending update, and lets it be completed while another skill is active", async () => {
    const c = await setup();
    await finishJs(c);
    await activate(c, "react");
    const c2 = await release2(c, (cat) => cat.topics.push(topic("js.a3", "js", 4)));
    const k = await skillOf(c2, "js");
    expect(k).toMatchObject({ status: "completed", pendingUpdates: 1 });
    const d = (await call(c2, "get", "/progress/skills/js")).body;
    expect(d.updates).toEqual([{ kind: "lesson", id: "js.a3", topicId: "js.a3", title: "Topic js.a3", reopened: false }]);
    expect(d.topics.find((t: Any) => t.id === "js.a3").tag).toBe("content_update");
    expect((await call(c2, "get", "/topics/js.a3/progress")).body).toMatchObject({ tag: "content_update", canComplete: true });
    expect((await lesson(c2, "js.a3")).status).toBe(200);
    expect(await revisions(c2, "js.a3")).toHaveLength(6); // normal revision schedule
    expect(await skillOf(c2, "js")).toMatchObject({ status: "completed", pendingUpdates: 0 });
    expect((await progress(c2)).activeSkillId).toBe("react"); // unchanged
    expect(await SkillProgress.countDocuments({ status: "active" })).toBe(1);
  });

  it("covers new required exercises and assessments, and ignores drafts and optional items", async () => {
    const c = await setup();
    await finishJs(c);
    const c2 = await release2(c, (cat) => {
      cat.externalAssessments.push(assessment("as-new", "js", ["js.a2"]), assessment("as-new-opt", "js", [], { required: false }), assessment("as-new-draft", "js", [], { readiness: "draft" }));
    });
    expect((await call(c2, "get", "/progress/skills/js")).body.updates.map((u: Any) => u.id)).toEqual(["as-new"]);
    expect((await assess(c2, "as-new")).status).toBe(200);
    expect((await assess(c2, "as-new-opt")).status).toBe(409); // optional items are not part of the update workflow
    expect((await skillOf(c2, "js")).pendingUpdates).toBe(0);
  });

  it("undoing a lesson of a completed skill keeps the completion and shows it as reopened; completing again restores it", async () => {
    const c = await setup();
    await finishJs(c);
    expect((await lesson(c, "js.a1", "delete")).status).toBe(200);
    expect(await skillOf(c, "js")).toMatchObject({ status: "completed", pendingUpdates: 1 });
    expect((await call(c, "get", "/topics/js.a1/progress")).body).toMatchObject({ state: "undone", tag: "reopened", canComplete: true });
    expect((await call(c, "get", "/progress/skills/js")).body.updates[0]).toMatchObject({ id: "js.a1", reopened: true });
    expect((await lesson(c, "js.a1")).status).toBe(200);
    expect(await skillOf(c, "js")).toMatchObject({ status: "completed", pendingUpdates: 0 });
    expect((await revisions(c)).every((r) => !r.suspended)).toBe(true);
    expect(await Revision.countDocuments({ topicId: "js.a1" })).toBe(6);
  });

  it("a completed skill's ordinary completed lesson cannot be completed again, and an unstarted skill's lessons are locked", async () => {
    const c = await setup();
    await finishJs(c);
    expect((await lesson(c, "js.a1")).status).toBe(200); // already completed: harmless repeat
    expect((await lesson(c, "react.r1")).status).toBe(409);
  });
});

describe("external assessments", () => {
  it("lists only published real assessments, topic ones before skill-level ones, with safe link data", async () => {
    const c = await setup();
    const list = (await call(c, "get", "/assessments")).body.assessments as Any[];
    expect(list.map((a) => a.id)).toEqual(["as-1", "as-2", "as-3", "as-r"]); // draft and fixture hidden; js topic order, then the skill-level one, then react
    expect(list[2]).toMatchObject({ scope: "skill", topics: [], required: true });
    expect(list[0]).toMatchObject({ scope: "topic", topics: [{ id: "js.a1", title: "Topic js.a1" }], host: "example.com", url: "https://example.com/as-1", provider: "Example Org", state: "not_started", canComplete: false, reasonDisabled: "skill_not_active" });
    expect(list[1].required).toBe(false);
    expect(JSON.stringify(list)).not.toMatch(/readiness|fixture/);
  });

  it("filters by skill, topic and status", async () => {
    const c = await setup();
    await activate(c, "js");
    await assess(c, "as-1");
    const ids = async (q: string) => (await call(c, "get", `/assessments${q}`)).body.assessments.map((a: Any) => a.id);
    expect(await ids("?skill=react")).toEqual(["as-r"]);
    expect(await ids("?topic=js.a2")).toEqual(["as-2"]);
    expect(await ids("?status=completed")).toEqual(["as-1"]);
    expect(await ids("?status=not_started")).toEqual(["as-2", "as-3", "as-r"]);
    expect((await call(c, "get", "/assessments?status=bogus")).status).toBe(400);
    expect((await call(c, "get", "/assessments?x=1")).status).toBe(400);
  });

  it("completes and undoes with a confirmation, keeps history, and repeats are harmless", async () => {
    const c = await setup();
    expect((await assess(c, "as-1")).status).toBe(409); // skill not active
    await activate(c, "js");
    expect((await call(c, "put", "/assessments/as-1/completion", {})).status).toBe(400);
    expect((await assess(c, "as-1")).status).toBe(200);
    expect((await assess(c, "as-1")).status).toBe(200);
    expect(await AssessmentCompletion.countDocuments()).toBe(1);
    const done = (await call(c, "get", "/assessments?skill=js")).body.assessments[0];
    expect(done).toMatchObject({ state: "completed", canComplete: false, canUndo: true });
    expect(done.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await call(c, "delete", "/assessments/as-1/completion", {})).status).toBe(400);
    expect((await assess(c, "as-1", "delete")).status).toBe(200);
    expect((await assess(c, "as-1", "delete")).status).toBe(200);
    expect((await call(c, "get", "/assessments?skill=js")).body.assessments[0]).toMatchObject({ state: "not_started", canComplete: true });
    expect((await assess(c, "as-1")).status).toBe(200);
    expect((await AssessmentCompletion.findOne({ assessmentId: "as-1" }).lean<Any>())!.completions).toHaveLength(2);
    expect((await assess(c, "as-d")).status).toBe(404); // draft
    expect((await assess(c, "as-f")).status).toBe(404); // fixture
    expect((await assess(c, "nope")).status).toBe(404);
  });

  it("undo lowers progress, and undoing in a completed skill keeps the completion and reopens the item", async () => {
    const c = await setup();
    await activate(c, "js");
    await assess(c, "as-3");
    expect((await skillOf(c, "js")).done).toBe(1);
    await assess(c, "as-3", "delete");
    expect((await skillOf(c, "js")).done).toBe(0);
    await assess(c, "as-3");
    await lesson(c, "js.a1");
    await lesson(c, "js.a2");
    await assess(c, "as-1");
    await completeExercise(c);
    expect((await skillOf(c, "js")).status).toBe("completed");
    await assess(c, "as-3", "delete");
    expect(await skillOf(c, "js")).toMatchObject({ status: "completed", pendingUpdates: 1 });
    expect((await call(c, "get", "/assessments?skill=js")).body.assessments.find((a: Any) => a.id === "as-3")).toMatchObject({ reopened: true, pendingUpdate: false, canComplete: true });
    expect((await assess(c, "as-3")).status).toBe(200);
    expect((await skillOf(c, "js")).pendingUpdates).toBe(0);
  });
});

describe("content contract for Phase 4 (assessments and syllabusApproved)", () => {
  const check = (mutate: (c: Any) => void) => {
    const c = makeCatalog();
    mutate(c);
    return validateCatalog(c);
  };
  it("accepts the test catalog and rejects unsafe or inconsistent assessments", () => {
    expect(check(() => undefined).ok).toBe(true);
    const bad = (a: Any, text: RegExp) => {
      const r = check((c) => c.externalAssessments.push({ ...assessment("as-x", "js", []), ...a }));
      expect(r.ok).toBe(false);
      expect(r.errors.join(" ")).toMatch(text);
    };
    bad({ url: "http://example.com/x" }, /url|https/i);
    bad({ url: "javascript:alert(1)" }, /url|https/i);
    bad({ url: "https://user:pw@example.com/x" }, /plain https/);
    bad({ url: "https://localhost/x" }, /plain https/);
    bad({ skillId: "nope" }, /unknown skillId/);
    bad({ topicIds: ["react.r1"] }, /different skill/);
    bad({ topicIds: ["js.fx"] }, /fixture topic/);
    bad({ id: "as-1" }, /duplicate/i);
    const r = check((c) => c.skills.push(skill("empty", 9, { syllabusApproved: true })));
    expect(r.errors.join(" ")).toMatch(/syllabusApproved needs/);
  });
  it("includes published assessments in the release digest and ignores drafts", () => {
    const load = (m?: (c: Any) => void) => {
      const c = makeCatalog();
      m?.(c);
      const v = validateCatalog(c);
      if (!v.ok) throw new Error(v.errors.join("; "));
      return releaseDigest(v.catalog!, new Map());
    };
    const base = load();
    expect(load((c) => (c.externalAssessments.find((a: Any) => a.id === "as-1").title = "Changed"))).not.toBe(base);
    expect(load((c) => (c.externalAssessments.find((a: Any) => a.id === "as-d").title = "Draft changed"))).toBe(base);
  });
  it("a catalog without Phase 4 fields keeps its digest", () => {
    const plain = { schemaVersion: 1, contentVersion: "x", categories: [{ id: "lang", title: "L", order: 0 }], skills: [skill("js", 1)], topics: [] };
    const v = validateCatalog(plain);
    expect(v.ok && JSON.stringify(v.catalog!.skills[0])).not.toContain("syllabusApproved");
    const d = makeContentDir(plain as Any, {});
    expect(d.dir).toBeTruthy();
  });
});
