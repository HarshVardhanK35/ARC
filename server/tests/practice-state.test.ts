import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { ExerciseProgress } from "../src/models/ExerciseProgress";
import { resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs } from "./contentFixture";
import { ALL_SECRETS, MARK, createSecondUser, setupPractice, type PracticeEnv } from "./practiceFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

type Any = Record<string, any>;
let env: PracticeEnv;
beforeEach(async () => {
  env = await setupPractice();
});

const api = (cookie = env?.cookie) => ({
  get: (p: string) => request(env.app).get(`/api/v1/practice${p}`).set("Cookie", cookie),
  put: (p: string) => request(env.app).put(`/api/v1/practice${p}`).set("Cookie", cookie),
  post: (p: string, body?: Any) => request(env.app).post(`/api/v1/practice${p}`).set("Cookie", cookie).send(body ?? {}),
  del: (p: string) => request(env.app).delete(`/api/v1/practice${p}`).set("Cookie", cookie),
});
const leaks = (text: string) => ALL_SECRETS.filter((s) => text.includes(s));
const complete = (id = "ex-c", cookie?: string) => api(cookie).post(`/exercises/${id}/complete`, { confirmed: true });
const progressDocs = (id: string) => ExerciseProgress.find({ exerciseId: id }).lean();

describe("authentication and listing", () => {
  it("rejects anonymous requests on every endpoint", async () => {
    for (const [m, p] of [["get", "/exercises"], ["get", "/summary"], ["get", "/exercises/ex-c"], ["put", "/exercises/ex-c/start"], ["post", "/exercises/ex-c/hints/next"], ["post", "/exercises/ex-c/complete"], ["post", "/exercises/ex-c/retry"], ["get", "/exercises/ex-c/messages"], ["post", "/exercises/ex-c/messages"], ["delete", "/exercises/ex-c/messages"]] as const) {
      const res = await (request(env.app) as any)[m](`/api/v1/practice${p}`).send({});
      expect(res.status, `${m} ${p}`).toBe(401);
    }
  });

  it("lists published exercises (fixtures included and labelled), never drafts, with Not started state", async () => {
    const res = await api().get("/exercises");
    expect(res.status).toBe(200);
    expect(res.body.exercises.map((e: Any) => e.id).sort()).toEqual(["ex-c", "ex-f", "ex-x", "ex-y"]);
    const c = res.body.exercises.find((e: Any) => e.id === "ex-c");
    expect(c).toMatchObject({ type: "coding", fixture: false, mandatory: true, skill: { id: "js" }, state: { status: "not_started", hintsUnlocked: 0, retryCount: 0, completedBefore: false } });
    expect(res.body.exercises.find((e: Any) => e.id === "ex-f").fixture).toBe(true);
    expect(await ExerciseProgress.countDocuments()).toBe(0); // reading never creates state
  });

  it("filters by skill, topic, type and status; rejects invalid filters", async () => {
    const ids = async (q: string) => (await api().get(`/exercises${q}`)).body.exercises.map((e: Any) => e.id).sort();
    expect(await ids("?type=prediction")).toEqual(["ex-x"]);
    expect(await ids("?topic=js.fx")).toEqual(["ex-f"]);
    expect(await ids("?skill=js&type=coding")).toEqual(["ex-c", "ex-f"]);
    expect(await ids("?skill=ts")).toEqual([]);
    await complete("ex-c");
    expect(await ids("?status=completed")).toEqual(["ex-c"]);
    expect(await ids("?status=not_started")).toEqual(["ex-f", "ex-x", "ex-y"]);
    for (const bad of ["?type=essay", "?status=done", "?status[$ne]=x", "?skill[]=js", "?topic=Bad Id"]) expect((await api().get(`/exercises${bad}`)).status, bad).toBe(400);
  });

  it("answers 404 for unknown, draft and malformed ids", async () => {
    for (const id of ["nope", "ex-d", "Bad%20Id", "..%2Fx"]) {
      const res = await api().get(`/exercises/${id}`);
      expect(res.status, id).toBe(404);
      expect(res.body.error.code).toBe("not_found");
    }
  });
});

describe("transitions", () => {
  it("starts an exercise and keeps the document out of Not started only after an action", async () => {
    const res = await api().put("/exercises/ex-c/start");
    expect(res.body.exercise.state).toMatchObject({ status: "in_progress", hintsUnlocked: 0, completedBefore: false });
    expect((await progressDocs("ex-c")).length).toBe(1);
    expect((await api().put("/exercises/ex-c/start")).status).toBe(200); // idempotent
    expect((await progressDocs("ex-c")).length).toBe(1);
  });

  it("unlocks hints one level at a time and returns only unlocked text", async () => {
    let r = await api().get("/exercises/ex-c");
    expect(r.body.exercise.hints).toEqual([]);
    r = await api().post("/exercises/ex-c/hints/next", { level: 1 });
    expect(r.status).toBe(200);
    expect(r.body.exercise.hints).toEqual([{ level: 1, text: `${MARK.hint1} for ex-c` }]);
    expect(r.body.exercise.state).toMatchObject({ status: "in_progress", hintsUnlocked: 1 });
    expect(r.text).not.toContain(MARK.hint2);
    expect((await api().post("/exercises/ex-c/hints/next", { level: 3 })).status).toBe(409); // skipping is refused
    expect((await api().post("/exercises/ex-c/hints/next", { level: 1 })).status).toBe(409); // repeating is refused
    r = await api().post("/exercises/ex-c/hints/next", { level: 2 });
    expect(r.body.exercise.hints.map((h: Any) => h.level)).toEqual([1, 2]);
    expect((await api().post("/exercises/ex-c/hints/next", { level: 3 })).body.exercise.hints).toHaveLength(3);
    expect((await api().post("/exercises/ex-c/hints/next", { level: 4 })).status).toBe(400);
    const detail = (await api().get("/exercises/ex-c")).body.exercise;
    expect(detail.state.hintsUnlocked).toBe(3);
  });

  it("a conflicting hint request returns the refreshed exercise", async () => {
    await api().post("/exercises/ex-c/hints/next", { level: 1 });
    const r = await api().post("/exercises/ex-c/hints/next", { level: 1 });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("hint_out_of_order");
    expect(r.body.exercise.state.hintsUnlocked).toBe(1);
  });

  it("only one of several concurrent identical hint requests wins", async () => {
    const out = await Promise.all(Array.from({ length: 6 }, () => api().post("/exercises/ex-c/hints/next", { level: 1 })));
    expect(out.filter((r) => r.status === 200)).toHaveLength(1);
    expect(out.filter((r) => r.status === 409)).toHaveLength(5);
    expect((await progressDocs("ex-c"))[0].hintsUnlocked).toBe(1);
  });

  it("completion needs the explicit confirmation, is self-attested, and unlocks the solution", async () => {
    for (const body of [{}, { confirmed: false }, { confirmed: "yes" }, { confirmed: true, userId: "x" }]) {
      expect((await api().post("/exercises/ex-c/complete", body)).status).toBe(400);
    }
    expect(await progressDocs("ex-c")).toHaveLength(0);
    const locked = (await api().get("/exercises/ex-c")).body.exercise;
    expect(locked.solution).toBeNull();
    const r = await complete();
    expect(r.status).toBe(200);
    expect(r.body.exercise.state).toMatchObject({ status: "completed", completedBefore: true, completionCount: 1 });
    expect(r.body.exercise.solution.markdown).toContain(MARK.solution);
    expect((await complete()).status).toBe(409); // not a second record
    expect((await progressDocs("ex-c"))[0].completions).toHaveLength(1);
  });

  it("only one of several concurrent completions is recorded", async () => {
    const out = await Promise.all(Array.from({ length: 6 }, () => complete()));
    expect(out.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await progressDocs("ex-c"))[0].completions).toHaveLength(1);
  });

  it("a retry never locks an unlocked solution and keeps every completion record", async () => {
    expect((await api().post("/exercises/ex-c/retry")).status).toBe(409); // nothing to retry yet
    await complete();
    let r = await api().post("/exercises/ex-c/retry");
    expect(r.status).toBe(200);
    expect(r.body.exercise.state).toMatchObject({ status: "in_progress", retryCount: 1, completedBefore: true, completionCount: 1 });
    expect(r.body.exercise.solution.markdown).toContain(MARK.solution);
    expect((await api().get("/exercises/ex-c")).body.exercise.solution).not.toBeNull();
    expect((await api().post("/exercises/ex-c/retry")).status).toBe(409); // not completed right now
    r = await complete();
    expect(r.body.exercise.state).toMatchObject({ status: "completed", completionCount: 2 });
    await api().post("/exercises/ex-c/retry");
    expect((await progressDocs("ex-c"))[0].completions).toHaveLength(2);
    expect((await api().get("/exercises/ex-c")).body.exercise.solutionUnlocked).toBe(true);
  });

  it("completing straight from Not started works and starts the record", async () => {
    const r = await complete("ex-x");
    expect(r.body.exercise.state).toMatchObject({ status: "completed", completionCount: 1, startedAt: expect.any(String) });
  });

  it("fixture exercises are playable like any other", async () => {
    expect((await api().post("/exercises/ex-f/hints/next", { level: 1 })).status).toBe(200);
    expect((await complete("ex-f")).body.exercise.solution.markdown).toContain(MARK.solution);
  });
});

describe("progress summary", () => {
  it("counts only published non-fixture exercises, floors the percentage, and never lowers it on retry", async () => {
    let s = (await api().get("/summary")).body.summary;
    expect(s.overall).toEqual({ total: 3, completed: 0, percent: 0 });
    await complete("ex-c");
    await complete("ex-f"); // fixture: ignored
    s = (await api().get("/summary")).body.summary;
    expect(s.overall).toEqual({ total: 3, completed: 1, percent: 33 });
    expect(s.mandatory).toEqual({ total: 2, completed: 1, percent: 50 });
    expect(s.byType).toEqual([{ id: "coding", total: 1, completed: 1, percent: 100 }, { id: "debugging", total: 1, completed: 0, percent: 0 }, { id: "prediction", total: 1, completed: 0, percent: 0 }]);
    expect(s.bySkill).toEqual([{ id: "js", title: "JS", total: 3, completed: 1, percent: 33 }]);
    expect(s.byTopic).toEqual([{ id: "js.t1", title: "Real topic", skillId: "js", total: 3, completed: 1, percent: 33 }]);
    expect(s.byTopic.every((t: { skillId: string }) => t.skillId === "js")).toBe(true);
    await api().post("/exercises/ex-c/retry");
    expect((await api().get("/summary")).body.summary.overall.percent).toBe(33);
    await complete("ex-x");
    await complete("ex-y");
    expect((await api().get("/summary")).body.summary.overall).toEqual({ total: 3, completed: 3, percent: 100 });
  });

  it("tracks hint usage, retries, completion dates and last activity", async () => {
    await api().post("/exercises/ex-c/hints/next", { level: 1 });
    await api().post("/exercises/ex-c/hints/next", { level: 2 });
    await api().post("/exercises/ex-y/hints/next", { level: 1 });
    await complete("ex-c");
    await api().post("/exercises/ex-c/retry");
    const s = (await api().get("/summary")).body.summary;
    expect(s.hintUses).toBe(3);
    expect(s.retries).toBe(1);
    expect(s.lastActivityAt).toEqual(expect.any(String));
    expect(s.firstCompletionDates["ex-c"]).toEqual(expect.any(String));
    expect(s.firstCompletionDates["ex-y"]).toBeNull();
    expect(Object.keys(s.firstCompletionDates).sort()).toEqual(["ex-c", "ex-x", "ex-y"]);
  });

  it("contains no scores, ratings or mastery fields", async () => {
    const text = JSON.stringify((await api().get("/summary")).body).toLowerCase();
    for (const w of ["score", "rating", "mastery", "mastered", "proficiency"]) expect(text).not.toContain(w);
  });
});

describe("ownership and input safety", () => {
  it("keeps users' progress separate and never trusts client-supplied ids", async () => {
    await createSecondUser();
    const other = await env.signIn("other@example.test");
    await complete("ex-c");
    await api().post("/exercises/ex-c/hints/next", { level: 1 });
    const mine = (await api().get("/exercises/ex-c")).body.exercise;
    const theirs = (await api(other).get("/exercises/ex-c")).body.exercise;
    expect(mine.state.status).toBe("completed");
    expect(theirs.state).toMatchObject({ status: "not_started", hintsUnlocked: 0, completedBefore: false });
    expect(theirs.solution).toBeNull();
    expect(theirs.hints).toEqual([]);
    expect((await api(other).post("/exercises/ex-c/hints/next", { level: 2 })).status).toBe(409);
    expect((await api(other).get("/summary")).body.summary.overall.completed).toBe(0);
    expect((await api(other).get("/exercises?status=completed")).body.exercises).toEqual([]);
    expect(await ExerciseProgress.countDocuments({ exerciseId: "ex-c" })).toBe(2);
    expect((await api(other).post("/exercises/ex-c/complete", { confirmed: true, userId: "someone" })).status).toBe(400);
  });

  it("rejects operator objects and extra fields in bodies", async () => {
    expect((await api().post("/exercises/ex-c/hints/next", { level: { $gt: 0 } })).status).toBe(400);
    expect((await api().post("/exercises/ex-c/hints/next", { level: 1, hintsUnlocked: 3 })).status).toBe(400);
    expect((await api().post("/exercises/ex-c/complete", { confirmed: { $ne: false } })).status).toBe(400);
    expect(await ExerciseProgress.countDocuments()).toBe(0);
  });

  it("syncs across devices: a second login sees the same state", async () => {
    const second = await env.signIn();
    await api().post("/exercises/ex-c/hints/next", { level: 1 });
    await complete("ex-c");
    const seen = (await api(second).get("/exercises/ex-c")).body.exercise;
    expect(seen.state).toMatchObject({ status: "completed", hintsUnlocked: 1 });
    expect(seen.solution).not.toBeNull();
  });
});

describe("privacy of hints and solutions across endpoints", () => {
  it("leaks nothing before hints are unlocked or the exercise is completed (success and error paths)", async () => {
    const responses = [
      await api().get("/exercises"),
      await api().get("/exercises/ex-c"),
      await api().get("/summary"),
      await api().get("/exercises/ex-c/messages"),
      await api().get("/exercises/ex-d"),
      await api().get("/exercises/ex-c/hints"),
      await api().get("/exercises/ex-c/solution"),
      await api().post("/exercises/ex-c/hints/next", { level: 3 }),
      await api().post("/exercises/ex-c/retry"),
      await api().post("/exercises/ex-c/complete", {}),
      await api().get("/exercises?type=essay"),
    ];
    for (const r of responses) expect(leaks(r.text), `${r.status}`).toEqual([]);
  });

  it("releases only unlocked hint text, and the solution only on the completed exercise's own detail", async () => {
    await api().post("/exercises/ex-c/hints/next", { level: 1 });
    const detail = await api().get("/exercises/ex-c");
    expect(detail.text).toContain(MARK.hint1);
    expect(detail.text).not.toContain(MARK.hint2);
    expect(detail.text).not.toContain(MARK.solution);
    await complete("ex-c");
    const done = await api().get("/exercises/ex-c");
    expect(done.text).toContain(MARK.solution);
    expect(done.text).not.toContain(MARK.hint3);
    for (const p of ["/exercises", "/summary", "/exercises/ex-y", "/exercises/ex-c/messages"]) expect(leaks((await api().get(p)).text), p).toEqual([]);
  });
});
