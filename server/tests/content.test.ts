import { describe, expect, it } from "vitest";
import { validateCatalog, publicExercise } from "../src/content/validate";
import { SCHEMA_VERSION } from "../src/content/schema";

// Minimal synthetic fixture (not curriculum content) exercising every record type.
const base = () => ({
  schemaVersion: SCHEMA_VERSION,
  contentVersion: "test-1",
  categories: [{ id: "lang", title: "Languages", order: 0 }],
  skills: [
    { id: "js", categoryId: "lang", title: "JS", priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order: 0, estimatedLearningMinutes: 60, estimatedPracticeMinutes: 60, estimatedAssessmentMinutes: 30 },
    { id: "ts", categoryId: "lang", title: "TS", priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: ["js"], order: 1, estimatedLearningMinutes: 60, estimatedPracticeMinutes: 60, estimatedAssessmentMinutes: 30 },
  ],
  topics: [{ id: "js.closures", skillId: "js", title: "Closures", importance: "essential", prerequisiteTopicIds: [], order: 0, estimatedLearningMinutes: 30, estimatedPracticeMinutes: 30, lessonPath: "lessons/js/closures.md", exerciseIds: ["ex-1"], assessmentBlueprintId: "bp-1" }],
  exercises: [{ id: "ex-1", skillId: "js", topicIds: ["js.closures"], type: "coding", difficulty: "easy", title: "Counter", prompt: "Write a counter", publicTestCases: [{ name: "a", input: "1", expected: "2" }], deliverables: ["counter.js"], estimatedMinutes: 20, mandatory: true, rubricId: "r-1" }],
  exerciseKeys: [{ exerciseId: "ex-1", hints: ["h1", "h2"], solutionPath: "solutions/ex-1.md" }],
  questions: [
    { id: "q-1", topicIds: ["js.closures"], format: "single-choice", difficulty: "easy", prompt: "?", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], points: 1, version: 1 },
    { id: "q-2", topicIds: ["js.closures"], format: "written", difficulty: "medium", prompt: "Explain", points: 5, rubricId: "r-1", version: 1 },
  ],
  questionKeys: [{ questionId: "q-1", correctOptionIds: ["a"], explanation: "because" }, { questionId: "q-2", explanation: "model answer" }],
  blueprints: [{ id: "bp-1", type: "topic", eligibleTopicIds: ["js.closures"], sections: [{ format: "single-choice", count: 1, weight: 40 }, { format: "written", count: 1, weight: 60 }], durationMinutes: 30, requiredPracticalCriteria: ["counter works"], passThresholdPercent: 85 }],
  rubrics: [{ id: "r-1", version: 1, criteria: [{ id: "c1", name: "Correct", weight: 60, evidence: "tests", anchors: [{ score: 0, description: "none" }, { score: 4, description: "full" }], critical: true }, { id: "c2", name: "Clear", weight: 40, evidence: "code", anchors: [{ score: 0, description: "none" }, { score: 4, description: "full" }] }] }],
});

type Any = Record<string, any>;
const mutate = (fn: (c: Any) => void) => {
  const c = base() as Any;
  fn(c);
  return validateCatalog(c);
};

describe("content catalog validation", () => {
  it("accepts a valid catalog", () => {
    const r = validateCatalog(base());
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("rejects wrong schema version, bad enums and bad ids", () => {
    expect(mutate((c) => (c.schemaVersion = 2)).ok).toBe(false);
    expect(mutate((c) => (c.skills[0].priority = "P9")).ok).toBe(false);
    expect(mutate((c) => (c.skills[0].id = "Bad Id")).ok).toBe(false);
  });

  it("reports duplicate ids and dangling references", () => {
    expect(mutate((c) => c.skills.push({ ...c.skills[0] })).errors.join()).toMatch(/duplicate skill id: js/);
    expect(mutate((c) => (c.topics[0].skillId = "nope")).errors.join()).toMatch(/unknown skillId nope/);
    expect(mutate((c) => (c.exercises[0].rubricId = "nope")).errors.join()).toMatch(/unknown rubricId nope/);
    expect(mutate((c) => (c.topics[0].assessmentBlueprintId = "nope")).errors.join()).toMatch(/unknown assessmentBlueprintId/);
  });

  it("detects dependency cycles", () => {
    const r = mutate((c) => (c.skills[0].prerequisiteSkillIds = ["ts"]));
    expect(r.errors.join()).toMatch(/skill dependency cycle: (js -> ts -> js|ts -> js -> ts)/);
    expect(mutate((c) => (c.skills[0].prerequisiteSkillIds = ["js"])).errors.join()).toMatch(/itself/);
  });

  it("requires private key records and rejects missing answers", () => {
    expect(mutate((c) => (c.exerciseKeys = [])).errors.join()).toMatch(/missing private key record/);
    expect(mutate((c) => (c.questionKeys = [c.questionKeys[1]])).errors.join()).toMatch(/missing private answer record/);
    expect(mutate((c) => (c.questionKeys[0].correctOptionIds = ["z"])).errors.join()).toMatch(/not among options/);
  });

  it("requires subjective questions to carry a rubric", () => {
    expect(mutate((c) => delete c.questions[1].rubricId).errors.join()).toMatch(/needs a rubricId/);
  });

  it("rejects invalid scoring weights, thresholds and unsafe paths", () => {
    expect(mutate((c) => (c.rubrics[0].criteria[0].weight = 50)).errors.join()).toMatch(/weights sum to 90/);
    expect(mutate((c) => (c.blueprints[0].sections[0].weight = 10)).errors.join()).toMatch(/section weights sum to 70/);
    // Job Readiness has no pass mark: a threshold is optional, but if present it must be a percentage.
    expect(mutate((c) => (c.blueprints[0].passThresholdPercent = 80)).ok).toBe(true);
    expect(mutate((c) => (c.blueprints[0].passThresholdPercent = 120)).ok).toBe(false);
    expect(mutate((c) => (c.topics[0].lessonPath = "../docs/secret.md")).ok).toBe(false);
    expect(mutate((c) => (c.topics[0].lessonPath = "/etc/passwd.md")).ok).toBe(false);
  });

  it("requires at least one essential topic for a skill that has topics", () => {
    expect(mutate((c) => (c.topics[0].importance = "optional")).errors.join()).toMatch(/none essential/);
  });

  it("never includes private keys in the public exercise projection", () => {
    const r = validateCatalog(base());
    const pub = JSON.stringify(publicExercise(r.catalog!, "ex-1"));
    expect(pub).not.toMatch(/hints|solutionPath|hiddenTestCases|h1/);
  });
});
