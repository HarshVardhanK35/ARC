import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadRelease, writeLock, LOCK_FILE, MAX_LESSON_BYTES } from "../src/content/loader";
import { createCatalogStore } from "../src/content/store";
import { validateCatalog, realTopics } from "../src/content/validate";
import { curriculumDto } from "../src/content/project";
import { loadConfig } from "../src/config/env";
import { baseCatalog, cleanupContentDirs, makeContentDir } from "./contentFixture";

afterAll(() => { cleanupContentDirs(); });

type Any = Record<string, any>;
const noLock = { requireLock: false };

describe("approved registry (content/catalog.json)", () => {
  const dir = loadConfig({ NODE_ENV: "test", MONGODB_URI: "x", JWT_ACCESS_SECRET: "a", JWT_REFRESH_SECRET: "b", APP_ORIGIN: "x" }).contentDir;
  const r = loadRelease(dir);
  const skills = r.snapshot?.catalog.skills ?? [];

  it("loads, validates and matches the lock", () => {
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.snapshot?.locked).toBe(true);
  });

  it("has exactly 49 skills with the approved counts", () => {
    expect(skills).toHaveLength(49);
    const count = (key: "priority" | "targetProficiency", v: string) => skills.filter((s) => s[key] === v).length;
    expect([count("priority", "P0"), count("priority", "P1"), count("priority", "P2")]).toEqual([18, 17, 14]);
    expect([count("targetProficiency", "advanced"), count("targetProficiency", "intermediate"), count("targetProficiency", "fundamental")]).toEqual([12, 25, 12]);
  });

  it("has unique stable ids, valid prerequisites, a total learning sequence and used categories", () => {
    expect(new Set(skills.map((s) => s.id)).size).toBe(49);
    expect(skills.map((s) => s.order).sort((a, b) => a - b)).toEqual(Array.from({ length: 49 }, (_, i) => i + 1));
    const ids = new Set(skills.map((s) => s.id));
    for (const s of skills) for (const p of s.prerequisiteSkillIds) expect(ids.has(p)).toBe(true);
    const cats = r.snapshot!.catalog.categories;
    expect(cats).toHaveLength(10);
    for (const c of cats) expect(skills.some((s) => s.categoryId === c.id)).toBe(true);
  });

  it("invents no estimates (only JavaScript has them, from the approved Job Readiness syllabus) and keeps outlines as display text", () => {
    for (const s of skills) {
      if (s.id !== "javascript") expect(s.estimatedLearningMinutes).toBeUndefined();
      expect(s.outline.length).toBeGreaterThan(0);
    }
    expect(skills.find((s) => s.id === "javascript")?.priority).toBe("P0");
    expect(skills.find((s) => s.id === "react")?.prerequisiteSkillIds).toEqual(["javascript", "html5", "css3"]);
  });

  it("is local-only comparable with docs/CURRICULUM.md when the private document exists", () => {
    const doc = path.resolve(dir, "..", "docs", "CURRICULUM.md");
    if (!fs.existsSync(doc)) return; // private docs are absent in clean checkouts; not a pass for the comparison
    const text = fs.readFileSync(doc, "utf8");
    const titles = [...text.matchAll(/^### \d+\. (.+)$/gm)].map((m) => m[1].trim());
    expect(titles.sort()).toEqual(skills.map((s) => s.title).sort());
  });
});

describe("loader and import safety", () => {
  it("is idempotent: repeated loads give the same digest and no duplicate records", () => {
    const d = makeContentDir();
    const a = loadRelease(d.dir, noLock);
    const b = loadRelease(d.dir, noLock);
    expect(a.ok && b.ok).toBe(true);
    expect(a.snapshot!.digest).toBe(b.snapshot!.digest);
    expect(a.snapshot!.catalog.skills).toHaveLength(2);
    expect(a.snapshot!.catalog.topics).toHaveLength(3);
  });

  it("a failed import keeps the previous snapshot (no partial catalog)", () => {
    const d = makeContentDir();
    const store = createCatalogStore(d.dir, noLock);
    expect(store.reload().ok).toBe(true);
    const before = store.snapshot();
    const bad = baseCatalog();
    bad.skills[1].prerequisiteSkillIds = ["nope"];
    d.writeCatalog(bad);
    const r = store.reload();
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toMatch(/unknown prerequisite nope/);
    expect(store.snapshot()).toBe(before);
  });

  it("rejects duplicate ids, cycles, bad enums and unsafe paths with actionable errors", () => {
    const cases: [string, (c: Any) => void, RegExp][] = [
      ["duplicate skill", (c) => c.skills.push({ ...c.skills[0] }), /duplicate skill id: js/],
      ["cycle", (c) => ((c.skills[0].prerequisiteSkillIds = ["ts"]), (c.skills[0].order = 3)), /cycle/],
      ["bad enum", (c) => (c.skills[0].priority = "P9"), /priority/],
      ["parent path", (c) => (c.topics[0].lessonPath = "lessons/../secret.md"), /lessonPath|relative content path/],
      ["absolute path", (c) => (c.topics[0].lessonPath = "/etc/passwd.md"), /lessonPath|relative content path/],
      ["outside lessons/", (c) => (c.topics[0].lessonPath = "other/t1.md"), /lessons\//],
    ];
    for (const [name, fn, re] of cases) {
      const c = baseCatalog();
      fn(c);
      const d = makeContentDir(c);
      const r = loadRelease(d.dir, noLock);
      expect(r.ok, name).toBe(false);
      expect(r.errors.join("\n"), name).toMatch(re);
    }
  });

  it("rejects missing, oversize, non-UTF-8 and NUL lesson files, and skips draft files", () => {
    const missing = makeContentDir(baseCatalog(), { "lessons/js/fx.md": "x" });
    expect(loadRelease(missing.dir, noLock).errors.join("\n")).toMatch(/js\.t1: lesson file not found/);

    const big = makeContentDir();
    big.write("lessons/js/t1.md", "a".repeat(MAX_LESSON_BYTES + 1));
    expect(loadRelease(big.dir, noLock).errors.join("\n")).toMatch(/exceeds/);

    const bad = makeContentDir();
    bad.write("lessons/js/t1.md", Buffer.from([0xff, 0xfe, 0xfd]));
    expect(loadRelease(bad.dir, noLock).errors.join("\n")).toMatch(/UTF-8/);

    const nul = makeContentDir();
    nul.write("lessons/js/t1.md", "a\0b");
    expect(loadRelease(nul.dir, noLock).errors.join("\n")).toMatch(/NUL/);

    expect(loadRelease(makeContentDir().dir, noLock).ok).toBe(true); // draft topic has no file and is fine
  });

  it("rejects a symbolic-link lesson (when the platform allows creating one)", () => {
    const d = makeContentDir();
    const outside = makeContentDir(baseCatalog(), { "lessons/secret.md": "secret" });
    fs.rmSync(path.join(d.dir, "lessons/js/t1.md"));
    try {
      fs.symlinkSync(path.join(outside.dir, "lessons/secret.md"), path.join(d.dir, "lessons/js/t1.md"));
    } catch {
      return; // symlink creation needs privileges on some Windows setups; the check itself is exercised where allowed
    }
    expect(loadRelease(d.dir, noLock).errors.join("\n")).toMatch(/symbolic link/);
  });
});

describe("durable release lock", () => {
  const locked = () => {
    const d = makeContentDir();
    expect(writeLock(d.dir).ok).toBe(true);
    return d;
  };

  it("requires a lock by default and rejects a corrupt one", () => {
    const d = makeContentDir();
    expect(loadRelease(d.dir).errors.join("\n")).toMatch(/release-lock\.json is missing/);
    d.write(LOCK_FILE, "{not json");
    expect(loadRelease(d.dir).errors.join("\n")).toMatch(/corrupt/);
    d.write(LOCK_FILE, JSON.stringify({ lockVersion: 1, ids: [], releases: [] }));
    expect(loadRelease(d.dir).errors.join("\n")).toMatch(/corrupt/);
  });

  it("records ids and the release; locked releases load as locked", () => {
    const d = locked();
    const r = loadRelease(d.dir);
    expect(r.ok).toBe(true);
    expect(r.snapshot!.locked).toBe(true);
    const lock = JSON.parse(fs.readFileSync(path.join(d.dir, LOCK_FILE), "utf8"));
    expect(lock.ids["skill:js"]).toEqual({ parentId: "lang" });
    expect(lock.releases).toHaveLength(1);
  });

  it("rejects removed, re-typed-away and re-parented ids, also after a simulated restart", () => {
    const d = locked();
    const removed = baseCatalog();
    removed.topics = removed.topics.filter((t: Any) => t.id !== "js.draft");
    d.writeCatalog(removed);
    expect(createCatalogStore(d.dir).reload().errors.join("\n")).toMatch(/released id topic:js\.draft is missing/);

    const moved = baseCatalog();
    moved.skills[1].categoryId = "other";
    moved.categories.push({ id: "other", title: "Other", order: 1 });
    d.writeCatalog(moved);
    expect(createCatalogStore(d.dir).reload().errors.join("\n")).toMatch(/released id skill:ts changed parent/);
  });

  it("allows additions and appends them on lock, never removing anything", () => {
    const d = locked();
    const more = baseCatalog();
    more.contentVersion = "t-2";
    more.skills.push({ id: "css", categoryId: "lang", title: "CSS", priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order: 3, outline: [] });
    d.writeCatalog(more);
    const pre = loadRelease(d.dir);
    expect(pre.ok).toBe(true);
    expect(pre.snapshot!.locked).toBe(false);
    expect(pre.warnings.join("\n")).toMatch(/not in release-lock\.json/);
    expect(writeLock(d.dir).ok).toBe(true);
    const lock = JSON.parse(fs.readFileSync(path.join(d.dir, LOCK_FILE), "utf8"));
    expect(Object.keys(lock.ids)).toContain("skill:css");
    expect(Object.keys(lock.ids)).toContain("skill:js");
    expect(lock.releases.map((x: Any) => x.contentVersion)).toEqual(["t-1", "t-2"]);
    expect(writeLock(d.dir).ok).toBe(true); // idempotent
    expect(JSON.parse(fs.readFileSync(path.join(d.dir, LOCK_FILE), "utf8")).releases).toHaveLength(2);
  });
});

describe("content versioning", () => {
  const locked = () => {
    const d = makeContentDir();
    writeLock(d.dir);
    return d;
  };

  it("same version and same content is an idempotent no-op", () => {
    const d = locked();
    expect(loadRelease(d.dir).ok).toBe(true);
    expect(writeLock(d.dir).ok).toBe(true);
  });

  it("rejects changed published content under a used version (lesson text or metadata)", () => {
    const d = locked();
    d.write("lessons/js/t1.md", "# Real topic\n\nChanged.\n");
    expect(loadRelease(d.dir).errors.join("\n")).toMatch(/already released with different published content/);
    expect(writeLock(d.dir).ok).toBe(false);
    d.write("lessons/js/t1.md", "# Real topic\n\nBody.\n");
    const c = baseCatalog();
    c.topics[0].title = "Renamed";
    d.writeCatalog(c);
    expect(loadRelease(d.dir).errors.join("\n")).toMatch(/already released/);
  });

  it("accepts the same change under a new version and records it", () => {
    const d = locked();
    d.write("lessons/js/t1.md", "# Real topic\n\nChanged.\n");
    const c = baseCatalog();
    c.contentVersion = "t-2";
    d.writeCatalog(c);
    expect(loadRelease(d.dir).ok).toBe(true);
    expect(writeLock(d.dir).ok).toBe(true);
    expect(loadRelease(d.dir).snapshot!.locked).toBe(true);
  });

  it("draft-only edits need no new version", () => {
    const d = locked();
    const c = baseCatalog();
    c.topics[2].title = "Draft renamed";
    d.writeCatalog(c);
    const r = loadRelease(d.dir);
    expect(r.ok).toBe(true);
    expect(r.snapshot!.locked).toBe(true);
  });
});

describe("fixture isolation and conditional validation", () => {
  const mutate = (fn: (c: Any) => void) => {
    const c = baseCatalog();
    fn(c);
    return validateCatalog(c);
  };
  const errs = (r: { errors: string[] }) => r.errors.join("\n");

  it("accepts the base catalog (fixture and draft without estimates or blueprint)", () => {
    expect(mutate(() => {}).errors).toEqual([]);
  });

  it("rejects fixtures that carry assessment weight or syllabus roles", () => {
    expect(errs(mutate((c) => (c.topics[1].assessmentBlueprintId = "bp-1")))).toMatch(/fixture must not have an assessmentBlueprintId/);
    expect(errs(mutate((c) => (c.topics[1].importance = "essential")))).toMatch(/fixture must have importance optional/);
    expect(errs(mutate((c) => c.blueprints[0].eligibleTopicIds.push("js.fx")))).toMatch(/fixture and cannot be assessment-eligible/);
    expect(errs(mutate((c) => c.topics[0].prerequisiteTopicIds = ["js.fx"]))).toMatch(/prerequisite js\.fx is a fixture/);
    expect(
      errs(mutate((c) => {
        c.questions = [{ id: "q", topicIds: ["js.fx"], format: "written", difficulty: "easy", prompt: "?", points: 1, rubricId: "r", version: 1 }];
      }))
    ).toMatch(/question q: topic js\.fx is a fixture/);
  });

  it("realTopics() and skill availability exclude fixtures", () => {
    const c = validateCatalog(baseCatalog()).catalog!;
    expect(realTopics(c).map((t) => t.id)).toEqual(["js.t1", "js.draft"]);
    const only = baseCatalog();
    only.topics = [only.topics[1]];
    only.blueprints = [];
    const d = makeContentDir(only);
    const snap = loadRelease(d.dir, noLock).snapshot!;
    const js = curriculumDto(snap).skills.find((s) => s.id === "js")!;
    expect(js.availability).toEqual({ status: "outline-only", publishedTopics: 0 });
    expect(js.topics.map((t) => t.fixture)).toEqual([true]);
  });

  it("enforces estimates and blueprint for real validated/published topics only", () => {
    expect(errs(mutate((c) => delete c.topics[0].estimatedPracticeMinutes))).toMatch(/need estimatedLearningMinutes and estimatedPracticeMinutes/);
    // Phase 2b: a verified lesson may be published before its knowledge check exists (the blueprint is optional).
    expect(mutate((c) => delete c.topics[0].assessmentBlueprintId).errors).toEqual([]);
    expect(errs(mutate((c) => delete c.skills[0].estimatedAssessmentMinutes))).toMatch(/needs its three effort estimates/);
    expect(mutate((c) => (c.topics[0].readiness = "validated", delete c.topics[0].assessmentBlueprintId)).errors).toEqual([]);
    expect(errs(mutate((c) => (c.topics[0].assessmentBlueprintId = "nope")))).toMatch(/unknown assessmentBlueprintId nope/);
    // drafts and unpublished skills may omit them
    expect(mutate((c) => { delete c.topics[2].estimatedLearningMinutes; delete c.topics[2].assessmentBlueprintId; }).errors).toEqual([]);
  });

  it("requires unique skill order and earlier prerequisites", () => {
    expect(errs(mutate((c) => (c.skills[1].order = 1)))).toMatch(/duplicate skill order id: 1|not earlier/);
    expect(errs(mutate((c) => (c.skills[1].order = 0, c.skills[0].order = 5)))).toMatch(/not earlier in the learning sequence/);
  });
});
