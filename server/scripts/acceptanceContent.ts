import fs from "node:fs";
import path from "node:path";
import { writeLock } from "../src/content/loader";

// Writes a SMALL TEST catalog for manual acceptance of Phase 4 (activation, completion, undo, content updates, assessments).
// It is not curriculum content. Run the API against it with a SEPARATE database so real learning progress is never touched:
//   npm run acceptance:content            (release 1)       npm run acceptance:content -- --release 2   (adds a 3rd JS topic)
// Usage details: docs/PHASE_4_PLAN.md and ACCEPTANCE_CHECKLIST (Batch 1 manual checklist).
const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const out = path.resolve(arg("out") ?? path.join(__dirname, "..", "..", "..", "..", "arc-acceptance-content"));
const release2 = arg("release") === "2";

const skill = (id: string, title: string, order: number, over: object = {}) => ({ id, categoryId: "acc", title, priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order, estimatedLearningMinutes: 60, estimatedPracticeMinutes: 60, estimatedAssessmentMinutes: 30, outline: [], ...over });
const topic = (id: string, skillId: string, order: number, title: string, over: object = {}) => ({ id, skillId, title, importance: "essential", prerequisiteTopicIds: [], order, estimatedLearningMinutes: 20, estimatedPracticeMinutes: 10, lessonPath: `lessons/${skillId}/${id}.md`, exerciseIds: [], readiness: "published", ...over });
const assessment = (id: string, skillId: string, topicIds: string[], title: string, over: object = {}) => ({ id, skillId, topicIds, title, provider: "Example Org (test link)", url: `https://example.com/${id}`, required: true, readiness: "published", fixture: false, ...over });

// Batch 5 acceptance Lab exercises. TEST content only: nothing here is a real exercise, mapping, inventory item or solution.
const scenarios = [
  { kind: "positive", name: "TEST positive case", description: "TEST: valid input.", expected: "TEST: works as described." },
  { kind: "negative", name: "TEST negative case", description: "TEST: invalid input.", expected: "TEST: rejected with a clear error." },
  { kind: "edge", name: "TEST edge case", description: "TEST: empty or boundary input.", expected: "TEST: handled without failing." },
];
const lab = (id: string, category: string, project: string, order: number, title: string, over: object = {}) => ({
  id, category, project, order, title: `TEST Lab: ${title}`, objective: `TEST objective for ${title}.`, difficulty: "medium", estimatedMinutes: 60, skillIds: ["acc-js"], prerequisiteSkillIds: [], dependsOn: [],
  requirements: `TEST requirements for ${title}. Describe what to build, not how.\n\n- TEST requirement one\n- TEST requirement two`, constraints: ["TEST: no libraries"], expectedBehaviour: "TEST: observable behaviour described here.",
  testScenarios: scenarios, debuggingGuidance: "TEST: start from the symptom, form a hypothesis, check logs, then verify the fix.", requirementChange: "TEST: add one small change, then confirm the earlier behaviour still holds.",
  explanationInstructions: "TEST: explain your approach, internals, decisions, testing, debugging, the requirement change and the trade-offs.", readiness: "published", fixture: false, ...over,
});
const labExercises = [
  lab("lab-cw-1", "castwise", "TEST CastWise: media library", 1, "CastWise first component", { skillIds: ["acc-js"], prerequisiteSkillIds: ["acc-js"] }),
  lab("lab-cw-2", "castwise", "TEST CastWise: media library", 2, "CastWise second component", { skillIds: ["acc-js", "acc-react"], prerequisiteSkillIds: ["acc-react"], dependsOn: ["lab-cw-1"] }),
  lab("lab-cw-3", "castwise", "TEST CastWise: media library", 3, "CastWise third component (not published)", { readiness: "draft" }),
  lab("lab-wp-1", "company-1", "TEST Company 1: retail cart", 1, "Retail cart feature", { skillIds: ["acc-p1"], prerequisiteSkillIds: ["acc-p1"] }),
  lab("lab-wp-2", "company-1", "TEST Company 1: retail cart", 2, "Retail checkout feature", { skillIds: ["acc-p1"], prerequisiteSkillIds: ["acc-p1", "acc-js"], dependsOn: ["lab-wp-1"] }),
  lab("lab-gen-1", "general", "TEST engineering: utilities", 1, "Reusable utility", { skillIds: ["acc-js"] }),
  lab("lab-gen-2", "general", "TEST engineering: utilities", 2, "Engineering scenario", { skillIds: ["acc-p1", "acc-js"], dependsOn: ["lab-gen-1"] }),
];
const labKeys = labExercises.filter((l) => l.readiness !== "draft").map((l) => ({ exerciseId: l.id, hints: [`TEST hint 1 (concept) for ${l.id}.`, `TEST hint 2 (approach or pseudocode) for ${l.id}.`, "TEST hint 3 (partial skeleton):\n\n```js\nfunction f() {\n  // TODO\n}\n```"], solutionPath: `solutions/lab/${l.id}.md`, evaluationReferencePath: `references/lab/${l.id}.md`, criteria: ["TEST criterion: approach is coherent", "TEST criterion: testing and debugging explained", "TEST criterion: requirement change reasoned"] }));

const topics = [
  topic("acc-js-t1", "acc-js", 1, "Test topic one", { exerciseIds: ["acc-ex-1"] }),
  topic("acc-js-t2", "acc-js", 2, "Test topic two"),
  ...(release2 ? [topic("acc-js-t3", "acc-js", 3, "Test topic three (added in release 2)")] : []),
  topic("acc-react-t1", "acc-react", 1, "React test topic"),
  topic("acc-part-t1", "acc-partial", 1, "Partial: published"),
  topic("acc-part-t2", "acc-partial", 2, "Partial: still a draft", { readiness: "draft" }),
  // P1 skill (Job Readiness + Full Syllabus): all published
  topic("acc-p1-j1", "acc-p1", 1, "P1 Job Readiness topic one", { jobReadiness: true, exerciseIds: ["acc-p1-ex-jr"] }),
  topic("acc-p1-j2", "acc-p1", 2, "P1 Job Readiness topic two", { jobReadiness: true, exerciseIds: ["acc-p1-ex-mixed", "acc-p1-ex-flagged"] }),
  topic("acc-p1-x1", "acc-p1", 3, "P1 extended topic one", { exerciseIds: ["acc-p1-ex-mixed"] }),
  topic("acc-p1-x2", "acc-p1", 4, "P1 extended topic two", { exerciseIds: ["acc-p1-ex-flagged"] }),
  ...(release2 ? [topic("acc-p1-j3", "acc-p1", 5, "P1 Job Readiness topic three (release 2)", { jobReadiness: true }), topic("acc-p1-x3", "acc-p1", 6, "P1 extended topic three (release 2)")] : []),
  // P1 skill whose Job Readiness content is published but an EXTENDED topic is still a draft: can be activated, cannot reach Full Syllabus
  topic("acc-p1b-j1", "acc-p1b", 1, "P1b Job Readiness topic", { jobReadiness: true }),
  topic("acc-p1b-x1", "acc-p1b", 2, "P1b extended topic (draft)", { readiness: "draft" }),
  // P2 skill whose Job Readiness topic is still a draft: cannot be activated
  topic("acc-p2c-j1", "acc-p2c", 1, "P2c Job Readiness topic (draft)", { jobReadiness: true, readiness: "draft" }),
  topic("acc-p2c-x1", "acc-p2c", 2, "P2c extended topic"),
];

const catalog = {
  schemaVersion: 1,
  contentVersion: release2 ? "acceptance-2" : "acceptance-1",
  categories: [{ id: "acc", title: "Acceptance test skills", order: 0 }],
  skills: [
    skill("acc-js", "Test skill A", 1, { syllabusApproved: true }),
    skill("acc-react", "Test skill B (needs A first)", 2, { syllabusApproved: true, prerequisiteSkillIds: ["acc-js"] }),
    skill("acc-partial", "Test skill C (partly published)", 3, { syllabusApproved: true }),
    skill("acc-noapp", "Test skill D (syllabus not approved)", 4),
    skill("acc-p1", "Test skill E (P1: Job Readiness + full)", 5, { priority: "P1", syllabusApproved: true }),
    skill("acc-p1b", "Test skill F (P1: extended topic still a draft)", 6, { priority: "P1", syllabusApproved: true }),
    skill("acc-h", "Test skill H (P0, needs E)", 8, { syllabusApproved: true, prerequisiteSkillIds: ["acc-p1"] }),
    skill("acc-i", "Test skill I (P1, needs A)", 9, { priority: "P1", syllabusApproved: true, prerequisiteSkillIds: ["acc-js"] }),
    skill("acc-p2c", "Test skill G (P2: Job Readiness topic still a draft)", 7, { priority: "P2", syllabusApproved: true }),
  ],
  topics: [...topics, topic("acc-h-t1", "acc-h", 1, "H topic (P0, needs E)"), topic("acc-i-j1", "acc-i", 1, "I Job Readiness topic (P1, needs A)", { jobReadiness: true }), topic("acc-noapp-t1", "acc-noapp", 1, "Unapproved skill topic")],
  exercises: [
    { id: "acc-p1-ex-jr", skillId: "acc-p1", topicIds: ["acc-p1-j1"], type: "coding", difficulty: "easy", title: "E exercise: Job Readiness topic only (counts for Job Readiness)", prompt: "Return 2.", publicTestCases: [{ name: "c", input: "f()", expected: "2" }], deliverables: ["f.js"], estimatedMinutes: 5, mandatory: true, readiness: "published", fixture: false },
    { id: "acc-p1-ex-mixed", skillId: "acc-p1", topicIds: ["acc-p1-j2", "acc-p1-x1"], type: "coding", difficulty: "easy", title: "E exercise: mixed topics, not flagged (extended)", prompt: "Return 2.", publicTestCases: [{ name: "c", input: "f()", expected: "2" }], deliverables: ["f.js"], estimatedMinutes: 5, mandatory: true, readiness: "published", fixture: false },
    { id: "acc-p1-ex-flagged", skillId: "acc-p1", topicIds: ["acc-p1-j2", "acc-p1-x2"], type: "coding", difficulty: "easy", title: "E exercise: mixed topics, flagged Job Readiness", prompt: "Return 2.", publicTestCases: [{ name: "c", input: "f()", expected: "2" }], deliverables: ["f.js"], estimatedMinutes: 5, mandatory: true, readiness: "published", fixture: false, jobReadiness: true },
    { id: "acc-ex-1", skillId: "acc-js", topicIds: ["acc-js-t1"], type: "coding", difficulty: "easy", title: "Test exercise (mandatory)", prompt: "Write a function that returns 2.", publicTestCases: [{ name: "returns 2", input: "f()", expected: "2" }], deliverables: ["f.js"], estimatedMinutes: 5, mandatory: true, readiness: "published", fixture: false }],
  exerciseKeys: ["acc-ex-1", "acc-p1-ex-jr", "acc-p1-ex-mixed", "acc-p1-ex-flagged"].map((id) => ({ exerciseId: id, hints: ["Think about return.", "Use the return keyword.", "function f() { /* ... */ }"], solutionPath: `solutions/acc/${id}.md` })),
  externalAssessments: [
    assessment("acc-as-1", "acc-js", ["acc-js-t1"], "Topic one quiz (test link)"),
    assessment("acc-as-2", "acc-js", ["acc-js-t2"], "Topic two quiz, optional (test link)", { required: false }),
    assessment("acc-as-3", "acc-js", [], "Skill-level assessment (test link)"),
    assessment("acc-as-b", "acc-react", ["acc-react-t1"], "Skill B quiz (test link)"),
    assessment("acc-p1-as-j", "acc-p1", ["acc-p1-j1"], "P1 Job Readiness quiz (test link)"),
    assessment("acc-p1-as-x", "acc-p1", ["acc-p1-x1"], "P1 extended quiz (test link)"),
    assessment("acc-p1-as-skill-jr", "acc-p1", [], "P1 skill-level assessment, Job Readiness (test link)", { jobReadiness: true }),
    assessment("acc-p1-as-opt", "acc-p1", ["acc-p1-x1"], "P1 optional extended quiz (test link)", { required: false }),
    assessment("acc-p1-as-skill-ext", "acc-p1", [], "P1 skill-level assessment, extended (test link)"),
    ...(release2 ? [assessment("acc-as-new", "acc-js", ["acc-js-t2"], "New required assessment (release 2)")] : []),
  ],
  // Batch 4 acceptance tracks. TEST content only: nothing here is real experience, communication or interview material.
  labExercises,
  labExerciseKeys: labKeys,
  learningTracks: [
    { id: "acc-exp", kind: "experience", title: "TEST experience track", summary: "Test material for the experience and project learning flow.", order: 1, readiness: "published" },
    { id: "acc-com", kind: "communication", title: "TEST communication track", summary: "Test material for the behavioural and communication flow.", order: 2, readiness: "published" },
  ],
  trackUnits: [
    { id: "acc-exp-u1", trackId: "acc-exp", title: "TEST unit: project overview", order: 1, lessonPath: "lessons/tracks/acc-exp-u1.md", ownership: "professional", readiness: "published" },
    { id: "acc-exp-u2", trackId: "acc-exp", title: "TEST unit: a collaborative feature", order: 2, lessonPath: "lessons/tracks/acc-exp-u2.md", ownership: "collaborative", readiness: "published" },
    { id: "acc-com-u1", trackId: "acc-com", title: "TEST unit: self-introduction structure", order: 1, lessonPath: "lessons/tracks/acc-com-u1.md", ownership: "general", readiness: "published" },
  ],
  trackQuestions: [
    { id: "acc-exp-q1", trackId: "acc-exp", unitIds: ["acc-exp-u1", "acc-exp-u2"], title: "TEST question: describe the feature you worked on", prompt: "TEST: Describe the collaborative feature and what part you worked on.", ownership: "collaborative", readiness: "published" },
    { id: "acc-com-q1", trackId: "acc-com", unitIds: ["acc-com-u1"], title: "TEST question: introduce yourself", prompt: "TEST: Introduce yourself in four or five sentences.", ownership: "general", readiness: "published" },
  ],
  trackQuestionKeys: [
    { questionId: "acc-exp-q1", referencePath: "references/acc-exp-q1.md", keyPoints: ["TEST key point: the feature was built by a team", "TEST key point: state your own part only"], ownershipNote: "TEST: the work was collaborative; the learner may describe their own part but must not claim the whole feature." },
    { questionId: "acc-com-q1", referencePath: "references/acc-com-q1.md", keyPoints: ["TEST key point: name, role, a short highlight, a goal"] },
  ],
};

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
  fs.writeFileSync(path.join(out, rel), text);
};
write("catalog.json", JSON.stringify(catalog, null, 2) + "\n");
for (const t of catalog.topics.filter((x) => x.readiness === "published")) write(t.lessonPath, `# ${t.title}\n\nThis is TEST lesson text for manual acceptance. It is not curriculum content.\n\n## Example\n\n\`\`\`js\nconst x = 1;\nconsole.log(x);\n\`\`\`\n\n## Revision\n\n### Key concepts\n\nTEST key concepts for ${t.title}.\n\n### Important syntax\n\n\`\`\`js\nconst x = 1;\n\`\`\`\n\n### Common mistakes\n\n- TEST: reassigning a const.\n\n### Recall questions\n\n1. **Q:** TEST question one about ${t.title}?\n   **A:** TEST answer one.\n\n2. **Q:** TEST question two?\n   **A:** TEST answer two with \`code\`.\n\n3. **Q:** TEST question three?\n   **A:** TEST answer three.\n`);
for (const u of catalog.trackUnits) write(u.lessonPath, `# ${u.title}\n\nThis is TEST learning text for the Batch 4 manual acceptance. It is not real experience or communication material.\n\n## What this unit covers\n\n- TEST fact one.\n- TEST fact two.\n`);
for (const q of catalog.trackQuestionKeys) write(q.referencePath, `# Reference answer (TEST)\n\nThis is the TEST reference answer for ${q.questionId}. It is revealed only after an evaluation.\n`);
for (const k of labKeys) {
  write(k.solutionPath, `# Reference solution (TEST)\n\nThis is the TEST complete reference solution for ${k.exerciseId}. It unlocks only after all five checks.\n\n\`\`\`js\nfunction solution() {\n  return "TEST";\n}\n\`\`\`\n`);
  write(k.evaluationReferencePath, `# Evaluation reference (TEST)\n\nTEST: a good explanation covers the approach, internal workings, decisions, testing, debugging, the requirement change and trade-offs for ${k.exerciseId}.\n`);
}
for (const id of ["acc-ex-1", "acc-p1-ex-jr", "acc-p1-ex-mixed", "acc-p1-ex-flagged"]) write(`solutions/acc/${id}.md`, "# Solution\n\n```js\nfunction f() {\n  return 2;\n}\n```\n");
// This test directory is regenerated from scratch each time, so its own lock is rewritten with the same lock function the real release uses.
fs.rmSync(path.join(out, "release-lock.json"), { force: true });
const locked = writeLock(out);
if (!locked.ok) {
  console.error(locked.errors.join("\n"));
  process.exit(1);
}
console.log(`Wrote test catalog (${catalog.contentVersion}) to ${out}`);
