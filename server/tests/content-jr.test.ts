import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { loadRelease, writeLock, LOCK_FILE } from "../src/content/loader";
import { createCatalogStore } from "../src/content/store";
import { lessonDto } from "../src/content/project";
import { validateCatalog } from "../src/content/validate";
import { loadConfig } from "../src/config/env";
import { EMAIL, PASSWORD, resetDb, startDb, stopDb, testConfig } from "./helpers";
import { baseCatalog, cleanupContentDirs, makeContentDir } from "./contentFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

type Any = Record<string, any>;
const noLock = { requireLock: false };
const errs = (r: { errors: string[] }) => r.errors.join("\n");

// A catalog extended with the other record types, to exercise the Job Readiness shapes.
const full = (): Any => {
  const c = baseCatalog();
  c.topics[0].exerciseIds = ["ex-1"];
  c.exercises = [{ id: "ex-1", skillId: "js", topicIds: ["js.t1"], type: "coding", difficulty: "easy", title: "T", prompt: "P", publicTestCases: [], deliverables: ["file.js"], estimatedMinutes: 20, mandatory: true }];
  c.exerciseKeys = [{ exerciseId: "ex-1", hints: [], solutionPath: "solutions/ex-1.md" }];
  c.questions = [{ id: "q-w", topicIds: ["js.t1"], format: "written", difficulty: "easy", prompt: "Explain", points: 5, version: 1 }];
  c.questionKeys = [{ questionId: "q-w", explanation: "why", referenceAnswer: "A reference answer." }];
  return c;
};
const check = (fn: (c: Any) => void = () => {}) => {
  const c = full();
  fn(c);
  return validateCatalog(c);
};

describe("Job Readiness content shapes are accepted", () => {
  it("accepts no pass mark, an untimed blueprint, a prediction exercise without a rubric, and a reference-answer question", () => {
    expect(check().errors).toEqual([]);
    expect(check((c) => { delete c.blueprints[0].passThresholdPercent; delete c.blueprints[0].durationMinutes; }).errors).toEqual([]);
    expect(check((c) => (c.exercises[0].type = "prediction")).errors).toEqual([]);
    expect(check((c) => (c.skills[0].estimatedRevisionMinutes = 336, c.topics[0].estimatedAssessmentMinutes = 10, c.topics[0].estimatedRevisionMinutes = 18)).errors).toEqual([]);
  });

  it("still rejects the bad cases", () => {
    expect(errs(check((c) => delete c.questionKeys[0].referenceAnswer))).toMatch(/needs a rubricId or a referenceAnswer/);
    expect(check((c) => { delete c.questionKeys[0].referenceAnswer; c.questions[0].rubricId = "nope"; }).ok).toBe(false);
    expect(errs(check((c) => (c.exercises[0].rubricId = "nope")))).toMatch(/unknown rubricId nope/);
    expect(errs(check((c) => (c.exerciseKeys = [])))).toMatch(/missing private key record/);
    expect(errs(check((c) => (c.blueprints[0].sections[0].weight = 50)))).toMatch(/weights sum to 50/);
    expect(errs(check((c) => (c.blueprints[0].eligibleTopicIds = ["nope"])))).toMatch(/unknown topic nope/);
    expect(check((c) => (c.exercises[0].type = "essay")).ok).toBe(false);
    expect(check((c) => (c.blueprints[0].passThresholdPercent = -1)).ok).toBe(false);
  });
});

describe("study order and structure rules", () => {
  const withModules = (c: Any) => {
    c.modules = [{ id: "m1", skillId: "js", title: "M1", order: 1 }, { id: "m2", skillId: "js", title: "M2", order: 2 }];
    c.topics[0].moduleId = "m1";
  };

  it("accepts modules and same-skill prerequisites that come earlier", () => {
    expect(check((c) => { withModules(c); c.topics[2].prerequisiteTopicIds = ["js.t1"]; }).errors).toEqual([]);
  });

  it("rejects duplicate topic or module order, foreign modules, later prerequisites and shared lesson paths", () => {
    expect(errs(check((c) => (c.topics[2].order = 1)))).toMatch(/duplicate topic order in skill js id: 1/);
    expect(errs(check((c) => { withModules(c); c.modules[1].order = 1; }))).toMatch(/duplicate module order in skill js id: 1/);
    expect(errs(check((c) => { withModules(c); c.modules[0].skillId = "ts"; }))).toMatch(/module m1 belongs to a different skill/);
    expect(errs(check((c) => (c.topics[0].prerequisiteTopicIds = ["js.draft"])))).toMatch(/prerequisite js\.draft is not earlier in the study order/);
    expect(errs(check((c) => (c.topics[2].lessonPath = c.topics[0].lessonPath)))).toMatch(/duplicate topic lessonPath id/);
  });

  it("exempts a fixture from order uniqueness", () => {
    expect(check((c) => (c.topics[1].order = 1)).errors).toEqual([]);
  });
});

describe("Job Readiness catalog import (Phase 2b)", () => {
  const dir = loadConfig({ NODE_ENV: "test", MONGODB_URI: "x", JWT_ACCESS_SECRET: "a", JWT_REFRESH_SECRET: "b", APP_ORIGIN: "x" }).contentDir;
  const r = loadRelease(dir);
  const c = r.snapshot!.catalog;
  const jr = c.topics.filter((t) => t.id.startsWith("jr-js-"));

  // The approved syllabus (docs/JAVASCRIPT_JOB_READINESS_SYLLABUS.md): study order, prerequisites, minutes learning/practice/check/revision.
  const syllabus: [string, string[], [number, number, number, number]][] = [
    ["jr-js-core-values-coercion", [], [45, 30, 10, 18]],
    ["jr-js-core-control-flow", ["jr-js-core-values-coercion"], [25, 35, 10, 12]],
    ["jr-js-data-functions", ["jr-js-core-control-flow"], [35, 35, 10, 18]],
    ["jr-js-data-references", ["jr-js-data-functions"], [40, 40, 10, 18]],
    ["jr-js-data-array-methods", ["jr-js-data-references"], [40, 60, 10, 18]],
    ["jr-js-data-problem-solving", ["jr-js-data-array-methods"], [35, 55, 10, 18]],
    ["jr-js-execution-scope", ["jr-js-data-functions"], [45, 25, 10, 18]],
    ["jr-js-execution-recursion", ["jr-js-execution-scope", "jr-js-data-problem-solving"], [30, 45, 10, 18]],
    ["jr-js-execution-closures", ["jr-js-execution-scope"], [50, 50, 10, 24]],
    ["jr-js-execution-this", ["jr-js-execution-closures", "jr-js-data-references"], [40, 45, 10, 24]],
    ["jr-js-objects-prototypes-classes", ["jr-js-execution-this"], [50, 35, 10, 24]],
    ["jr-js-objects-errors", ["jr-js-objects-prototypes-classes"], [25, 25, 10, 12]],
    ["jr-js-async-promises", ["jr-js-objects-errors", "jr-js-execution-closures"], [50, 45, 10, 24]],
    ["jr-js-async-event-loop", ["jr-js-async-promises"], [55, 45, 10, 24]],
    ["jr-js-async-coordination", ["jr-js-async-event-loop", "jr-js-execution-recursion"], [45, 60, 10, 24]],
    ["jr-js-browser-modules", ["jr-js-async-event-loop"], [25, 20, 5, 12]],
    ["jr-js-browser-dom-events", ["jr-js-execution-this", "jr-js-data-array-methods"], [35, 40, 10, 18]],
    ["jr-js-browser-utilities", ["jr-js-execution-this", "jr-js-async-coordination", "jr-js-browser-dom-events"], [35, 50, 10, 12]],
  ];

  it("still loads against the release lock, with locked ids intact", () => {
    expect(r.errors).toEqual([]);
    expect(r.snapshot?.locked).toBe(true);
  });

  it("has the six approved modules and the 18 approved topics with their ids, order and prerequisites", () => {
    expect(c.modules.map((m) => m.id)).toEqual(["jr-js-core", "jr-js-data", "jr-js-execution", "jr-js-objects", "jr-js-async", "jr-js-browser"]);
    expect(c.modules.every((m) => m.skillId === "javascript")).toBe(true);
    expect(jr.map((t) => t.id)).toEqual(syllabus.map((s) => s[0]));
    expect(jr.map((t) => t.order)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    for (const [id, pre] of syllabus) expect(jr.find((t) => t.id === id)?.prerequisiteTopicIds).toEqual(pre);
    for (const t of jr) {
      expect(t.id.startsWith(t.moduleId + "-")).toBe(true);
      expect(t.skillId).toBe("javascript");
      expect(t.importance).toBe("essential");
      expect(t.lessonPath).toBe(`lessons/javascript/${t.id}.md`);
      expect(t.exerciseIds).toEqual([]);
    }
  });

  it("imports every topic as a draft: nothing is published and no lesson file is required", () => {
    expect(jr.every((t) => t.readiness === "draft" && !t.fixture)).toBe(true);
    expect(c.topics.filter((t) => t.readiness === "published").map((t) => t.id)).toEqual(["javascript.fixture-values-and-variables"]);
    for (const t of jr) expect(fs.existsSync(path.join(dir, t.lessonPath))).toBe(false);
  });

  it("keeps the approved minutes and the 40-hour maximum", () => {
    for (const [id, , m] of syllabus) {
      const t = jr.find((x) => x.id === id)!;
      expect([t.estimatedLearningMinutes, t.estimatedPracticeMinutes, t.estimatedAssessmentMinutes, t.estimatedRevisionMinutes]).toEqual(m);
    }
    const sum = (f: (t: (typeof jr)[number]) => number | undefined) => jr.reduce((a, t) => a + (f(t) ?? 0), 0);
    expect([sum((t) => t.estimatedLearningMinutes), sum((t) => t.estimatedPracticeMinutes), sum((t) => t.estimatedAssessmentMinutes), sum((t) => t.estimatedRevisionMinutes)]).toEqual([705, 740, 175, 336]);
    const js = c.skills.find((s) => s.id === "javascript")!;
    const total = (js.estimatedLearningMinutes ?? 0) + (js.estimatedPracticeMinutes ?? 0) + (js.estimatedAssessmentMinutes ?? 0) + (js.estimatedRevisionMinutes ?? 0);
    expect(total).toBe(2181);
    expect(total).toBeLessThanOrEqual(40 * 60);
  });

  it("has no track field or selector anywhere in the catalog", () => {
    const text = fs.readFileSync(path.join(dir, "catalog.json"), "utf8");
    expect(text).not.toMatch(/"track"|deep-learning|"tracks"/i);
  });

  it("keeps the registry unchanged: 49 skills, 18/17/14", () => {
    expect(c.skills).toHaveLength(49);
    expect(["P0", "P1", "P2"].map((p) => c.skills.filter((s) => s.priority === p).length)).toEqual([18, 17, 14]);
  });

  it("leaves drafts invisible in the curriculum projection and not served as lessons", () => {
    const dtoTopics = r.snapshot!.catalog.topics.filter((t) => t.readiness === "published");
    expect(dtoTopics).toHaveLength(1);
    expect(lessonDto(r.snapshot!, "jr-js-core-values-coercion")).toBeNull();
  });

  it("rejects removing a locked draft id", () => {
    const d = makeContentDir();
    fs.copyFileSync(path.join(dir, "catalog.json"), path.join(d.dir, "catalog.json"));
    fs.copyFileSync(path.join(dir, LOCK_FILE), path.join(d.dir, LOCK_FILE));
    fs.mkdirSync(path.join(d.dir, "lessons/javascript"), { recursive: true });
    fs.copyFileSync(path.join(dir, "lessons/javascript/fixture-values-and-variables.md"), path.join(d.dir, "lessons/javascript/fixture-values-and-variables.md"));
    fs.cpSync(path.join(dir, "solutions"), path.join(d.dir, "solutions"), { recursive: true });
    expect(loadRelease(d.dir).ok).toBe(true);
    const cat = JSON.parse(fs.readFileSync(path.join(d.dir, "catalog.json"), "utf8"));
    cat.topics = cat.topics.filter((t: Any) => t.id !== "jr-js-core-control-flow");
    cat.topics.forEach((t: Any) => (t.prerequisiteTopicIds = t.prerequisiteTopicIds.filter((p: string) => p !== "jr-js-core-control-flow")));
    d.writeCatalog(cat);
    expect(errs(loadRelease(d.dir))).toMatch(/released id topic:jr-js-core-control-flow is missing/);
  });
});

describe("draft to published lesson flow (the path CW lessons take)", () => {
  it("a draft needs no file; publishing needs the Markdown file, a new version and keeps lock protections", () => {
    const cat = baseCatalog();
    const d = makeContentDir(cat, { "lessons/js/t1.md": "# Real topic\n\nBody.\n", "lessons/js/fx.md": "# Fixture\n" });
    expect(writeLock(d.dir).ok).toBe(true);
    expect(loadRelease(d.dir).snapshot!.locked).toBe(true);

    // The draft topic js.draft has no file; flipping it to published without a file fails.
    const publish = JSON.parse(JSON.stringify(cat));
    publish.contentVersion = "t-2";
    const t = publish.topics.find((x: Any) => x.id === "js.draft");
    t.readiness = "published";
    t.estimatedLearningMinutes = 10;
    t.estimatedPracticeMinutes = 10;
    d.writeCatalog(publish);
    expect(errs(loadRelease(d.dir))).toMatch(/js\.draft: lesson file not found/);

    // With the file (lesson only, no blueprint) it publishes under the new version and is served.
    d.write("lessons/js/draft.md", "# Draft topic\n\nNow published.\n");
    const ok = loadRelease(d.dir);
    expect(ok.ok).toBe(true);
    expect(lessonDto(ok.snapshot!, "js.draft")).toMatchObject({ markdown: "# Draft topic\n\nNow published.\n", topic: { hasExercises: false, hasKnowledgeCheck: false }, navigation: { previous: { id: "js.t1" }, next: null } });
    expect(writeLock(d.dir).ok).toBe(true);
    expect(loadRelease(d.dir).snapshot!.locked).toBe(true);
  });
});

describe("API: navigation never mixes fixtures and real topics", () => {
  it("links real topics to each other and the fixture to nothing", async () => {
    const cat = baseCatalog();
    cat.topics.push({ id: "js.t2", skillId: "js", title: "Second real", importance: "important", prerequisiteTopicIds: ["js.t1"], order: 4, estimatedLearningMinutes: 5, estimatedPracticeMinutes: 5, lessonPath: "lessons/js/t2.md", exerciseIds: [], readiness: "published" });
    const d = makeContentDir(cat, { "lessons/js/t1.md": "a", "lessons/js/fx.md": "b", "lessons/js/t2.md": "c" });
    const store = createCatalogStore(d.dir, noLock);
    expect(store.reload().ok).toBe(true);
    const app = createApp(testConfig(), { catalog: store });
    const login = await request(app).post("/api/v1/auth/login").send({ email: EMAIL, password: PASSWORD });
    const cookie = ([] as string[]).concat(login.headers["set-cookie"] as unknown as string[]).map((x) => x.split(";")[0]).join("; ");
    const get = (id: string) => request(app).get(`/api/v1/topics/${id}/lesson`).set("Cookie", cookie);
    expect((await get("js.t1")).body.navigation).toEqual({ previous: null, next: { id: "js.t2", title: "Second real" } });
    expect((await get("js.t2")).body.navigation).toEqual({ previous: { id: "js.t1", title: "Real topic" }, next: null });
    expect((await get("js.fx")).body.navigation).toEqual({ previous: null, next: null });
    const cur = await request(app).get("/api/v1/curriculum").set("Cookie", cookie);
    const js = cur.body.skills.find((s: Any) => s.id === "js");
    expect(js.topics.find((x: Any) => x.id === "js.t1")).toMatchObject({ hasExercises: false, hasKnowledgeCheck: true });
  });
});
