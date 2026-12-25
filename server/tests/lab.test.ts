import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { loadRelease } from "../src/content/loader";
import { LabProgress } from "../src/models/LabProgress";
import { PlanOverride } from "../src/models/PlanOverride";
import { Revision } from "../src/models/Revision";
import { SkillProgress } from "../src/models/SkillProgress";
import { TopicProgress } from "../src/models/TopicProgress";
import { TrackSubmission } from "../src/models/TrackSubmission";
import { resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs, makeContentDir } from "./contentFixture";
import { createSecondUser } from "./practiceFixture";
import { call, setupCatalog, skill, topic, type Any, type Ctx } from "./progressFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

const M = { sol: "SECRET-LAB-SOLUTION-BODY", ref: "SECRET-LAB-EVAL-REFERENCE", h1: "SECRET-LAB-HINT-ONE", h2: "SECRET-LAB-HINT-TWO", h3: "SECRET-LAB-HINT-THREE", crit: "SECRET-LAB-CRITERION" };
const C = { confirmed: true };

const scen = [
  { kind: "positive", name: "Happy path", description: "Valid input", expected: "Works" },
  { kind: "negative", name: "Bad input", description: "Invalid input", expected: "Rejected" },
  { kind: "edge", name: "Empty", description: "Nothing given", expected: "Handled" },
];
const lab = (id: string, category: string, project: string, order: number, over: Any = {}): Any => ({
  id, category, project, order, title: `Lab ${id}`, objective: `Objective of ${id}`, difficulty: "medium", estimatedMinutes: 90, skillIds: ["s0"], prerequisiteSkillIds: [], dependsOn: [],
  requirements: `Requirements of ${id}`, constraints: ["No libraries"], expectedBehaviour: "It behaves.", testScenarios: scen, debuggingGuidance: "Start from the symptom.",
  requirementChange: "Add one small change.", explanationInstructions: "Explain your approach.", readiness: "published", fixture: false, ...over,
});
const key = (id: string, over: Any = {}): Any => ({ exerciseId: id, hints: [`${M.h1} ${id}`, `${M.h2} ${id}`, `${M.h3} ${id}`], solutionPath: `solutions/lab/${id}.md`, evaluationReferencePath: `references/lab/${id}.md`, criteria: [`${M.crit} ${id}`], ...over });
const catalog = (): Any => ({
  schemaVersion: 1, contentVersion: "lab-1",
  categories: [{ id: "lang", title: "Languages", order: 0 }],
  skills: [skill("s0", 1, { syllabusApproved: true }), skill("s1", 2, { priority: "P1", syllabusApproved: true })],
  topics: [topic("t1", "s0", 1), topic("j1", "s1", 1, { jobReadiness: true })],
  labExercises: [
    lab("cw1", "castwise", "Media player", 1, { prerequisiteSkillIds: ["s0", "s1"], skillIds: ["s0", "s1"] }),
    lab("cw2", "castwise", "Media player", 2, { dependsOn: ["cw1"] }),
    lab("wp1", "company-1", "Retail checkout", 1, { skillIds: ["s1"], prerequisiteSkillIds: ["s1"] }),
    lab("gen1", "general", "Utilities", 1),
    lab("gen-draft", "general", "Utilities", 2, { readiness: "draft" }),
  ],
  labExerciseKeys: ["cw1", "cw2", "wp1", "gen1"].map((id) => key(id)),
});
const files = (): Record<string, string> => {
  const f: Record<string, string> = { "lessons/s0/t1.md": "# T1\n", "lessons/s1/j1.md": "# J1\n" };
  for (const id of ["cw1", "cw2", "wp1", "gen1"]) {
    f[`solutions/lab/${id}.md`] = `# Reference solution\n\n${M.sol} ${id}\n\n\`\`\`js\nconst done = true;\n\`\`\`\n`;
    f[`references/lab/${id}.md`] = `# Evaluation reference\n\n${M.ref} ${id}\n`;
  }
  return f;
};
const setup = () => setupCatalog(catalog(), files());
const json = (o: unknown) => ({ text: JSON.stringify(o), promptTokens: 10, completionTokens: 5 });
const evalReply = (n: number) => json({ dimensions: { accuracy: n, completeness: n, reasoning: n, testing: n, requirementChange: n, decisions: n, clarity: n }, summary: "Feedback.", strengths: ["Clear"], mistakes: ["A slip"], gaps: ["A gap"], improvements: ["Do X"] });
const sid = (n: number) => `sub-${String(n).padStart(8, "0")}`;
const get = async (c: Ctx, id: string, cookie?: string) => (await call(c, "get", `/lab/exercises/${id}`, undefined, cookie)).body.exercise;
const check = (c: Ctx, id: string, name: string, value = true) => call(c, "put", `/lab/exercises/${id}/checks`, { check: name, value });
const allChecks = async (c: Ctx, id: string) => { for (const n of ["independent", "testing", "debugging", "requirementChange"]) await check(c, id, n); };
const explain = (c: Ctx, id: string, n: number, text = "My explanation of the approach.") => call(c, "post", `/lab/exercises/${id}/submissions`, { clientSubmissionId: sid(n), explanation: text });
const finishAll = async (c: Ctx, id: string, n = 1, score = 8) => {
  await allChecks(c, id);
  c.env.ai.queue.push(evalReply(score));
  await explain(c, id, n);
  return call(c, "post", `/lab/exercises/${id}/complete`, C);
};
const anon = async (c: Ctx, m: "get" | "post" | "put", p: string) => (await (request(c.env.app) as Any)[m](`/api/v1${p}`).send({})).status;

describe("Lab listing, access and warnings", () => {
  it("lists the published exercises by category with progress, a recommendation and unpublished counts, and filters them", async () => {
    const c = await setup();
    const r = (await call(c, "get", "/lab/exercises")).body;
    expect(r.items.map((i: Any) => i.id)).toEqual(["cw1", "cw2", "wp1", "gen1"]); // castwise, company-1, general; draft hidden
    expect(r.summary.map((s: Any) => [s.category, s.total, s.completed, s.unpublished])).toEqual([["castwise", 2, 0, 0], ["company-1", 1, 0, 0], ["general", 1, 0, 1]]);
    expect(r.summary[0].projects).toEqual([{ project: "Media player", total: 2, completed: 0 }]);
    expect(r.recommendedId).toBe("cw1");
    expect(r.items.find((i: Any) => i.id === "cw2").warningCount).toBe(1); // depends on cw1
    expect(r.skills.map((s: Any) => s.id)).toEqual(["s0", "s1"]);
    const only = async (q: string) => (await call(c, "get", `/lab/exercises?${q}`)).body.items.map((i: Any) => i.id);
    expect(await only("category=company-1")).toEqual(["wp1"]);
    expect(await only("skill=s1")).toEqual(["cw1", "wp1"]);
    expect(await only("status=completed")).toEqual([]);
    expect((await call(c, "get", "/lab/exercises?category=other")).status).toBe(400);
    expect((await call(c, "get", "/lab/exercises?bogus=1")).status).toBe(400);
    await finishAll(c, "cw1");
    const after = (await call(c, "get", "/lab/exercises")).body;
    expect(after.recommendedId).toBe("cw2"); // next exercise whose dependency is done
    expect(after.summary[0]).toMatchObject({ completed: 1, total: 2 });
    expect(await only("status=completed")).toEqual(["cw1"]);
  });

  it("opens every published exercise from day one: unmet prerequisites and dependencies only warn", async () => {
    const c = await setup();
    const d = await get(c, "cw2");
    expect(d.warnings).toEqual({ prerequisites: [], dependencies: [{ id: "cw1", title: "Lab cw1" }] });
    const e = await get(c, "cw1");
    expect(e.warnings.prerequisites.map((p: Any) => [p.id, p.status])).toEqual([["s0", "not_started"], ["s1", "not_started"]]);
    expect(e.warnings.prerequisites[0].link).toBe("/learning/s0/t1");
    expect(e.skills.map((s: Any) => s.id)).toEqual(["s0", "s1"]);
    // nothing is blocked: hints, checks and an explanation work with unmet prerequisites and without the dependency
    expect((await call(c, "post", "/lab/exercises/cw2/hints/next", { level: 1 })).status).toBe(200);
    expect((await check(c, "cw2", "independent")).status).toBe(200);
    // satisfying a prerequisite (P0 full / P1 JR completion = completed) removes its warning
    await SkillProgress.create({ userId: c.userId, skillId: "s0", status: "completed", activatedAt: new Date(), completedAt: new Date() });
    await SkillProgress.create({ userId: c.userId, skillId: "s1", status: "active", activatedAt: new Date() });
    expect((await get(c, "cw1")).warnings.prerequisites.map((p: Any) => [p.id, p.status])).toEqual([["s1", "active"]]);
    await SkillProgress.updateOne({ skillId: "s1" }, { $set: { status: "completed" } });
    expect((await get(c, "cw1")).warnings.prerequisites).toEqual([]);
    // unpublished exercises do not exist for the learner
    expect((await call(c, "get", "/lab/exercises/gen-draft")).status).toBe(404);
    expect((await call(c, "get", "/lab/exercises/nope")).status).toBe(404);
    expect((await call(c, "get", "/lab/exercises/BAD ID")).status).toBe(404);
  });
});

describe("LAB-01: status filters across completion and retries", () => {
  it("Completed means completed at least once; In progress includes retries; combined with category and skill", async () => {
    const c = await setup();
    const only = async (q: string) => (await call(c, "get", `/lab/exercises?${q}`)).body.items.map((i: Any) => i.id);
    // before any activity
    expect(await only("status=completed")).toEqual([]);
    expect(await only("status=in_progress")).toEqual([]);
    expect(await only("status=not_started")).toEqual(["cw1", "cw2", "wp1", "gen1"]);
    // started but not completed
    await check(c, "cw1", "independent");
    expect(await only("status=in_progress")).toEqual(["cw1"]);
    expect(await only("status=completed")).toEqual([]);
    // completed
    await finishAll(c, "cw1");
    expect(await only("status=completed")).toEqual(["cw1"]);
    expect(await only("status=in_progress")).toEqual([]);
    expect(await only("status=not_started")).toEqual(["cw2", "wp1", "gen1"]);
    // practise again: still completed (history) AND in progress (current run): both filters list it, progress counts are unchanged
    await call(c, "post", "/lab/exercises/cw1/retry", {});
    expect(await only("status=completed")).toEqual(["cw1"]);
    expect(await only("status=in_progress")).toEqual(["cw1"]);
    const summary = (await call(c, "get", "/lab/exercises")).body.summary;
    expect(summary[0]).toMatchObject({ completed: 1, total: 2 });
    expect(summary.reduce((n: number, s: Any) => n + s.completed, 0)).toBe((await only("status=completed")).length);
    // combined filters stay correct
    expect(await only("category=castwise&status=completed")).toEqual(["cw1"]);
    expect(await only("category=castwise&status=in_progress")).toEqual(["cw1"]);
    expect(await only("category=company-1&status=completed")).toEqual([]);
    expect(await only("category=general&status=in_progress")).toEqual([]);
    expect(await only("skill=s1&status=completed")).toEqual(["cw1"]);
    expect(await only("skill=s0&category=castwise&status=not_started")).toEqual(["cw2"]);
    // the row itself keeps its labels and counters
    const row = (await call(c, "get", "/lab/exercises?status=completed")).body.items[0];
    expect(row).toMatchObject({ id: "cw1", status: "in_progress", completedBefore: true, retryCount: 1 });
    // finishing the second run keeps one entry per exercise
    await finishAll(c, "cw1", 2);
    expect(await only("status=completed")).toEqual(["cw1"]);
    expect(await only("status=in_progress")).toEqual([]);
    expect((await get(c, "cw1")).solution).toContain(M.sol);
  });
});

describe("hints", () => {
  it("unlock one at a time, in order, persist across devices and never expose locked hints", async () => {
    const c = await setup();
    const before = JSON.stringify([(await call(c, "get", "/lab/exercises")).body, await get(c, "cw1")]);
    for (const m of [M.h1, M.h2, M.h3]) expect(before).not.toContain(m);
    expect((await call(c, "post", "/lab/exercises/cw1/hints/next", { level: 2 })).body.error.code).toBe("hint_out_of_order");
    const h1 = await call(c, "post", "/lab/exercises/cw1/hints/next", { level: 1 });
    expect(h1.body.exercise.hints).toEqual([`${M.h1} cw1`]);
    expect(JSON.stringify(h1.body)).not.toContain(M.h2);
    expect((await call(c, "post", "/lab/exercises/cw1/hints/next", { level: 1 })).status).toBe(409); // repeat is refused, state returned
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    expect((await get(c, "cw1", other)).hints).toEqual([]); // another learner's state is separate
    expect((await call(c, "post", "/lab/exercises/cw1/hints/next", { level: 2 })).body.exercise.hints).toHaveLength(2);
    await call(c, "post", "/lab/exercises/cw1/hints/next", { level: 3 });
    expect((await get(c, "cw1")).hints).toEqual([`${M.h1} cw1`, `${M.h2} cw1`, `${M.h3} cw1`]);
    expect((await call(c, "post", "/lab/exercises/cw1/hints/next", { level: 4 })).status).toBe(400);
    expect((await get(c, "cw1")).state).toMatchObject({ hintsUnlocked: 3, status: "in_progress" });
  });
});

describe("the five completion checks and the written explanation", () => {
  it("blocks completion while any check is missing, and a failed evaluation cannot satisfy the fifth", async () => {
    const c = await setup();
    expect((await call(c, "post", "/lab/exercises/cw1/complete", {})).status).toBe(400); // needs confirmation
    let r = await call(c, "post", "/lab/exercises/cw1/complete", C);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("checks_incomplete");
    expect(r.body.detail.missing).toEqual(["independent", "testing", "debugging", "requirementChange", "explanation"]);
    for (const n of ["independent", "testing", "debugging", "requirementChange"]) {
      await check(c, "cw1", n);
      expect((await call(c, "post", "/lab/exercises/cw1/complete", C)).status).toBe(409);
    }
    expect((await get(c, "cw1")).canComplete).toBe(false);
    c.env.ai.failNext("ai_unavailable");
    expect((await explain(c, "cw1", 1)).status).toBe(503);
    c.env.ai.queue.push({ text: "garbage" });
    expect((await explain(c, "cw1", 1)).body.error.code).toBe("ai_invalid_response");
    r = await call(c, "post", "/lab/exercises/cw1/complete", C);
    expect(r.body.detail.missing).toEqual(["explanation"]); // the saved but unevaluated explanation does not count
    expect((await get(c, "cw1")).submissions[0]).toMatchObject({ status: "pending", explanation: "My explanation of the approach." });
    // an unchecked box removes the check again
    await check(c, "cw1", "testing", false);
    expect((await call(c, "post", "/lab/exercises/cw1/complete", C)).body.detail.missing).toEqual(["testing", "explanation"]);
    expect((await call(c, "put", "/lab/exercises/cw1/checks", { check: "explanation", value: true })).status).toBe(400); // the fifth check is never self-attested
    expect((await call(c, "put", "/lab/exercises/cw1/checks", { check: "testing", value: true, extra: 1 })).status).toBe(400);
  });

  it("accepts a successful LOW-score evaluation as the fifth check; the score is diagnostic, not a pass mark", async () => {
    const c = await setup();
    await allChecks(c, "cw1");
    c.env.ai.queue.push(evalReply(1));
    const s = await explain(c, "cw1", 1);
    expect(s.status).toBe(200);
    expect(s.body.submission).toMatchObject({ status: "evaluated", evaluation: { score: 10, summary: "Feedback.", strengths: ["Clear"], gaps: ["A gap"] } });
    expect(s.body.submission.evaluation.dimensions).toHaveProperty("requirementChange", 1);
    expect(s.body.exercise).toMatchObject({ canComplete: true, missing: [] });
    const done = await call(c, "post", "/lab/exercises/cw1/complete", C);
    expect(done.status).toBe(200);
    expect(done.body.exercise.state).toMatchObject({ status: "completed", completionCount: 1 });
    expect((await call(c, "post", "/lab/exercises/cw1/complete", C)).body.error.code).toBe("already_completed");
    expect((await call(c, "put", "/lab/exercises/cw1/checks", { check: "testing", value: false })).body.error.code).toBe("already_completed");
  });

  it("computes the score on the server from validated dimensions and rejects out-of-range or incomplete provider replies", async () => {
    const c = await setup();
    c.env.ai.queue.push(json({ dimensions: { accuracy: 10, completeness: 10, reasoning: 10, testing: 10, requirementChange: 10, decisions: 10, clarity: 10 }, summary: "s", strengths: [], mistakes: [], gaps: [], improvements: [], score: 5 }));
    expect((await explain(c, "gen1", 1)).body.submission.evaluation.score).toBe(100); // a score claimed by the model is ignored
    c.env.ai.queue.push(json({ dimensions: { accuracy: 11, completeness: 1, reasoning: 1, testing: 1, requirementChange: 1, decisions: 1, clarity: 1 }, summary: "s", strengths: [], mistakes: [], gaps: [], improvements: [] }));
    expect((await explain(c, "gen1", 2, "Second")).body.error.code).toBe("ai_invalid_response");
    c.env.ai.queue.push(json({ dimensions: { accuracy: 5 }, summary: "s", strengths: [], mistakes: [], gaps: [], improvements: [] }));
    expect((await explain(c, "gen1", 3, "Third")).body.error.code).toBe("ai_invalid_response");
    expect(await TrackSubmission.countDocuments({ questionId: "lab:gen1", status: "evaluated" })).toBe(1);
  });

  it("retries an evaluation with the same id without duplicate attempts", async () => {
    const c = await setup();
    c.env.ai.failNext("ai_unavailable");
    const f = await explain(c, "cw1", 1);
    expect(f.status).toBe(503);
    expect(f.body.submission).toMatchObject({ status: "pending", attempt: 1 });
    c.env.ai.queue.push(evalReply(6));
    const ok = await explain(c, "cw1", 1);
    expect(ok.body.submission).toMatchObject({ status: "evaluated", attempt: 1 });
    expect(await TrackSubmission.countDocuments({ questionId: "lab:cw1" })).toBe(1);
    const n = c.env.ai.calls.length;
    expect((await explain(c, "cw1", 1)).body.submission.status).toBe("evaluated");
    expect(c.env.ai.calls.length).toBe(n); // no second model call
    expect((await explain(c, "cw1", 1, "different text")).body.error.code).toBe("id_reused");
    expect((await explain(c, "cw1", 2, "")).status).toBe(400);
    expect((await explain(c, "cw1", 3, "y".repeat(6001))).status).toBe(400);
    c.env.ai.delayMs = 120;
    c.env.ai.queue.push(evalReply(7));
    const [x, y] = await Promise.all([explain(c, "cw1", 4, "Parallel"), explain(c, "cw1", 4, "Parallel")]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    expect(await TrackSubmission.countDocuments({ clientSubmissionId: sid(4) })).toBe(1);
    expect((await get(c, "cw1")).submissions.map((s: Any) => s.attempt)).toEqual([1, 2]); // history kept
  });
});

describe("reference solution protection", () => {
  it("stays server-side until all five checks are satisfied, then unlocks permanently, also during retries and for any score", async () => {
    const c = await setup();
    const all = async () => JSON.stringify([(await call(c, "get", "/lab/exercises")).body, await get(c, "cw1")]);
    expect(await all()).not.toContain(M.sol);
    await allChecks(c, "cw1");
    expect(JSON.stringify((await call(c, "get", "/lab/exercises/cw1")).body)).not.toContain(M.sol);
    c.env.ai.queue.push(evalReply(0)); // the lowest possible score
    await explain(c, "cw1", 1);
    expect(await all()).not.toContain(M.sol); // an evaluation alone does not unlock it
    const done = await call(c, "post", "/lab/exercises/cw1/complete", C);
    expect(done.body.exercise).toMatchObject({ solutionUnlocked: true });
    expect(done.body.exercise.solution).toContain(`${M.sol} cw1`);
    // practise again: checks restart, completion history and the solution stay
    const again = await call(c, "post", "/lab/exercises/cw1/retry", {});
    expect(again.body.exercise.state).toMatchObject({ status: "in_progress", retryCount: 1, completionCount: 1, checks: { independent: false, testing: false, debugging: false, requirementChange: false, explanation: false } });
    expect(again.body.exercise.solution).toContain(M.sol); // never relocked while a retry is underway
    expect((await call(c, "post", "/lab/exercises/cw1/complete", C)).body.detail.missing).toContain("explanation"); // the new run needs its own evaluation
    await allChecks(c, "cw1");
    c.env.ai.queue.push(evalReply(9));
    await explain(c, "cw1", 2);
    const second = await call(c, "post", "/lab/exercises/cw1/complete", C);
    expect(second.body.exercise.state).toMatchObject({ status: "completed", completionCount: 2 });
    expect((await call(c, "post", "/lab/exercises/cw1/retry", {})).status).toBe(200);
    expect((await get(c, "cw1")).solution).toContain(M.sol);
    expect((await call(c, "post", "/lab/exercises/gen1/retry", {})).body.error.code).toBe("not_completed"); // nothing to practise again yet
    // another learner has no access
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    expect(JSON.stringify(await get(c, "cw1", other))).not.toContain(M.sol);
    expect((await get(c, "cw1", other)).solutionUnlocked).toBe(false);
  });

  it("never sends the reference solution or hints to the model, and keeps the evaluation reference and criteria out of every response", async () => {
    const c = await setup();
    await call(c, "post", "/lab/exercises/cw1/hints/next", { level: 1 });
    await allChecks(c, "cw1");
    c.env.ai.queue.push(evalReply(5));
    const s = await explain(c, "cw1", 1, "I used a queue.");
    const payload = c.env.ai.payloads.join("\n");
    expect(payload).not.toContain(M.sol);
    expect(payload).not.toContain(M.h1);
    expect(payload).toContain(M.ref); // the private evaluation reference is for the evaluator only
    expect(payload).toContain(M.crit);
    expect(payload).not.toContain("test-key-not-real");
    expect(c.env.ai.calls[0].messages).toEqual([{ role: "user", content: "<learner_explanation>\nI used a queue.\n</learner_explanation>" }]);
    expect(c.env.ai.calls[0].system).toContain("cannot run anything");
    const done = await call(c, "post", "/lab/exercises/cw1/complete", C);
    const everything = JSON.stringify([s.body, done.body, (await call(c, "get", "/lab/exercises")).body, await get(c, "cw1")]);
    expect(everything).not.toContain(M.ref);
    expect(everything).not.toContain(M.crit);
    expect(everything).not.toContain("solutionPath");
    expect(everything).not.toContain("evaluationReferencePath");
  });
});

describe("independence from curriculum progress", () => {
  it("completing Lab exercises changes no skill, lesson, revision, plan state or interview eligibility", async () => {
    const c = await setup();
    await SkillProgress.create({ userId: c.userId, skillId: "s0", status: "active", activatedAt: new Date() });
    const snapshot = async () => JSON.stringify({ skills: await SkillProgress.find().lean(), topics: await TopicProgress.find().lean(), revisions: await Revision.countDocuments(), overrides: await PlanOverride.countDocuments(), plan: (await call(c, "get", "/plan")).body, elig: (await call(c, "get", "/interviews/eligibility")).body, progress: (await call(c, "get", "/progress")).body, dash: (await call(c, "get", "/dashboard")).body });
    const before = await snapshot();
    expect((await finishAll(c, "cw1")).status).toBe(200);
    expect((await finishAll(c, "wp1", 2)).status).toBe(200);
    expect(await snapshot()).toBe(before);
    expect(await LabProgress.countDocuments({ status: "completed" })).toBe(2);
  });
});

describe("authentication and isolation", () => {
  it("requires sign-in and scopes all state to the learner", async () => {
    const c = await setup();
    for (const [m, p] of [["get", "/lab/exercises"], ["get", "/lab/exercises/cw1"], ["put", "/lab/exercises/cw1/checks"], ["post", "/lab/exercises/cw1/hints/next"], ["post", "/lab/exercises/cw1/complete"], ["post", "/lab/exercises/cw1/retry"], ["post", "/lab/exercises/cw1/submissions"]] as const) expect(await anon(c, m, p), `${m} ${p}`).toBe(401);
    await finishAll(c, "cw1");
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    const d = await get(c, "cw1", other);
    expect(d.state).toMatchObject({ status: "not_started", completionCount: 0 });
    expect(d.submissions).toEqual([]);
    expect((await call(c, "get", "/lab/exercises", undefined, other)).body.summary[0].completed).toBe(0);
    expect((await call(c, "post", "/lab/exercises/cw1/complete", C, other)).body.error.code).toBe("checks_incomplete");
  });

  it("returns the refreshed exercise with a conflict", async () => {
    const c = await setup();
    const r = await call(c, "post", "/lab/exercises/cw1/hints/next", { level: 3 });
    expect(r.status).toBe(409);
    expect(r.body.exercise).toMatchObject({ id: "cw1", state: { hintsUnlocked: 0 } });
  });
});

describe("Lab content contract", () => {
  const load = (cat: Any, f: Record<string, string> = files()) => loadRelease(makeContentDir(cat, f).dir, { requireLock: false });
  it("accepts the fixture catalog and exposes no Lab content through the curriculum projection", async () => {
    expect(load(catalog()).ok).toBe(true);
    const c = await setup();
    const api = JSON.stringify((await call(c, "get", "/curriculum")).body);
    for (const m of [M.sol, M.ref, M.h1, "labExercises", "evaluationReferencePath"]) expect(api).not.toContain(m);
  });
  it("rejects incomplete, unsafe or inconsistent Lab content", () => {
    const bad = (mut: (c: Any) => void, re: RegExp, f?: Record<string, string>) => {
      const c = catalog();
      mut(c);
      const r = load(c, f);
      expect(r.ok, re.source).toBe(false);
      expect(r.errors.join("\n")).toMatch(re);
    };
    bad((c) => (c.labExerciseKeys[0].hints = ["a", "b"]), /exactly three hints/);
    bad((c) => (c.labExerciseKeys[0].hints = ["a", "b", "c", "d"]), /exactly three hints/);
    bad((c) => (c.labExerciseKeys[0].criteria = []), /evaluation criteria are required/);
    bad((c) => (c.labExerciseKeys = c.labExerciseKeys.slice(1)), /needs its key record/);
    bad((c) => (c.labExercises[0].testScenarios = scen.filter((s) => s.kind !== "negative")), /negative test scenario/);
    bad((c) => (c.labExercises[0].testScenarios = scen.filter((s) => s.kind !== "edge")), /edge test scenario/);
    bad((c) => (c.labExercises[0].skillIds = ["nope"]), /unknown skill nope/);
    bad((c) => (c.labExercises[0].prerequisiteSkillIds = ["nope"]), /unknown skill nope/);
    bad((c) => (c.labExercises[1].dependsOn = ["nope"]), /unknown dependency/);
    bad((c) => (c.labExercises[0].dependsOn = ["cw1"]), /depend on itself/);
    bad((c) => (c.labExercises[0].dependsOn = ["cw2"]), /dependency cycle/);
    bad((c) => (c.labExercises[2].project = "company-2 billing"), /company-2 has no practical rebuild/);
    bad((c) => (c.labExercises[0].category = "company-9"), /category/);
    bad((c) => c.labExercises.push({ ...c.labExercises[0] }), /duplicate lab exercise id/);
    bad((c) => (c.labExerciseKeys[0].solutionPath = "lessons/x.md"), /solutions\/\*\*\/\*\.md/);
    bad((c) => (c.labExerciseKeys[0].evaluationReferencePath = "references/../x.md"), /references/);
    bad((c) => (c.labExerciseKeys[0].solutionPath = "solutions/lab/missing.md"), /solution file not found/);
    bad((c) => (c.labExerciseKeys[0].evaluationReferencePath = "references/lab/missing.md"), /reference answer file not found/);
    bad((c) => (c.labExercises[1].dependsOn = ["gen-draft"]), /is not published/);
    bad((c) => (c.labExercises[1].fixture = true), /fixture exercise cannot depend on a real exercise/);
  });
  it("includes Lab content in the release digest only when published, and in the id lock", () => {
    const base = catalog();
    const none = { ...base, labExercises: [], labExerciseKeys: [] };
    const a = load(none).snapshot!.digest;
    const b = load(base).snapshot!.digest;
    expect(a).not.toBe(b);
    const edited = { ...files(), "solutions/lab/cw1.md": "# changed solution\n" };
    expect(load(base, edited).snapshot!.digest).not.toBe(b);
    const editedRef = { ...files(), "references/lab/cw1.md": "# changed reference\n" };
    expect(load(base, editedRef).snapshot!.digest).not.toBe(b);
    const draftOnly = catalog();
    draftOnly.labExercises = [lab("only-draft", "general", "X", 1, { readiness: "draft" })];
    draftOnly.labExerciseKeys = [];
    expect(load(draftOnly).snapshot!.digest).toBe(a); // drafts never change a release
    expect(load(base).snapshot!.privateLab.get("cw1")?.hints).toHaveLength(3);
  });
});
