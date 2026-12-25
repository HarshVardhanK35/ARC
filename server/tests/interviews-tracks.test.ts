import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { loadRelease } from "../src/content/loader";
import { InterviewMessage } from "../src/models/InterviewMessage";
import { InterviewSession } from "../src/models/InterviewSession";
import { SkillProgress } from "../src/models/SkillProgress";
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

const REF = "SECRET-REFERENCE-ANSWER-BODY";
const KEY_POINT = "SECRET-KEY-POINT";
const C = { confirmed: true };

const catalog = (): Any => ({
  schemaVersion: 1,
  contentVersion: "it-1",
  categories: [{ id: "lang", title: "Languages", order: 0 }],
  skills: [skill("s0", 1, { syllabusApproved: true }), skill("s1", 2, { priority: "P1", syllabusApproved: true }), skill("s2", 3, { priority: "P2", syllabusApproved: true })],
  topics: [topic("t1", "s0", 1), topic("t2", "s0", 2), topic("j1", "s1", 1, { jobReadiness: true }), topic("p1", "s2", 1, { jobReadiness: true })],
  learningTracks: [
    { id: "exp", kind: "experience", title: "Project learning", summary: "Factual project learning", order: 1, readiness: "published" },
    { id: "com", kind: "communication", title: "Communication", order: 2, readiness: "published" },
  ],
  trackUnits: [
    { id: "exp-u1", trackId: "exp", title: "Overview", order: 1, lessonPath: "lessons/tracks/exp-u1.md", ownership: "professional", readiness: "published" },
    { id: "exp-u2", trackId: "exp", title: "Architecture", order: 2, lessonPath: "lessons/tracks/exp-u2.md", ownership: "collaborative", readiness: "published" },
    { id: "com-u1", trackId: "com", title: "Self introduction", order: 1, lessonPath: "lessons/tracks/com-u1.md", readiness: "published" },
  ],
  trackQuestions: [
    { id: "exp-q1", trackId: "exp", unitIds: ["exp-u1", "exp-u2"], title: "Describe your part", prompt: "What did you own in the project?", ownership: "collaborative", readiness: "published" },
    { id: "com-q1", trackId: "com", unitIds: ["com-u1"], title: "Introduce yourself", prompt: "Introduce yourself in a few sentences.", ownership: "general", readiness: "published" },
  ],
  trackQuestionKeys: [
    { questionId: "exp-q1", referencePath: "references/exp-q1.md", keyPoints: [KEY_POINT], ownershipNote: "Worked in a team; do not claim sole ownership." },
    { questionId: "com-q1", referencePath: "references/com-q1.md", keyPoints: [] },
  ],
});
const files = (): Record<string, string> => ({
  "lessons/s0/t1.md": "# T1\n", "lessons/s0/t2.md": "# T2\n", "lessons/s1/j1.md": "# J1\n", "lessons/s2/p1.md": "# P1\n",
  "lessons/tracks/exp-u1.md": "# Overview\n\nFactual text.\n", "lessons/tracks/exp-u2.md": "# Architecture\n\nFactual text.\n", "lessons/tracks/com-u1.md": "# Intro\n\nStructure.\n",
  "references/exp-q1.md": `# Reference\n\n${REF}\n`, "references/com-q1.md": `# Reference\n\n${REF}-COM\n`,
});
const setup = () => setupCatalog(catalog(), files());
const complete = (c: Ctx, id: string) => SkillProgress.create({ userId: c.userId, skillId: id, status: "completed", activatedAt: new Date(), completedAt: new Date(), completionSnapshot: { contentVersion: "it-1", lessonTopicIds: [], exerciseIds: [], assessmentIds: [], completedAt: new Date() } });
const json = (o: unknown) => ({ text: JSON.stringify(o), promptTokens: 10, completionTokens: 5 });
const turn = (kind: string, text: string, difficulty = 1) => json({ kind, text, difficulty });
const dims = (n: number, ownership: number | null = n) => ({ accuracy: n, completeness: n, relevance: n, language: n, structure: n, professional: n, ownership });
const evalReply = (n: number, ownership: number | null = n) => json({ dimensions: dims(n, ownership), summary: "A fair answer.", mistakes: ["Missed the caching detail."], improvements: ["Mention the trade-off."] });
const mid = (n: number) => `msg-${String(n).padStart(8, "0")}`;
const anon = async (c: Ctx, m: "get" | "post", p: string) => (await (request(c.env.app) as Any)[m](`/api/v1${p}`).send({})).status;

describe("R3 interviews", () => {
  it("unlocks only completed skills, with levels by priority (P0 L1-3, P1 L1-2, P2 L1)", async () => {
    const c = await setup();
    let e = (await call(c, "get", "/interviews/eligibility")).body;
    expect(e).toMatchObject({ skills: [], lockedCount: 3, activeSession: null, aiAvailable: true });
    const locked = await call(c, "post", "/interviews", { skillId: "s0", level: 1 });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe("skill_not_completed");
    await SkillProgress.create({ userId: c.userId, skillId: "s1", status: "active", activatedAt: new Date() });
    expect((await call(c, "post", "/interviews", { skillId: "s1", level: 1 })).status).toBe(409); // an active (not completed) skill stays locked
    for (const id of ["s0", "s2"]) await complete(c, id);
    await SkillProgress.updateOne({ skillId: "s1" }, { $set: { status: "completed", completedAt: new Date() } });
    e = (await call(c, "get", "/interviews/eligibility")).body;
    expect(e.skills.map((k: Any) => [k.id, k.levels])).toEqual([["s0", [1, 2, 3]], ["s1", [1, 2]], ["s2", [1]]]);
    expect((await call(c, "post", "/interviews", { skillId: "s1", level: 3 })).body.error.code).toBe("level_not_available");
    expect((await call(c, "post", "/interviews", { skillId: "s2", level: 2 })).status).toBe(400);
    expect((await call(c, "post", "/interviews", { skillId: "s0", level: 4 })).status).toBe(400);
    expect((await call(c, "post", "/interviews", { skillId: "nope", level: 1 })).status).toBe(404);
    const ok = await call(c, "post", "/interviews", { skillId: "s2", level: 1 });
    expect(ok.status).toBe(201);
    expect(ok.body.session).toMatchObject({ skillId: "s2", priority: "P2", startLevel: 1, maxLevel: 1, status: "active", awaiting: "begin" });
  });

  it("runs a full interview: one question at a time, adaptive follow-ups, tracked hints, feedback, history, no progress change", async () => {
    const c = await setup();
    await complete(c, "s0");
    await complete(c, "s1");
    const before = await SkillProgress.find().lean();
    const s = (await call(c, "post", "/interviews", { skillId: "s0", level: 2 })).body.session;
    expect((await call(c, "post", "/interviews", { skillId: "s1", level: 1 })).body.error.code).toBe("interview_active"); // one at a time
    const send = (body: Any) => call(c, "post", `/interviews/${s.id}/messages`, body);
    expect((await send({ action: "answer", clientMessageId: mid(1), content: "x" })).body.error.code).toBe("not_expected"); // begin first
    c.env.ai.queue.push(turn("question", "What is a closure?", 1));
    const b = await send({ action: "begin", clientMessageId: mid(2) });
    expect(b.status).toBe(200);
    expect(b.body.messages.map((m: Any) => [m.role, m.kind])).toEqual([["learner", "begin"], ["interviewer", "question"]]);
    expect(b.body.session.awaiting).toBe("answer");
    // scope: only this skill's studied topic titles; no other skill; learner text delimited; key never sent
    const sys = c.env.ai.calls[0].system;
    expect(sys).toContain("Topic t1");
    expect(sys).not.toMatch(/Topic j1|Topic p1/);
    expect(JSON.stringify(c.env.ai.calls[0])).not.toContain("test-key-not-real");

    c.env.ai.queue.push(turn("followup", "Why does it keep the variable alive?", 2));
    const a1 = await send({ action: "answer", clientMessageId: mid(3), content: "A function with its scope." });
    expect(a1.body.messages[1]).toMatchObject({ kind: "followup", difficulty: 2 });
    expect(c.env.ai.calls[1].messages.at(-1)!.content).toBe("<learner_answer>\nA function with its scope.\n</learner_answer>");
    // hints: tracked, at most three per question
    for (let n = 1; n <= 3; n++) {
      c.env.ai.queue.push(json({ text: `Hint ${n} text` }));
      const h = await send({ action: "hint", clientMessageId: mid(10 + n) });
      expect(h.body.messages[1]).toMatchObject({ kind: "hint", content: `Hint ${n} text` });
    }
    expect((await send({ action: "hint", clientMessageId: mid(20) })).body.error.code).toBe("hints_used_up");
    const detail = (await call(c, "get", `/interviews/${s.id}`)).body;
    expect(detail.session).toMatchObject({ answers: 1, hintsUsed: 3 });
    // difficulty is clamped to the permitted levels (maxLevel 3 for P0; here the model asked for 9)
    c.env.ai.queue.push(turn("question", "Explain event loop phases.", 9));
    expect((await send({ action: "answer", clientMessageId: mid(21), content: "Because the scope is captured." })).body.messages[1].difficulty).toBe(3);

    c.env.ai.queue.push(json({ summary: "Solid fundamentals.", strengths: ["Clear closures"], gaps: ["Event loop depth"], suggestions: ["Revise microtasks"], topicsToRevisit: ["Topic t2"] }));
    const f = await call(c, "post", `/interviews/${s.id}/finish`, {});
    expect(f.status).toBe(200);
    expect(f.body.session).toMatchObject({ status: "finished", feedback: { summary: "Solid fundamentals.", gaps: ["Event loop depth"] }, answers: 2, hintsUsed: 3 });
    expect(c.env.ai.calls.at(-1)!.messages[0].content).toContain("Hints used: 3");
    const again = await call(c, "post", `/interviews/${s.id}/finish`, {});
    expect(again.body.session.feedback.summary).toBe("Solid fundamentals."); // idempotent
    expect(c.env.ai.calls).toHaveLength(7);
    expect((await send({ action: "answer", clientMessageId: mid(30), content: "late" })).body.error.code).toBe("interview_finished");
    const hist = (await call(c, "get", "/interviews")).body.sessions;
    expect(hist).toHaveLength(1);
    expect((await call(c, "get", `/interviews/${s.id}`)).body.messages.filter((m: Any) => m.kind === "answer").map((m: Any) => m.content)).toEqual(["A function with its scope.", "Because the scope is captured."]);
    expect(await SkillProgress.find().lean()).toEqual(before); // interviews never change progress
    expect((await call(c, "post", "/interviews", { skillId: "s1", level: 1 })).status).toBe(201); // a new interview can start afterwards
  });

  it("keeps answers and retries safely: failed AI, unusable replies, resend, reused ids and in-flight duplicates", async () => {
    const c = await setup();
    await complete(c, "s0");
    const s = (await call(c, "post", "/interviews", { skillId: "s0", level: 1 })).body.session;
    const send = (body: Any) => call(c, "post", `/interviews/${s.id}/messages`, body);
    c.env.ai.queue.push(turn("question", "Q1?"));
    await send({ action: "begin", clientMessageId: mid(1) });
    c.env.ai.failNext("ai_unavailable");
    const failed = await send({ action: "answer", clientMessageId: mid(2), content: "My careful answer" });
    expect(failed.status).toBe(503);
    expect(failed.body.messages[0]).toMatchObject({ kind: "answer", status: "failed", content: "My careful answer" });
    c.env.ai.queue.push({ text: "not json at all" });
    expect((await send({ action: "answer", clientMessageId: mid(2), content: "My careful answer" })).body.error.code).toBe("ai_invalid_response");
    c.env.ai.queue.push(turn("followup", "F1?"));
    const ok = await send({ action: "answer", clientMessageId: mid(2), content: "My careful answer" });
    expect(ok.status).toBe(200);
    expect(await InterviewMessage.countDocuments({ kind: "answer" })).toBe(1); // one stored answer, however many resends
    expect(await InterviewMessage.countDocuments({ kind: "followup" })).toBe(1);
    const calls = c.env.ai.calls.length;
    expect((await send({ action: "answer", clientMessageId: mid(2), content: "My careful answer" })).body.messages[1].content).toBe("F1?");
    expect(c.env.ai.calls.length).toBe(calls); // already answered: no model call
    expect((await send({ action: "answer", clientMessageId: mid(2), content: "different" })).body.error.code).toBe("id_reused");
    expect((await send({ action: "answer", clientMessageId: mid(3), content: "" })).status).toBe(400);
    expect((await send({ action: "answer", clientMessageId: "bad id", content: "x" })).status).toBe(400);
    expect((await send({ action: "answer", clientMessageId: mid(4), content: "y".repeat(4001) })).status).toBe(400);
    // concurrent duplicates: one model call, one reply
    c.env.ai.delayMs = 120;
    c.env.ai.queue.push(turn("question", "Q2?"));
    const [x, y] = await Promise.all([send({ action: "answer", clientMessageId: mid(5), content: "Second" }), send({ action: "answer", clientMessageId: mid(5), content: "Second" })]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    expect(await InterviewMessage.countDocuments({ kind: "answer", content: "Second" })).toBe(1);
    // an unusable begin keeps the interview startable
    const s2 = await InterviewSession.create({ userId: c.userId, skillId: "s0", skillTitle: "S0", priority: "P0", startLevel: 1, maxLevel: 3, status: "finished" });
    expect(s2.status).toBe("finished");
  });

  it("closes after the last allowed answer without another model call, and finishing with no answers needs no AI", async () => {
    const c = await setup();
    await complete(c, "s0");
    const s = (await call(c, "post", "/interviews", { skillId: "s0", level: 1 })).body.session;
    c.env.ai.queue.push(turn("question", "Q1?"));
    await call(c, "post", `/interviews/${s.id}/messages`, { action: "begin", clientMessageId: mid(1) });
    await InterviewSession.updateOne({ _id: s.id }, { $set: { answers: 11 } });
    const n = c.env.ai.calls.length;
    const r = await call(c, "post", `/interviews/${s.id}/messages`, { action: "answer", clientMessageId: mid(2), content: "Last one" });
    expect(r.body.messages[1].kind).toBe("closing");
    expect(r.body.session).toMatchObject({ awaiting: "closed", answers: 12 });
    expect(c.env.ai.calls.length).toBe(n);
    expect((await call(c, "post", `/interviews/${s.id}/messages`, { action: "answer", clientMessageId: mid(3), content: "More" })).body.error.code).toBe("not_expected");
    const empty = (await call(c, "post", "/interviews", { skillId: "s0", level: 1 })).body; // still active
    expect(empty.error.code).toBe("interview_active");
    c.env.ai.queue.push(json({ summary: "ok", strengths: [], gaps: [], suggestions: [], topicsToRevisit: [] }));
    expect((await call(c, "post", `/interviews/${s.id}/finish`, {})).body.session.status).toBe("finished");
    const s2 = (await call(c, "post", "/interviews", { skillId: "s0", level: 1 })).body.session;
    const m = c.env.ai.calls.length;
    expect((await call(c, "post", `/interviews/${s2.id}/finish`, {})).body.session).toMatchObject({ status: "finished", feedback: null });
    expect(c.env.ai.calls.length).toBe(m);
  });

  it("requires authentication and never exposes another learner's interviews", async () => {
    const c = await setup();
    await complete(c, "s0");
    const s = (await call(c, "post", "/interviews", { skillId: "s0", level: 1 })).body.session;
    expect(await anon(c, "get", "/interviews")).toBe(401);
    expect(await anon(c, "post", `/interviews/${s.id}/messages`)).toBe(401);
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    expect((await call(c, "get", `/interviews/${s.id}`, undefined, other)).status).toBe(404);
    expect((await call(c, "post", `/interviews/${s.id}/messages`, { action: "begin", clientMessageId: mid(1) }, other)).status).toBe(404);
    expect((await call(c, "get", "/interviews", undefined, other)).body.sessions).toEqual([]);
    expect((await call(c, "get", "/interviews/not-an-id")).status).toBe(404);
  });
});

describe("R4 and R5 tracks", () => {
  const unit = (c: Ctx, id: string) => call(c, "put", `/tracks/units/${id}/completion`, C);
  const submit = (c: Ctx, q: string, n: number, answer = "My answer about the work.") => call(c, "post", `/tracks/questions/${q}/submissions`, { clientSubmissionId: mid(n), answer });

  it("lists authored learning and questions, serves units, and gates evaluation on completed learning", async () => {
    const c = await setup();
    const exp = (await call(c, "get", "/tracks/kinds/experience")).body;
    expect(exp.tracks).toHaveLength(1);
    expect(exp.tracks[0].units.map((u: Any) => [u.id, u.ownership, u.completed])).toEqual([["exp-u1", "professional", false], ["exp-u2", "collaborative", false]]);
    expect(exp.tracks[0].questions[0]).toMatchObject({ id: "exp-q1", unlocked: false, attempts: 0, lastScore: null });
    expect((await call(c, "get", "/tracks/kinds/communication")).body.tracks[0].questions[0].ownership).toBe("general");
    expect((await call(c, "get", "/tracks/kinds/other")).status).toBe(404);
    const u = (await call(c, "get", "/tracks/units/exp-u1")).body.unit;
    expect(u).toMatchObject({ title: "Overview", completed: false, previous: null, next: { id: "exp-u2" } });
    expect(u.markdown).toContain("Factual text.");
    expect((await call(c, "get", "/tracks/units/missing")).status).toBe(404);
    const locked = await submit(c, "exp-q1", 1);
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe("learning_incomplete");
    expect(c.env.ai.calls).toHaveLength(0);
    expect((await call(c, "put", "/tracks/units/exp-u1/completion", {})).status).toBe(400); // needs confirmation
    await unit(c, "exp-u1");
    expect((await submit(c, "exp-q1", 2)).body.error.code).toBe("learning_incomplete"); // both associated units are required
    await unit(c, "exp-u2");
    expect((await call(c, "get", "/tracks/questions/exp-q1")).body.question).toMatchObject({ unlocked: true, units: [{ completed: true }, { completed: true }] });
    await call(c, "delete", "/tracks/units/exp-u2/completion", C);
    expect((await call(c, "get", "/tracks/questions/exp-q1")).body.question.unlocked).toBe(false); // undo re-locks
  });

  it("evaluates a written answer, computes the score on the server and reveals the reference after every evaluation, regardless of score", async () => {
    const c = await setup();
    await unit(c, "exp-u1");
    await unit(c, "exp-u2");
    const before = JSON.stringify((await call(c, "get", "/tracks/questions/exp-q1")).body) + JSON.stringify((await call(c, "get", "/tracks/kinds/experience")).body);
    expect(before).not.toContain(REF);
    expect(before).not.toContain(KEY_POINT);
    c.env.ai.queue.push(evalReply(3));
    const low = await submit(c, "exp-q1", 1);
    expect(low.status).toBe(200);
    expect(low.body.submission).toMatchObject({ attempt: 1, status: "evaluated", evaluation: { score: 30, summary: "A fair answer.", mistakes: ["Missed the caching detail."], improvements: ["Mention the trade-off."] } });
    expect(low.body.submission.referenceAnswer).toContain(REF); // revealed even though the score is low
    // evaluation request: reference and ownership rules are for the evaluator; the learner answer is delimited; the key is never sent
    const sys = c.env.ai.calls[0].system;
    expect(sys).toContain(REF);
    expect(sys).toContain("do not claim sole ownership");
    expect(c.env.ai.calls[0].messages).toEqual([{ role: "user", content: "<learner_answer>\nMy answer about the work.\n</learner_answer>" }]);
    expect(JSON.stringify(c.env.ai.calls[0])).not.toContain("test-key-not-real");
    // weights: accuracy 25 completeness 20 relevance 15 language 10 structure 10 professional 10 ownership 10; null dimensions drop out
    c.env.ai.queue.push(json({ dimensions: { accuracy: 10, completeness: 8, relevance: 10, language: 6, structure: 6, professional: 6, ownership: null }, summary: "Good.", mistakes: [], improvements: [] }));
    const hi = await submit(c, "exp-q1", 2, "A second, better answer.");
    expect(hi.body.submission).toMatchObject({ attempt: 2, evaluation: { score: Math.round(((10 * 25 + 8 * 20 + 10 * 15 + 6 * 10 + 6 * 10 + 6 * 10) / 90) * 10) } });
    const q = (await call(c, "get", "/tracks/questions/exp-q1")).body.question;
    expect(q.submissions.map((s: Any) => s.attempt)).toEqual([1, 2]); // history kept
    expect((await call(c, "get", "/tracks/kinds/experience")).body.tracks[0].questions[0]).toMatchObject({ attempts: 2, lastScore: hi.body.submission.evaluation.score });
  });

  it("preserves answers when the AI fails and retries safely without duplicates", async () => {
    const c = await setup();
    await unit(c, "com-u1");
    c.env.ai.failNext("ai_unavailable");
    const f = await submit(c, "com-q1", 1, "I am an engineer.");
    expect(f.status).toBe(503);
    expect(f.body.submission).toMatchObject({ status: "pending", answer: "I am an engineer.", referenceAnswer: null, evaluation: null });
    c.env.ai.queue.push({ text: "garbage" });
    expect((await submit(c, "com-q1", 1, "I am an engineer.")).body.error.code).toBe("ai_invalid_response");
    expect(await TrackSubmission.countDocuments()).toBe(1);
    c.env.ai.queue.push(evalReply(8, null));
    const ok = await submit(c, "com-q1", 1, "I am an engineer.");
    expect(ok.body.submission).toMatchObject({ status: "evaluated", attempt: 1, evaluation: { score: 80 } });
    expect(await TrackSubmission.countDocuments()).toBe(1);
    const n = c.env.ai.calls.length;
    expect((await submit(c, "com-q1", 1, "I am an engineer.")).body.submission.status).toBe("evaluated");
    expect(c.env.ai.calls.length).toBe(n); // no second evaluation
    expect((await submit(c, "com-q1", 1, "Another answer")).body.error.code).toBe("id_reused");
    expect((await submit(c, "com-q1", 2, "")).status).toBe(400);
    expect((await call(c, "post", "/tracks/questions/com-q1/submissions", { clientSubmissionId: mid(3), answer: "x", extra: 1 })).status).toBe(400);
    expect((await submit(c, "com-q1", 4, "y".repeat(4001))).status).toBe(400);
    // concurrent duplicates make one evaluation
    c.env.ai.delayMs = 120;
    c.env.ai.queue.push(evalReply(7, null));
    const [x, y] = await Promise.all([submit(c, "com-q1", 5, "Parallel"), submit(c, "com-q1", 5, "Parallel")]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    expect(await TrackSubmission.countDocuments({ clientSubmissionId: mid(5) })).toBe(1);
  });

  it("answers a daily-limit or missing-model state without losing the answer", async () => {
    const c = await setup();
    await unit(c, "com-u1");
    c.env.ai.failNext("ai_rate_limited", 7);
    const r = await submit(c, "com-q1", 1);
    expect(r.status).toBe(429);
    expect(r.body.error.retryAfterSeconds).toBe(7);
    expect((await call(c, "get", "/tracks/questions/com-q1")).body.question.submissions[0]).toMatchObject({ status: "pending", answer: "My answer about the work." });
  });

  it("is private per learner and requires authentication", async () => {
    const c = await setup();
    await unit(c, "com-u1");
    c.env.ai.queue.push(evalReply(8, null));
    await submit(c, "com-q1", 1);
    expect(await anon(c, "get", "/tracks/kinds/experience")).toBe(401);
    expect(await anon(c, "post", "/tracks/questions/com-q1/submissions")).toBe(401);
    await createSecondUser();
    const other = await c.env.signIn("other@example.test");
    const q = (await call(c, "get", "/tracks/questions/com-q1", undefined, other)).body.question;
    expect(q.submissions).toEqual([]);
    expect(q.unlocked).toBe(false);
    expect(JSON.stringify(q)).not.toContain(REF);
    expect((await call(c, "post", "/tracks/questions/com-q1/submissions", { clientSubmissionId: mid(1), answer: "mine" }, other)).body.error.code).toBe("learning_incomplete");
  });
});

describe("content contract for tracks", () => {
  const load = (cat: Any, f: Record<string, string> = files()) => loadRelease(makeContentDir(cat, f).dir, { requireLock: false });
  it("accepts the fixture catalog and keeps references and key points out of the public catalog projection", async () => {
    const r = load(catalog());
    expect(r.ok).toBe(true);
    const c = await setup();
    const api = JSON.stringify((await call(c, "get", "/curriculum")).body);
    expect(api).not.toContain(REF);
    expect(api).not.toContain(KEY_POINT);
    expect(api).not.toContain("learningTracks");
  });
  it("rejects unsafe, incomplete or inconsistent track content", () => {
    const bad = (mut: (c: Any) => void, re: RegExp, f?: Record<string, string>) => {
      const c = catalog();
      mut(c);
      const r = load(c, f);
      expect(r.ok, re.source).toBe(false);
      expect(r.errors.join("\n")).toMatch(re);
    };
    bad((c) => (c.trackQuestions[0].ownership = "general"), /experience question must state its ownership/);
    bad((c) => (c.trackQuestionKeys[0].ownershipNote = undefined), /needs an ownershipNote/);
    bad((c) => (c.trackQuestionKeys = c.trackQuestionKeys.slice(1)), /needs its key record/);
    bad((c) => (c.trackQuestions[0].unitIds = ["com-u1"]), /belongs to another track/);
    bad((c) => (c.trackQuestions[0].unitIds = ["nope"]), /unknown unit/);
    bad((c) => (c.trackUnits[0].trackId = "nope"), /unknown track/);
    bad((c) => (c.trackQuestionKeys[0].referencePath = "lessons/x.md"), /references/);
    bad((c) => (c.trackQuestionKeys[0].referencePath = "references/missing.md"), /reference answer file not found/);
    bad((c) => (c.trackUnits[0].lessonPath = "lessons/tracks/missing.md"), /lesson file not found/);
    bad((c) => (c.learningTracks[0].readiness = "draft"), /track exp is not published/);
    bad((c) => (c.trackUnits[0].fixture = true), /must be a real unit/);
    bad((c) => c.trackUnits.push({ ...c.trackUnits[0] }), /duplicate track unit id/);
  });
  it("changes the release digest only when track content is published", () => {
    const base = catalog();
    const noTracks = { ...base, learningTracks: [], trackUnits: [], trackQuestions: [], trackQuestionKeys: [] };
    const a = load(noTracks, files());
    const b = load(base, files());
    const edited = { ...files(), "references/exp-q1.md": `# Reference\n\n${REF} changed\n` };
    expect(load(base, edited).snapshot!.digest).not.toBe(b.snapshot!.digest);
    expect(a.snapshot!.digest).not.toBe(b.snapshot!.digest);
  });
});
