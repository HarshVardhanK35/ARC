import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { validateCatalog } from "../src/content/validate";
import { Revision } from "../src/models/Revision";
import { SkillProgress } from "../src/models/SkillProgress";
import { resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs } from "./contentFixture";
import { C, activate, assess, assessment, call, doExercise, exercise, lesson, setupCatalog, skill, skillOf, topic, type Any, type Ctx } from "./progressFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

// P1 skill "p1": JR topics j1, j2; extended topics x1 (published) and x2 (published unless overridden).
function catalog(over: { x2?: string; j2?: string; extra?: (c: Any) => void } = {}): Any {
  const c: Any = {
    schemaVersion: 1,
    contentVersion: "pr-1",
    categories: [{ id: "lang", title: "Languages", order: 0 }],
    skills: [skill("p1", 1, { priority: "P1", syllabusApproved: true }), skill("base", 2, { syllabusApproved: true }), skill("other", 3, { syllabusApproved: true }), skill("p2", 4, { priority: "P2", syllabusApproved: true })],
    topics: [
      topic("j1", "p1", 1, { jobReadiness: true, exerciseIds: ["ex-j"] }),
      topic("j2", "p1", 2, { jobReadiness: true, exerciseIds: ["ex-cross"] }),
      topic("x1", "p1", 3, { exerciseIds: ["ex-x", "ex-cross"] }),
      topic("x2", "p1", 4, { readiness: over.x2 ?? "published" }),
      topic("b1", "base", 1),
      topic("o1", "other", 1),
      topic("q1", "p2", 1, { jobReadiness: true }),
    ],
    exercises: [exercise("ex-j", "p1", ["j1"]), exercise("ex-x", "p1", ["x1"]), exercise("ex-cross", "p1", ["j2", "x1"])],
    exerciseKeys: ["ex-j", "ex-x", "ex-cross"].map((id) => ({ exerciseId: id, hints: ["a", "b", "c"], solutionPath: `solutions/js/${id}.md` })),
    externalAssessments: [
      assessment("as-j", "p1", ["j1"]),
      assessment("as-x", "p1", ["x1"]),
      assessment("as-skill-jr", "p1", [], { jobReadiness: true }),
      assessment("as-skill-ext", "p1", []),
      assessment("as-opt", "p1", ["j2"], { required: false }),
      assessment("as-b", "base", ["b1"]),
    ],
  };
  if (over.j2) c.topics.find((t: Any) => t.id === "j2").readiness = over.j2;
  over.extra?.(c);
  return c;
}
const files = (): Record<string, string> => {
  const f: Record<string, string> = {};
  for (const [s, ids] of Object.entries({ p1: ["j1", "j2", "j3", "x1", "x2", "x3"], base: ["b1"], other: ["o1"], p2: ["q1"] })) for (const id of ids) f[`lessons/${s}/${id}.md`] = `# ${id}\n`;
  for (const id of ["ex-j", "ex-x", "ex-cross"]) f[`solutions/js/${id}.md`] = "# S\n";
  return f;
};
const setup = (cat: Any = catalog()) => setupCatalog(cat, files());
const jrDone = async (c: Ctx) => {
  await activate(c, "p1");
  for (const t of ["j1", "j2"]) await lesson(c, t);
  await doExercise(c, "ex-j");
  await assess(c, "as-j");
  await assess(c, "as-skill-jr");
};

describe("content contract for the priority model", () => {
  const check = (m: (c: Any) => void) => {
    const c = catalog();
    m(c);
    return validateCatalog(c);
  };
  it("accepts the catalog and requires a JR topic for an approved P1/P2 syllabus, but not for P0", () => {
    expect(check(() => undefined).ok).toBe(true);
    const r = check((c) => c.topics.forEach((t: Any) => t.skillId === "p1" && delete t.jobReadiness));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/needs at least one topic flagged jobReadiness/);
    expect(check((c) => c.topics.find((t: Any) => t.id === "b1").jobReadiness = false).ok).toBe(true);
    expect(check((c) => c.skills.find((k: Any) => k.id === "p1").syllabusApproved = false).ok).toBe(true);
  });
});

describe("activation and progress denominators", () => {
  it("P1 and P2 need only Job Readiness content published; P0 needs all of it", async () => {
    const c = await setup(catalog({ x2: "draft", extra: (cat) => cat.topics.push(topic("b2", "base", 2, { readiness: "draft" })) })); // extended topic x2 and a P0 topic are drafts
    const p = (await call(c, "get", "/progress")).body;
    const by = Object.fromEntries(p.skills.map((k: Any) => [k.id, k]));
    expect(by.p1.activation).toEqual({ allowed: true }); // x2 (extended) is a draft: irrelevant for activation
    expect(by.p1).toMatchObject({ priority: "P1", dual: true, topicsPublished: 2, topicsTotal: 2 });
    expect(by.base.activation).toMatchObject({ allowed: false, reason: "content_not_ready", detail: { scope: "full", topicsPublished: 1, topicsTotal: 2 } });
    expect(by.base).toMatchObject({ dual: false });
    expect((await activate(c, "p1")).status).toBe(200);
  });

  it("refuses a P1 skill whose Job Readiness content is not fully published, with the Job Readiness scope", async () => {
    const c = await setup(catalog({ j2: "draft" }));
    const r = await activate(c, "p1");
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("content_not_ready");
    expect(r.body.detail).toMatchObject({ scope: "job_readiness", topicsPublished: 1, topicsTotal: 2 });
  });

  it("counts a Job Readiness milestone and a Full Syllabus milestone separately", async () => {
    const c = await setup();
    await activate(c, "p1");
    const k = await skillOf(c, "p1");
    // JR: lessons j1, j2; exercise ex-j (ex-cross spans an extended topic); assessments as-j and the flagged skill-level one
    expect(k).toMatchObject({ total: 5, done: 0, percent: 0 });
    // Full: 4 lessons + 3 exercises + 4 required assessments (as-opt is optional)
    expect(k.full).toMatchObject({ total: 11, done: 0, percent: 0, completedAt: null });
    await lesson(c, "x1"); // extended work counts for Full only
    const after = await skillOf(c, "p1");
    expect(after).toMatchObject({ done: 0, percent: 0 });
    expect(after.full).toMatchObject({ done: 1, percent: 9 });
    const d = (await call(c, "get", "/progress/skills/p1")).body;
    expect(Object.fromEntries(d.topics.map((t: Any) => [t.id, t.milestone]))).toEqual({ j1: "jr", j2: "jr", x1: "extended", x2: "extended" });
  });

  it("P0 skills keep one milestone: the full syllabus", async () => {
    const c = await setup();
    await activate(c, "base");
    const k = await skillOf(c, "base");
    expect(k).toMatchObject({ dual: false, total: 2, priority: "P0" }); // lesson + required assessment
    expect(k.full).toMatchObject({ total: 2, done: 0 });
    await lesson(c, "b1");
    await assess(c, "as-b");
    expect(await skillOf(c, "base")).toMatchObject({ status: "completed", percent: 100 });
  });
});

describe("Job Readiness completion permits progression; extended learning continues", () => {
  it("completing the JR set completes Job Readiness without marking the full syllabus complete, and unlocks the next skill", async () => {
    const c = await setup();
    await jrDone(c);
    const k = await skillOf(c, "p1");
    expect(k).toMatchObject({ status: "completed", percent: 100, done: 5, total: 5 });
    expect(k.full).toMatchObject({ completedAt: null, done: 5, total: 11 });
    const doc = (await SkillProgress.findOne({ skillId: "p1" }).lean<Any>())!;
    expect(doc.fullCompletedAt).toBeNull();
    expect(doc.completionSnapshot.lessonTopicIds.sort()).toEqual(["j1", "j2"]);
    expect(doc.completionSnapshot.assessmentIds.sort()).toEqual(["as-j", "as-skill-jr"]);
    expect((await call(c, "get", "/progress")).body.overall).toMatchObject({ skillsCompleted: 1, skillsFullyCompleted: 0 });
    expect((await activate(c, "other")).status).toBe(200); // progression
  });

  it("extended items stay completable after Job Readiness while another skill is active, and completing them all completes the full syllabus once", async () => {
    const c = await setup();
    await jrDone(c);
    await activate(c, "other");
    expect((await lesson(c, "x1")).status).toBe(200);
    expect((await lesson(c, "x2")).status).toBe(200);
    expect((await doExercise(c, "ex-x")).status).toBe(200);
    expect((await doExercise(c, "ex-cross")).status).toBe(200);
    expect((await assess(c, "as-x")).status).toBe(200);
    expect((await skillOf(c, "p1")).full.completedAt).toBeNull(); // as-skill-ext still missing
    expect((await assess(c, "as-skill-ext")).status).toBe(200);
    const k = await skillOf(c, "p1");
    expect(k).toMatchObject({ status: "completed", percent: 100 });
    expect(k.full).toMatchObject({ done: 11, total: 11, percent: 100 });
    expect(k.full.completedAt).toMatch(/^\d{4}-/);
    const doc = (await SkillProgress.findOne({ skillId: "p1" }).lean<Any>())!;
    expect(doc.fullSnapshot.lessonTopicIds.sort()).toEqual(["j1", "j2", "x1", "x2"]);
    expect((await call(c, "get", "/progress")).body.activeSkillId).toBe("other"); // never switched
    expect(await Revision.countDocuments({ topicId: "x1" })).toBe(6); // extended lessons schedule revisions like any lesson
    const first = doc.fullCompletedAt;
    await lesson(c, "x1");
    expect((await SkillProgress.findOne({ skillId: "p1" }).lean<Any>())!.fullCompletedAt).toEqual(first);
  });

  it("the full syllabus cannot complete while any required item is unpublished", async () => {
    const c = await setup(catalog({ x2: "draft" }));
    await jrDone(c);
    await activate(c, "other");
    await lesson(c, "x1");
    await doExercise(c, "ex-x");
    await doExercise(c, "ex-cross");
    await assess(c, "as-x");
    await assess(c, "as-skill-ext");
    const k = await skillOf(c, "p1");
    expect(k.full).toMatchObject({ completedAt: null, contentReady: false, topicsPublished: 3, topicsTotal: 4 });
    expect(k.full.percent).toBeLessThan(100);
  });

  it("extended items of a skill that was never started or activated stay locked", async () => {
    const c = await setup();
    const r = await lesson(c, "x1");
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("skill_not_active");
    expect((await assess(c, "as-skill-ext")).status).toBe(409);
  });

  it("exercises remain completable anywhere and count toward the right milestone", async () => {
    const c = await setup();
    expect((await doExercise(c, "ex-x")).status).toBe(200);
    expect((await doExercise(c, "ex-j")).status).toBe(200);
    await activate(c, "p1");
    expect(await skillOf(c, "p1")).toMatchObject({ done: 1 }); // ex-j is JR; ex-x is extended
    expect((await skillOf(c, "p1")).full.done).toBe(2);
  });

  it("flags, derivation and the skill-level default put every item in the right milestone", async () => {
    const c = await setup();
    const list = (await call(c, "get", "/assessments?skill=p1")).body.assessments as Any[];
    const ms = Object.fromEntries(list.map((a) => [a.id, a.milestone]));
    expect(ms).toEqual({ "as-j": "jr", "as-skill-jr": "jr", "as-x": "extended", "as-skill-ext": "extended", "as-opt": "extended" });
    expect((await call(c, "get", "/assessments?skill=base")).body.assessments[0].milestone).toBe("core");
    const t = (await call(c, "get", "/progress/topics")).body.topics as Any[];
    expect(t.find((x) => x.id === "x1")).toMatchObject({ milestone: "extended" });
    expect(t.find((x) => x.id === "b1")).toMatchObject({ milestone: "core" });
    await activate(c, "p1");
    expect((await call(c, "get", "/topics/x1/progress")).body.milestone).toBe("extended");
    expect((await call(c, "get", "/topics/j1/progress")).body.milestone).toBe("jr");
  });
});

describe("undo, snapshots and content updates under the two milestones", () => {
  it("undoing an extended lesson keeps Job Readiness and the full completion, suspends its revisions, and reopens it for the full milestone", async () => {
    const c = await setup();
    await jrDone(c);
    for (const t of ["x1", "x2"]) await lesson(c, t);
    for (const id of ["ex-x", "ex-cross"]) await doExercise(c, id);
    await assess(c, "as-x");
    await assess(c, "as-skill-ext");
    expect((await skillOf(c, "p1")).full.completedAt).not.toBeNull();
    expect((await lesson(c, "x1", "delete")).status).toBe(200);
    const k = await skillOf(c, "p1");
    expect(k).toMatchObject({ status: "completed", pendingUpdates: 0 }); // JR milestone is unaffected
    expect(k.full.completedAt).not.toBeNull();
    expect(k.full.pendingUpdates).toBe(1); // reopened for the full milestone
    expect((await Revision.find({ topicId: "x1" }).lean<Any[]>()).every((r) => r.suspended)).toBe(true);
    expect((await lesson(c, "x1")).status).toBe(200);
    expect((await skillOf(c, "p1")).full.pendingUpdates).toBe(0);
    expect(await Revision.countDocuments({ topicId: "x1" })).toBe(6);
  });

  it("undoing a Job Readiness lesson reopens it as a JR content update and never revokes completion", async () => {
    const c = await setup();
    await jrDone(c);
    expect((await lesson(c, "j1", "delete")).status).toBe(200);
    expect(await skillOf(c, "p1")).toMatchObject({ status: "completed", pendingUpdates: 1 });
    expect((await call(c, "get", "/topics/j1/progress")).body).toMatchObject({ tag: "reopened", canComplete: true });
    expect((await lesson(c, "j1")).status).toBe(200);
    expect((await skillOf(c, "p1")).pendingUpdates).toBe(0);
  });

  it("a later release: new JR items are Job Readiness updates; new extended items only affect the full milestone", async () => {
    const c = await setup();
    await jrDone(c);
    await activate(c, "other");
    const r2 = catalog();
    r2.contentVersion = "pr-2";
    r2.topics.push(topic("j3", "p1", 5, { jobReadiness: true }), topic("x3", "p1", 6));
    r2.externalAssessments.push(assessment("as-j3", "p1", ["j3"]));
    const c2: Ctx = { ...c, env: (await setupCatalog(r2, files())).env };
    const k = await skillOf(c2, "p1");
    expect(k).toMatchObject({ status: "completed", pendingUpdates: 2 }); // j3 and as-j3
    expect(k.full.total).toBe(11 + 3); // j3, x3 and as-j3 also join the full denominator
    const upd = (await call(c2, "get", "/progress/skills/p1")).body.updates.map((u: Any) => u.id).sort();
    expect(upd).toEqual(["as-j3", "j3"]); // x3 is extended: not a JR update
    expect((await lesson(c2, "j3")).status).toBe(200);
    expect((await assess(c2, "as-j3")).status).toBe(200);
    expect((await skillOf(c2, "p1")).pendingUpdates).toBe(0);
    expect((await call(c2, "get", "/progress")).body.activeSkillId).toBe("other");
    expect((await lesson(c2, "x3")).status).toBe(200); // extended learning available without switching skills
  });

  it("a P2 skill behaves like P1 (JR milestone, dual indicators)", async () => {
    const c = await setup();
    await activate(c, "p2");
    expect(await skillOf(c, "p2")).toMatchObject({ priority: "P2", dual: true, total: 1 });
    await lesson(c, "q1");
    expect(await skillOf(c, "p2")).toMatchObject({ status: "completed" });
  });

  it("two simultaneous completions of the last Job Readiness item complete the milestone once", async () => {
    const c = await setup();
    await activate(c, "p1");
    await lesson(c, "j1");
    await lesson(c, "j2");
    await doExercise(c, "ex-j");
    await assess(c, "as-j");
    await Promise.all([assess(c, "as-skill-jr"), assess(c, "as-skill-jr"), assess(c, "as-skill-jr")]);
    expect(await SkillProgress.countDocuments({ skillId: "p1", status: "completed" })).toBe(1);
    void C;
  });
});

describe("finalized rules: prerequisites, mixed-topic items, optional extended assessments", () => {
  const withExtras = (cat: Any) => {
    cat.skills.push(skill("after-p1", 5, { syllabusApproved: true, prerequisiteSkillIds: ["p1"] }), skill("after-base", 6, { priority: "P1", syllabusApproved: true, prerequisiteSkillIds: ["base"] }));
    cat.topics.push(topic("ap1", "after-p1", 1), topic("ab1", "after-base", 1, { jobReadiness: true }));
    cat.exercises.push(
      exercise("ex-flagged", "p1", ["j1", "x1"], { jobReadiness: true }), // mixed topics, explicitly JR
      exercise("ex-notjr", "p1", ["j1"], { jobReadiness: false }), // all topics JR, explicitly extended
      exercise("ex-optional", "p1", ["j1"], { mandatory: false, jobReadiness: true }) // not mandatory: never required
    );
    for (const id of ["ex-flagged", "ex-notjr", "ex-optional"]) cat.exerciseKeys.push({ exerciseId: id, hints: ["a", "b", "c"], solutionPath: `solutions/js/${id}.md` });
    cat.topics.find((t: Any) => t.id === "j1").exerciseIds.push("ex-flagged", "ex-notjr", "ex-optional");
    cat.topics.find((t: Any) => t.id === "x1").exerciseIds.push("ex-flagged");
  };
  const setupX = () => {
    const f = files();
    for (const id of ["ex-flagged", "ex-notjr", "ex-optional"]) f[`solutions/js/${id}.md`] = "# S\n";
    f["lessons/after-p1/ap1.md"] = "# a\n";
    f["lessons/after-base/ab1.md"] = "# b\n";
    return setupCatalog(catalog({ extra: withExtras }), f);
  };

  it("mixed-topic exercises default to extended; an explicit flag overrides; non-mandatory exercises are never required", async () => {
    const c = await setupX();
    await activate(c, "p1");
    const k = await skillOf(c, "p1");
    // JR: lessons j1, j2 + exercises ex-j and ex-flagged + assessments as-j and as-skill-jr = 6 (ex-cross mixed and ex-notjr overridden are extended; ex-optional not mandatory)
    expect(k).toMatchObject({ total: 6 });
    expect(k.full.total).toBe(4 + 5 + 4); // 4 lessons, 5 mandatory exercises (ex-j, ex-x, ex-cross, ex-flagged, ex-notjr), 4 required assessments
    await doExercise(c, "ex-flagged");
    await doExercise(c, "ex-notjr");
    await doExercise(c, "ex-optional");
    const after = await skillOf(c, "p1");
    expect(after.done).toBe(1); // only ex-flagged counts for Job Readiness
    expect(after.full.done).toBe(2);
  });

  it("P1/P2 prerequisites are satisfied by Job Readiness; P0 prerequisites need the full syllabus", async () => {
    const c = await setupX();
    expect((await skillOf(c, "after-p1")).prerequisiteWarnings).toEqual([{ id: "p1", title: "P1" }]);
    expect((await skillOf(c, "after-base")).prerequisiteWarnings).toEqual([{ id: "base", title: "BASE" }]);
    await jrDone(c);
    expect((await skillOf(c, "p1")).status).toBe("active"); // ex-flagged (explicit JR) is still open here
    await doExercise(c, "ex-flagged"); // p1 (P1): Job Readiness completed, full syllabus not
    expect((await skillOf(c, "p1")).full.completedAt).toBeNull();
    expect((await skillOf(c, "after-p1")).prerequisiteWarnings).toEqual([]); // JR is enough for a P1/P2 prerequisite
    expect((await skillOf(c, "after-base")).prerequisiteWarnings).toHaveLength(1);
    await activate(c, "base");
    await lesson(c, "b1");
    expect((await skillOf(c, "after-base")).prerequisiteWarnings).toHaveLength(1); // base lesson done, its required assessment is not
    await assess(c, "as-b");
    expect((await skillOf(c, "base")).status).toBe("completed"); // P0: completion IS the full syllabus
    expect((await skillOf(c, "after-base")).prerequisiteWarnings).toEqual([]);
    expect((await activate(c, "after-base")).status).toBe(200); // warnings never blocked it anyway
  });

  it("a prerequisite warning never blocks activation or completion", async () => {
    const c = await setupX();
    expect((await skillOf(c, "after-p1")).activation).toEqual({ allowed: true });
    expect((await activate(c, "after-p1")).status).toBe(200);
    expect((await lesson(c, "ap1")).status).toBe(200);
  });

  it("extended assessments, optional ones included, stay completable after Job Readiness", async () => {
    const c = await setupX();
    await jrDone(c);
    await doExercise(c, "ex-flagged");
    await activate(c, "other");
    expect((await assess(c, "as-opt")).status).toBe(200); // optional, extended (P1)
    expect((await assess(c, "as-x")).status).toBe(200);
    expect((await assess(c, "as-opt", "delete")).status).toBe(200);
  });

  it("never-activated skills stay readable and keep independent exercise access", async () => {
    const c = await setupX();
    expect((await call(c, "get", "/topics/j1/progress")).body).toMatchObject({ state: "not_started", canComplete: false, reason: "skill_not_active", milestone: "jr" });
    expect((await call(c, "get", "/topics/j1/lesson")).status).toBe(200);
    expect((await doExercise(c, "ex-j")).status).toBe(200);
    expect((await lesson(c, "j1")).status).toBe(409);
  });
});
