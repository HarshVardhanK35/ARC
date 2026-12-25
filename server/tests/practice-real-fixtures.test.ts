import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { createCatalogStore } from "../src/content/store";
import { PASSWORD, resetDb, startDb, stopDb, testConfig } from "./helpers";
import { createSecondUser } from "./practiceFixture";

// The three REAL published pipeline fixtures (Phase 3), served from the real content directory with the release lock enforced.
beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetDb);

const IDS = ["c1", "d1", "x1"].map((s) => `sample-skill.fixture-intro.${s}`);
const TOPIC = "sample-skill.fixture-intro";
type Any = Record<string, any>;

async function env() {
  const store = createCatalogStore(path.resolve(__dirname, "..", "..", "sample-content"), { requireLock: true });
  const r = store.reload();
  if (!r.ok) throw new Error(r.errors.join("; "));
  const app = createApp(testConfig(), { catalog: store });
  const signIn = async (email = "learner@example.test") => {
    const res = await request(app).post("/api/v1/auth/login").send({ email, password: PASSWORD });
    return ([] as string[]).concat(res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
  };
  const cookie = await signIn();
  const get = (p: string, c = cookie) => request(app).get(`/api/v1${p}`).set("Cookie", c);
  const post = (p: string, b: Any = {}, c = cookie) => request(app).post(`/api/v1${p}`).set("Cookie", c).send(b);
  return { app, cookie, get, post, signIn };
}

describe("sample fixture exercises (synthetic public sample content)", () => {
  it("are published, labelled as fixtures, and excluded from the summary totals", async () => {
    const e = await env();
    const list = (await e.get("/practice/exercises")).body.exercises as Any[];
    expect(list.map((x) => x.id).sort()).toEqual([...IDS].sort());
    expect(list.every((x) => x.fixture === true && x.mandatory === true)).toBe(true);
    expect(list.map((x) => x.type).sort()).toEqual(["coding", "debugging", "prediction"]);
    const s = (await e.get("/practice/summary")).body.summary;
    expect(s.overall).toEqual({ total: 0, completed: 0, percent: 0 });
    expect(s.byTopic).toEqual([]);
    await e.post(`/practice/exercises/${IDS[0]}/complete`, { confirmed: true });
    expect((await e.get("/practice/summary")).body.summary.overall).toEqual({ total: 0, completed: 0, percent: 0 });
  });

  it("the fixture lesson and curriculum expose an exercise count of three", async () => {
    const e = await env();
    const lesson = (await e.get(`/topics/${TOPIC}/lesson`)).body;
    expect(lesson.topic).toMatchObject({ exerciseCount: 3, hasExercises: true });
    const cur = (await e.get("/curriculum")).body;
    const t = cur.skills.find((s: Any) => s.id === "sample-skill").topics.find((x: Any) => x.id === TOPIC);
    expect(t).toMatchObject({ exerciseCount: 3, hasExercises: true, fixture: true });
  });

  it("keep hints and solutions private until unlocked; prediction publishes no expected outputs", async () => {
    const e = await env();
    for (const id of IDS) {
      const text = (await e.get(`/practice/exercises/${id}`)).text;
      const d = JSON.parse(text).exercise;
      expect(d.hints).toEqual([]);
      expect(d.solution).toBeNull();
      expect(d.solutionUnlocked).toBe(false);
      expect(text).not.toMatch(/TypeError: Assignment|Declare it with|solutions\/sample|solutionPath/);
    }
    const x1 = JSON.parse((await e.get(`/practice/exercises/${IDS[2]}`)).text).exercise;
    expect(x1.publicTestCases).toEqual([]);
    expect(x1.starterCode).toBeNull();
    const d1 = JSON.parse((await e.get(`/practice/exercises/${IDS[1]}`)).text).exercise;
    expect(d1.starterCode).toContain("const lessonsRead = 5;");
    expect(d1.publicTestCases).toHaveLength(1);
  });

  it("serve exactly three hints one at a time, and the solution only after confirmed completion", async () => {
    const e = await env();
    const id = IDS[1];
    for (let level = 1; level <= 3; level++) {
      const r = await e.post(`/practice/exercises/${id}/hints/next`, { level });
      expect(r.body.exercise.hints).toHaveLength(level);
    }
    expect((await e.post(`/practice/exercises/${id}/hints/next`, { level: 4 })).status).toBeGreaterThanOrEqual(400);
    expect((await e.post(`/practice/exercises/${id}/complete`, {})).status).toBe(400);
    expect((await e.get(`/practice/exercises/${id}`)).body.exercise.solution).toBeNull();
    const done = await e.post(`/practice/exercises/${id}/complete`, { confirmed: true });
    expect(done.body.exercise.solution.markdown).toContain("TypeError: Assignment to constant variable.");
    await e.post(`/practice/exercises/${id}/retry`);
    expect((await e.get(`/practice/exercises/${id}`)).body.exercise.solution).not.toBeNull();
  });

  it("another learner sees none of the first learner's state or solution", async () => {
    const e = await env();
    await e.post(`/practice/exercises/${IDS[0]}/complete`, { confirmed: true });
    await createSecondUser();
    const other = await e.signIn("other@example.test");
    const d = (await e.get(`/practice/exercises/${IDS[0]}`, other)).body.exercise;
    expect(d.state.status).toBe("not_started");
    expect(d.solution).toBeNull();
  });
});
