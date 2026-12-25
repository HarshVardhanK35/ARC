import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { loadRelease } from "../src/content/loader";
import { createCatalogStore } from "../src/content/store";
import { curriculumDto, lessonDto } from "../src/content/project";
import { EMAIL, PASSWORD, resetDb, startDb, stopDb, testConfig } from "./helpers";
import { baseCatalog, cleanupContentDirs, makeContentDir } from "./contentFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

type Any = Record<string, any>;

// Every string below is private (keys, hints, hidden tests, solutions, reference answers, rubrics, explanations) or
// not served in this phase (exercise and question text). None may ever appear in an API response.
const SECRETS = [
  "SECRET-HINT-ONE",
  "SECRET-HINT-TWO",
  "SECRET-HINT-THREE",
  "SECRET-HIDDEN-TEST",
  "SECRET-SOLUTION-FILE-TEXT",
  "SECRET-EXPLANATION-CHOICE",
  "SECRET-EXPLANATION-WRITTEN",
  "SECRET-REFERENCE-ANSWER",
  "SECRET-ACCEPTED-ANSWER",
  "SECRET-RUBRIC-NAME",
  "SECRET-RUBRIC-EVIDENCE",
  "SECRET-RUBRIC-ANCHOR",
  "SECRET-CRITERION",
  "PUBLIC-EXERCISE-PROMPT",
  "PUBLIC-QUESTION-PROMPT",
  "PUBLIC-TESTCASE-EXPECTED",
  "SECRET-STARTER-CODE",
];

function privateCatalog(): Any {
  const c = baseCatalog();
  c.topics[0].exerciseIds = ["ex-1"];
  c.exercises = [{ id: "ex-1", skillId: "js", topicIds: ["js.t1"], type: "coding", readiness: "published", difficulty: "easy", title: "Exercise", prompt: "PUBLIC-EXERCISE-PROMPT", starterCode: "// SECRET-STARTER-CODE", publicTestCases: [{ name: "a", input: "1", expected: "PUBLIC-TESTCASE-EXPECTED" }], deliverables: ["answer"], estimatedMinutes: 10, mandatory: true }];
  c.exerciseKeys = [{ exerciseId: "ex-1", hints: ["SECRET-HINT-ONE", "SECRET-HINT-TWO", "SECRET-HINT-THREE"], solutionPath: "solutions/ex-1.md", hiddenTestCases: [{ name: "h", input: "2", expected: "SECRET-HIDDEN-TEST" }] }];
  c.questions = [
    { id: "q-1", topicIds: ["js.t1"], format: "single-choice", difficulty: "easy", prompt: "PUBLIC-QUESTION-PROMPT", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], points: 1, version: 1 },
    { id: "q-2", topicIds: ["js.t1"], format: "written", difficulty: "easy", prompt: "Explain", points: 5, rubricId: "r-1", version: 1 },
    { id: "q-3", topicIds: ["js.t1"], format: "written", difficulty: "easy", prompt: "Explain again", points: 5, version: 1 },
  ];
  c.questionKeys = [
    { questionId: "q-1", correctOptionIds: ["a"], acceptedAnswers: ["SECRET-ACCEPTED-ANSWER"], explanation: "SECRET-EXPLANATION-CHOICE" },
    { questionId: "q-2", explanation: "SECRET-EXPLANATION-WRITTEN" },
    { questionId: "q-3", explanation: "SECRET-EXPLANATION-WRITTEN", referenceAnswer: "SECRET-REFERENCE-ANSWER" },
  ];
  c.rubrics = [{ id: "r-1", version: 1, criteria: [{ id: "c1", name: "SECRET-RUBRIC-NAME", weight: 100, evidence: "SECRET-RUBRIC-EVIDENCE", anchors: [{ score: 0, description: "SECRET-RUBRIC-ANCHOR" }, { score: 4, description: "full" }] }] }];
  c.blueprints[0].requiredPracticalCriteria = ["SECRET-CRITERION"];
  return c;
}

function setup() {
  const d = makeContentDir(privateCatalog(), {
    "lessons/js/t1.md": "# Real topic\n\nPublic lesson body.\n",
    "lessons/js/fx.md": "# Fixture\n",
    "solutions/ex-1.md": "SECRET-SOLUTION-FILE-TEXT",
  });
  const store = createCatalogStore(d.dir, { requireLock: false });
  const result = store.reload();
  expect(result.errors).toEqual([]);
  return { d, store, app: createApp(testConfig(), { catalog: store }) };
}

async function cookieFor(app: ReturnType<typeof createApp>) {
  const res = await request(app).post("/api/v1/auth/login").send({ email: EMAIL, password: PASSWORD });
  return ([] as string[]).concat(res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
}

const leaks = (text: string) => SECRETS.filter((s) => text.includes(s));

describe("API privacy: keys, solutions, reference answers and rubrics never leave the server", () => {
  it("the catalog really contains the private records (the test is not vacuous)", () => {
    const { store } = setup();
    const c = store.snapshot().catalog;
    expect(c.exerciseKeys).toHaveLength(1);
    expect(c.questionKeys).toHaveLength(3);
    expect(c.rubrics).toHaveLength(1);
    expect(JSON.stringify(c)).toContain("SECRET-REFERENCE-ANSWER");
    expect(JSON.stringify(c)).toContain("SECRET-RUBRIC-EVIDENCE");
  });

  it("GET /curriculum and the lesson endpoint expose none of them", async () => {
    const { app } = setup();
    const cookie = await cookieFor(app);
    const cur = await request(app).get("/api/v1/curriculum").set("Cookie", cookie);
    const lesson = await request(app).get("/api/v1/topics/js.t1/lesson").set("Cookie", cookie);
    expect(cur.status).toBe(200);
    expect(lesson.status).toBe(200);
    expect(lesson.body.markdown).toContain("Public lesson body.");
    for (const body of [cur.text, lesson.text]) expect(leaks(body)).toEqual([]);
    // Only the derived flags are exposed, never the records themselves.
    const topic = cur.body.skills.find((s: Any) => s.id === "js").topics.find((t: Any) => t.id === "js.t1");
    expect(topic).toMatchObject({ hasExercises: true, hasKnowledgeCheck: true });
    for (const forbidden of ["exerciseKeys", "questionKeys", "rubrics", "referenceAnswer", "solutionPath", "hiddenTestCases", "hints", "acceptedAnswers", "correctOptionIds", "explanation", "starterCode", "blueprints"]) {
      expect(cur.text).not.toContain(forbidden);
      expect(lesson.text).not.toContain(forbidden);
    }
  });

  it("the projections themselves never include the private records", () => {
    const { store } = setup();
    const snap = store.snapshot();
    expect(leaks(JSON.stringify(curriculumDto(snap)))).toEqual([]);
    expect(leaks(JSON.stringify(lessonDto(snap, "js.t1")))).toEqual([]);
    expect(leaks(JSON.stringify(lessonDto(snap, "js.fx")))).toEqual([]);
  });

  it("solution files are loaded only into the private exercise map, never into the served lessons", () => {
    const { store } = setup();
    const snap = store.snapshot();
    const served = [...snap.lessons.values()].map((l) => l.text).join("\n");
    expect(served).not.toContain("SECRET-SOLUTION-FILE-TEXT");
    expect([...snap.lessons.keys()].sort()).toEqual(["js.fx", "js.t1"]);
    expect([...snap.privateExercises.keys()]).toEqual(["ex-1"]);
    expect(snap.privateExercises.get("ex-1")?.solution.text).toContain("SECRET-SOLUTION-FILE-TEXT");
  });

  it("no route serves exercises, questions, rubrics, blueprints, solutions or raw content files", async () => {
    const { app } = setup();
    const cookie = await cookieFor(app);
    const paths = [
      "/api/v1/exercises", "/api/v1/exercises/ex-1", "/api/v1/exercises/ex-1/solution", "/api/v1/exercises/ex-1/hints",
      "/api/v1/questions", "/api/v1/questions/q-3", "/api/v1/questions/q-3/answer", "/api/v1/rubrics", "/api/v1/rubrics/r-1",
      "/api/v1/blueprints/bp-1", "/api/v1/solutions/ex-1.md", "/api/v1/topics/js.t1/exercises", "/api/v1/topics/js.t1/questions",
      "/api/v1/content/catalog.json", "/api/v1/catalog.json", "/api/v1/release-lock.json", "/catalog.json", "/solutions/ex-1.md", "/content/solutions/ex-1.md",
      "/api/v1/topics/..%2Fsolutions%2Fex-1/lesson", "/api/v1/topics/%2e%2e%2fsolutions%2fex-1/lesson", "/api/v1/topics/js.t1/../../solutions/ex-1.md",
    ];
    for (const p of paths) {
      for (const withCookie of [true, false]) {
        const req = request(app).get(p);
        const res = await (withCookie ? req.set("Cookie", cookie) : req);
        expect([401, 404], `${p} (${withCookie ? "signed in" : "anonymous"})`).toContain(res.status);
        expect(leaks(res.text), p).toEqual([]);
      }
    }
  });

  it("unauthenticated requests to the content endpoints are rejected before any content", async () => {
    const { app } = setup();
    for (const p of ["/api/v1/curriculum", "/api/v1/topics/js.t1/lesson"]) {
      const res = await request(app).get(p);
      expect(res.status).toBe(401);
      expect(leaks(res.text)).toEqual([]);
    }
  });

  it("error responses do not echo private content or file paths", async () => {
    const { app, d } = setup();
    const cookie = await cookieFor(app);
    const res = await request(app).get("/api/v1/topics/ex-1/lesson").set("Cookie", cookie);
    expect(res.status).toBe(404);
    expect(res.text).not.toContain(d.dir);
    expect(leaks(res.text)).toEqual([]);
  });

  it("the sample catalog loads with private records absent and serves nothing private", () => {
    const dir = path.resolve(__dirname, "..", "..", "sample-content");
    const r = loadRelease(dir);
    expect(r.ok).toBe(true);
    // Compare JSON keys, not words: registry outline text legitimately contains words such as "rubrics" and "explanations".
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) (keys.add(k), walk(x));
    };
    walk(curriculumDto(r.snapshot!));
    for (const forbidden of ["referenceAnswer", "solutionPath", "hiddenTestCases", "explanation", "rubrics", "rubricId", "acceptedAnswers", "correctOptionIds", "hints", "lessonPath", "exerciseKeys", "questionKeys"]) expect(keys.has(forbidden), forbidden).toBe(false);
    // Phase 3: fixture solution files now exist on disk; they must still never be part of any projection (checked above and in practice-real-fixtures).
    expect(fs.existsSync(path.join(dir, "solutions"))).toBe(true);
  });
});
