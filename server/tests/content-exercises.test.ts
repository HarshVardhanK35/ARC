import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadRelease, writeLock, LOCK_FILE } from "../src/content/loader";
import { validateCatalog } from "../src/content/validate";
import { curriculumDto, lessonDto } from "../src/content/project";
import { baseCatalog, cleanupContentDirs, makeContentDir } from "./contentFixture";

afterAll(() => {
  cleanupContentDirs();
});

type Any = Record<string, any>;
const errs = (r: { errors: string[] }) => r.errors.join("\n");
const SOLUTION = "# Solution\n\nconst answer = 42;\n";

// A catalog with one published real coding exercise (ex-c) on js.t1, three hints and a solution file.
const exCatalog = (): Any => {
  const c = baseCatalog();
  c.topics[0].exerciseIds = ["ex-c"];
  c.exercises = [{ id: "ex-c", skillId: "js", topicIds: ["js.t1"], type: "coding", difficulty: "easy", title: "Sum", prompt: "Write sum.", publicTestCases: [{ name: "a", input: "1 2", expected: "3" }], deliverables: ["sum.js"], estimatedMinutes: 15, mandatory: true, readiness: "published" }];
  c.exerciseKeys = [{ exerciseId: "ex-c", hints: ["Think about addition.", "Loop and accumulate.", "let total = 0; /* ... */"], solutionPath: "solutions/javascript/ex-c.md" }];
  return c;
};
const files = () => ({ "lessons/js/t1.md": "# Real topic\n", "lessons/js/fx.md": "# Fixture\n", "solutions/javascript/ex-c.md": SOLUTION });
const check = (fn: (c: Any) => void = () => {}) => {
  const c = exCatalog();
  fn(c);
  return validateCatalog(c);
};
const noLock = { requireLock: false };

describe("published exercise content rules", () => {
  it("accepts a complete published exercise", () => {
    expect(check().errors).toEqual([]);
  });

  it("requires exactly three hints once validated or published, but not for drafts", () => {
    expect(errs(check((c) => (c.exerciseKeys[0].hints = ["a", "b"])))).toMatch(/exactly three hints \(found 2\)/);
    expect(errs(check((c) => (c.exerciseKeys[0].hints = ["a", "b", "c", "d"])))).toMatch(/exactly three hints \(found 4\)/);
    expect(check((c) => (c.exerciseKeys[0].hints = ["a", "", "c"])).ok).toBe(false); // empty hint text
    expect(check((c) => { c.exercises[0].readiness = "validated"; c.exerciseKeys[0].hints = ["a"]; }).ok).toBe(false);
    expect(check((c) => { c.exercises[0].readiness = "draft"; c.exerciseKeys[0].hints = []; }).errors).toEqual([]);
  });

  it("requires a solutions/**/*.md reference solution path", () => {
    for (const p of ["lessons/js/t1.md", "solutions/javascript/ex-c.json", "other/ex-c.md"]) {
      expect(errs(check((c) => (c.exerciseKeys[0].solutionPath = p))), p).toMatch(/solutionPath must be solutions/);
    }
  });

  it("requires public tests with expected output for coding and debugging, and none for prediction", () => {
    expect(errs(check((c) => (c.exercises[0].publicTestCases = [])))).toMatch(/at least one public test case/);
    expect(errs(check((c) => (c.exercises[0].publicTestCases = [{ name: "a", input: "1", expected: "  " }])))).toMatch(/at least one public test case/);
    expect(errs(check((c) => (c.exercises[0].type = "debugging", c.exercises[0].publicTestCases = [])))).toMatch(/debugging exercises need/);
    expect(check((c) => (c.exercises[0].type = "prediction", c.exercises[0].publicTestCases = [])).errors).toEqual([]);
    expect(errs(check((c) => (c.exercises[0].type = "prediction")))).toMatch(/prediction exercise must not publish expected outputs/);
  });

  it("keeps the topic and exercise association symmetric", () => {
    expect(errs(check((c) => (c.topics[0].exerciseIds = [])))).toMatch(/topic js\.t1 does not list it in exerciseIds/);
    expect(errs(check((c) => (c.exercises[0].topicIds = ["js.draft"])))).toMatch(/does not list it in topicIds|does not list it in exerciseIds/);
  });
});

describe("fixture isolation for exercises", () => {
  const fixtureEx = (c: Any) => {
    c.topics[0].exerciseIds = [];
    c.topics[1].exerciseIds = ["ex-c"];
    c.exercises[0].topicIds = ["js.fx"];
    c.exercises[0].fixture = true;
  };

  it("lets a fixture exercise attach to a fixture topic", () => {
    expect(check(fixtureEx).errors).toEqual([]);
  });

  it("rejects a fixture exercise on a real topic and a real exercise on a fixture topic", () => {
    expect(errs(check((c) => (c.exercises[0].fixture = true)))).toMatch(/a fixture exercise may only belong to fixture topics/);
    expect(errs(check((c) => { fixtureEx(c); c.exercises[0].fixture = false; }))).toMatch(/a real exercise cannot belong to the fixture topic/);
  });

  it("rejects a topic that lists an exercise of the other kind", () => {
    expect(errs(check((c) => { c.topics[1].exerciseIds = ["ex-c"]; c.exercises[0].topicIds = ["js.t1", "js.fx"]; }))).toMatch(/must be a fixture exercise|real exercise cannot belong/);
  });
});

describe("loader: private exercise data, digest and lock", () => {
  it("loads hints and the solution of a published exercise into the private map only", () => {
    const d = makeContentDir(exCatalog(), files());
    const r = loadRelease(d.dir, noLock);
    expect(r.errors).toEqual([]);
    const p = r.snapshot!.privateExercises.get("ex-c")!;
    expect(p.hints).toHaveLength(3);
    expect(p.solution.text).toBe(SOLUTION);
    expect(JSON.stringify(curriculumDto(r.snapshot!))).not.toContain("answer = 42");
    expect(JSON.stringify(lessonDto(r.snapshot!, "js.t1"))).not.toContain("answer = 42");
  });

  it("does not load solutions of draft exercises, and does not require their files", () => {
    const c = exCatalog();
    c.exercises[0].readiness = "draft";
    const d = makeContentDir(c, { "lessons/js/t1.md": "x", "lessons/js/fx.md": "y" });
    const r = loadRelease(d.dir, noLock);
    expect(r.errors).toEqual([]);
    expect(r.snapshot!.privateExercises.size).toBe(0);
  });

  it("rejects a missing, oversize or non-UTF-8 solution file for a validated or published exercise", () => {
    const missing = makeContentDir(exCatalog(), { "lessons/js/t1.md": "x", "lessons/js/fx.md": "y" });
    expect(errs(loadRelease(missing.dir, noLock))).toMatch(/exercise ex-c: solution file not found/);
    const big = makeContentDir(exCatalog(), files());
    big.write("solutions/javascript/ex-c.md", "a".repeat(300 * 1024));
    expect(errs(loadRelease(big.dir, noLock))).toMatch(/exercise ex-c: solution file exceeds/);
    const bad = makeContentDir(exCatalog(), files());
    bad.write("solutions/javascript/ex-c.md", Buffer.from([0xff, 0xfe]));
    expect(errs(loadRelease(bad.dir, noLock))).toMatch(/exercise ex-c: solution file is not valid UTF-8/);
  });

  it("covers published exercises, hints and solutions in the release digest (new contentVersion required to change them)", () => {
    const d = makeContentDir(exCatalog(), files());
    expect(writeLock(d.dir).ok).toBe(true);
    expect(loadRelease(d.dir).snapshot!.locked).toBe(true);

    d.write("solutions/javascript/ex-c.md", SOLUTION + "// changed\n");
    expect(errs(loadRelease(d.dir))).toMatch(/already released with different published content/);
    d.write("solutions/javascript/ex-c.md", SOLUTION);

    const hint = exCatalog();
    hint.exerciseKeys[0].hints[0] = "A different hint.";
    d.writeCatalog(hint);
    expect(errs(loadRelease(d.dir))).toMatch(/already released/);

    hint.contentVersion = "t-2";
    d.writeCatalog(hint);
    expect(loadRelease(d.dir).ok).toBe(true);
    expect(writeLock(d.dir).ok).toBe(true);
  });

  it("does not change the digest of releases without published exercises, and ignores draft exercise edits", () => {
    const base = makeContentDir(baseCatalog(), { "lessons/js/t1.md": "x", "lessons/js/fx.md": "y" });
    const withDraft = exCatalog();
    withDraft.exercises[0].readiness = "draft";
    withDraft.topics[0].exerciseIds = []; // keep the published topic record unchanged
    withDraft.topics[2].exerciseIds = ["ex-c"];
    withDraft.exercises[0].topicIds = ["js.draft"];
    const d = makeContentDir(withDraft, { "lessons/js/t1.md": "x", "lessons/js/fx.md": "y" });
    expect(loadRelease(d.dir, noLock).snapshot!.digest).toBe(loadRelease(base.dir, noLock).snapshot!.digest);
    expect(writeLock(d.dir).ok).toBe(true);
    withDraft.exerciseKeys[0].hints = ["only one"];
    d.writeCatalog(withDraft);
    expect(loadRelease(d.dir).snapshot!.locked).toBe(true); // draft edits need no new version
  });

  it("locks exercise ids permanently", () => {
    const d = makeContentDir(exCatalog(), files());
    expect(writeLock(d.dir).ok).toBe(true);
    const lock = JSON.parse(fs.readFileSync(path.join(d.dir, LOCK_FILE), "utf8"));
    expect(lock.ids["exercise:ex-c"]).toEqual({ parentId: "js" });
    const removed = exCatalog();
    removed.exercises = [];
    removed.exerciseKeys = [];
    removed.topics[0].exerciseIds = [];
    d.writeCatalog(removed);
    expect(errs(loadRelease(d.dir))).toMatch(/released id exercise:ex-c is missing/);
  });
});

describe("projections: exerciseCount and the preserved hasExercises", () => {
  const dto = (c: Any, f: Record<string, string> = files()) => {
    const r = loadRelease(makeContentDir(c, f).dir, noLock);
    expect(r.errors).toEqual([]);
    return curriculumDto(r.snapshot!).skills.find((s) => s.id === "js")!.topics;
  };

  it("counts only published exercises; hasExercises equals count > 0", () => {
    const published = dto(exCatalog());
    expect(published.find((t) => t.id === "js.t1")).toMatchObject({ exerciseCount: 1, hasExercises: true });
    const draft = exCatalog();
    draft.exercises[0].readiness = "draft";
    expect(dto(draft, { "lessons/js/t1.md": "x", "lessons/js/fx.md": "y" }).find((t) => t.id === "js.t1")).toMatchObject({ exerciseCount: 0, hasExercises: false });
  });

  it("counts a fixture exercise on its fixture topic", () => {
    const c = exCatalog();
    c.topics[0].exerciseIds = [];
    c.topics[1].exerciseIds = ["ex-c"];
    c.exercises[0].topicIds = ["js.fx"];
    c.exercises[0].fixture = true;
    const topics = dto(c);
    expect(topics.find((t) => t.id === "js.fx")).toMatchObject({ exerciseCount: 1, hasExercises: true, fixture: true });
    expect(topics.find((t) => t.id === "js.t1")).toMatchObject({ exerciseCount: 0, hasExercises: false });
  });

  it("exposes the count on lesson responses too", () => {
    const r = loadRelease(makeContentDir(exCatalog(), files()).dir, noLock);
    expect(lessonDto(r.snapshot!, "js.t1")!.topic).toMatchObject({ exerciseCount: 1, hasExercises: true });
  });
});
