import { catalogSchema, type Catalog } from "./schema";

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  catalog?: Catalog;
}

function dupes(label: string, ids: string[], errors: string[]) {
  const seen = new Set<string>();
  for (const i of ids) {
    if (seen.has(i)) errors.push(`duplicate ${label} id: ${i}`);
    seen.add(i);
  }
}

// Finds a cycle in a dependency graph; returns the ids on it, or null.
function findCycle(edges: Map<string, string[]>): string[] | null {
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (n: string): string[] | null => {
    if (state.get(n) === 2) return null;
    if (state.get(n) === 1) return [...stack.slice(stack.indexOf(n)), n];
    state.set(n, 1);
    stack.push(n);
    for (const m of edges.get(n) ?? []) {
      if (!edges.has(m)) continue; // dangling refs are reported separately
      const c = visit(m);
      if (c) return c;
    }
    stack.pop();
    state.set(n, 2);
    return null;
  };
  for (const n of edges.keys()) {
    const c = visit(n);
    if (c) return c;
  }
  return null;
}

// Validates a catalog release before startup/import. Never mutates; returns every problem found with actionable messages.
export function validateCatalog(input: unknown): ValidationResult {
  const parsed = catalogSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  }
  const c = parsed.data;
  const errors: string[] = [];

  dupes("category", c.categories.map((x) => x.id), errors);
  dupes("skill", c.skills.map((x) => x.id), errors);
  dupes("module", c.modules.map((x) => x.id), errors);
  dupes("topic", c.topics.map((x) => x.id), errors);
  dupes("subtopic", c.subtopics.map((x) => x.id), errors);
  dupes("exercise", c.exercises.map((x) => x.id), errors);
  dupes("question", c.questions.map((x) => x.id), errors);
  dupes("blueprint", c.blueprints.map((x) => x.id), errors);
  dupes("rubric", c.rubrics.map((x) => x.id), errors);
  dupes("external assessment", c.externalAssessments.map((x) => x.id), errors);

  const set = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
  const categories = set(c.categories), skills = set(c.skills), modules = set(c.modules), topics = set(c.topics);
  const exercises = set(c.exercises), questions = set(c.questions), blueprints = set(c.blueprints), rubrics = set(c.rubrics);
  const need = (ok: boolean, msg: string) => ok || errors.push(msg);

  for (const s of c.skills) {
    need(categories.has(s.categoryId), `skill ${s.id}: unknown categoryId ${s.categoryId}`);
    for (const p of s.prerequisiteSkillIds) need(skills.has(p), `skill ${s.id}: unknown prerequisite ${p}`);
    need(!s.prerequisiteSkillIds.includes(s.id), `skill ${s.id}: lists itself as a prerequisite`);
  }
  // Learning sequence: orders are unique and every prerequisite comes earlier.
  const orderOf = new Map(c.skills.map((s) => [s.id, s.order]));
  dupes("skill order", c.skills.map((s) => String(s.order)), errors);
  for (const s of c.skills) {
    for (const p of s.prerequisiteSkillIds) {
      const po = orderOf.get(p);
      if (po !== undefined && po >= s.order) errors.push(`skill ${s.id}: prerequisite ${p} is not earlier in the learning sequence`);
    }
  }
  const skillCycle = findCycle(new Map(c.skills.map((s) => [s.id, s.prerequisiteSkillIds])));
  if (skillCycle) errors.push(`skill dependency cycle: ${skillCycle.join(" -> ")}`);

  const topicSkill = new Map(c.topics.map((t) => [t.id, t.skillId]));
  const moduleSkill = new Map(c.modules.map((m) => [m.id, m.skillId]));
  for (const m of c.modules) need(skills.has(m.skillId), `module ${m.id}: unknown skillId ${m.skillId}`);
  for (const t of c.topics) {
    need(skills.has(t.skillId), `topic ${t.id}: unknown skillId ${t.skillId}`);
    if (t.moduleId) need(modules.has(t.moduleId), `topic ${t.id}: unknown moduleId ${t.moduleId}`);
    if (t.moduleId && modules.has(t.moduleId)) need(moduleSkill.get(t.moduleId) === t.skillId, `topic ${t.id}: module ${t.moduleId} belongs to a different skill`);
    for (const p of t.prerequisiteTopicIds) need(topics.has(p), `topic ${t.id}: unknown prerequisite ${p}`);
    for (const e of t.exerciseIds) need(exercises.has(e), `topic ${t.id}: unknown exercise ${e}`);
    if (t.assessmentBlueprintId) need(blueprints.has(t.assessmentBlueprintId), `topic ${t.id}: unknown assessmentBlueprintId ${t.assessmentBlueprintId}`);

    const skill = c.skills.find((s) => s.id === t.skillId);
    if (t.fixture) {
      // Fixture isolation: a pipeline fixture carries no assessment, exercise or syllabus weight.
      need(t.importance === "optional", `topic ${t.id}: a fixture must have importance optional`);
      need(!t.assessmentBlueprintId, `topic ${t.id}: a fixture must not have an assessmentBlueprintId`);
    } else if (t.readiness !== "draft") {
      // Real validated/published content keeps every mandatory field of the content contract.
      need(t.estimatedLearningMinutes !== undefined && t.estimatedPracticeMinutes !== undefined, `topic ${t.id}: ${t.readiness} topics need estimatedLearningMinutes and estimatedPracticeMinutes`);
      need(!!skill && skill.estimatedLearningMinutes !== undefined && skill.estimatedPracticeMinutes !== undefined && skill.estimatedAssessmentMinutes !== undefined, `topic ${t.id}: skill ${t.skillId} needs its three effort estimates before it has ${t.readiness} topics`);
    }
  }
  const fixtureTopics = new Set(c.topics.filter((t) => t.fixture).map((t) => t.id));
  for (const t of c.topics) {
    if (t.fixture) continue;
    for (const p of t.prerequisiteTopicIds) need(!fixtureTopics.has(p), `topic ${t.id}: prerequisite ${p} is a fixture`);
  }
  // Study order inside a skill: unique, and same-skill prerequisites come earlier. Fixtures are exempt from ordering.
  const topicOrder = new Map(c.topics.map((t) => [t.id, t.order]));
  for (const s of c.skills) {
    dupes(`topic order in skill ${s.id}`, realTopics(c).filter((t) => t.skillId === s.id).map((t) => String(t.order)), errors);
    dupes(`module order in skill ${s.id}`, c.modules.filter((m) => m.skillId === s.id).map((m) => String(m.order)), errors);
  }
  for (const t of realTopics(c)) {
    for (const p of t.prerequisiteTopicIds) {
      const po = topicOrder.get(p);
      if (topicSkill.get(p) === t.skillId && po !== undefined && po >= t.order) errors.push(`topic ${t.id}: prerequisite ${p} is not earlier in the study order`);
    }
  }
  dupes("topic lessonPath", c.topics.map((t) => t.lessonPath), errors);
  const topicCycle = findCycle(new Map(c.topics.map((t) => [t.id, t.prerequisiteTopicIds])));
  if (topicCycle) errors.push(`topic dependency cycle: ${topicCycle.join(" -> ")}`);

  for (const s of c.subtopics) {
    need(topics.has(s.topicId), `subtopic ${s.id}: unknown topicId ${s.topicId}`);
    for (const e of s.exerciseIds) need(exercises.has(e), `subtopic ${s.id}: unknown exercise ${e}`);
  }

  const keyed = new Set(c.exerciseKeys.map((k) => k.exerciseId));
  for (const e of c.exercises) {
    need(skills.has(e.skillId), `exercise ${e.id}: unknown skillId ${e.skillId}`);
    for (const t of e.topicIds) need(topics.has(t), `exercise ${e.id}: unknown topic ${t}`);
    for (const t of e.topicIds) need(e.fixture ? fixtureTopics.has(t) : !fixtureTopics.has(t), `exercise ${e.id}: ${e.fixture ? "a fixture exercise may only belong to fixture topics" : "a real exercise cannot belong to the fixture topic"} (${t})`);
    if (e.rubricId) need(rubrics.has(e.rubricId), `exercise ${e.id}: unknown rubricId ${e.rubricId}`);
    need(keyed.has(e.id), `exercise ${e.id}: missing private key record (hints/solution)`);
    for (const t of e.topicIds) if (topicSkill.has(t)) need(topicSkill.get(t) === e.skillId, `exercise ${e.id}: topic ${t} belongs to a different skill`);
  }
  for (const k of c.exerciseKeys) need(exercises.has(k.exerciseId), `exerciseKey: unknown exercise ${k.exerciseId}`);

  // Exercise association is symmetric, and validated/published exercises carry the full Job Readiness content.
  const exerciseById = new Map(c.exercises.map((e) => [e.id, e]));
  const keyByExercise = new Map(c.exerciseKeys.map((k) => [k.exerciseId, k]));
  const topicById = new Map(c.topics.map((t) => [t.id, t]));
  for (const e of c.exercises) {
    for (const tid of e.topicIds) {
      const topic = topicById.get(tid);
      if (topic) need(topic.exerciseIds.includes(e.id), `exercise ${e.id}: topic ${tid} does not list it in exerciseIds`);
    }
    if (e.readiness === "draft") continue;
    const k = keyByExercise.get(e.id);
    if (k) {
      need(k.hints.length === 3, `exercise ${e.id}: ${e.readiness} exercises need exactly three hints (found ${k.hints.length})`);
      need(k.solutionPath.startsWith("solutions/") && k.solutionPath.endsWith(".md"), `exercise ${e.id}: solutionPath must be solutions/**/*.md`);
    }
    if (e.type === "coding" || e.type === "debugging") {
      need(e.publicTestCases.length >= 1 && e.publicTestCases.every((tc) => tc.expected.trim() !== ""), `exercise ${e.id}: ${e.type} exercises need at least one public test case with an expected output`);
    }
    if (e.type === "prediction") need(e.publicTestCases.length === 0, `exercise ${e.id}: a prediction exercise must not publish expected outputs (answers belong in the solution)`);
  }
  for (const t of c.topics) {
    for (const eid of t.exerciseIds) {
      const e = exerciseById.get(eid);
      if (!e) continue;
      need(e.topicIds.includes(t.id), `topic ${t.id}: exercise ${eid} does not list it in topicIds`);
      need(t.fixture === e.fixture, `topic ${t.id}: exercise ${eid} must be a ${t.fixture ? "fixture" : "real"} exercise`);
    }
  }

  const answered = new Set(c.questionKeys.map((k) => k.questionId));
  const keyOf = new Map(c.questionKeys.map((k) => [k.questionId, k]));
  const objective = new Set(["single-choice", "multiple-choice", "output-prediction"]);
  for (const q of c.questions) {
    for (const t of q.topicIds) need(topics.has(t), `question ${q.id}: unknown topic ${t}`);
    for (const t of q.topicIds) need(!fixtureTopics.has(t), `question ${q.id}: topic ${t} is a fixture`);
    need(answered.has(q.id), `question ${q.id}: missing private answer record`);
    if (q.rubricId) need(rubrics.has(q.rubricId), `question ${q.id}: unknown rubricId ${q.rubricId}`);
    if (!objective.has(q.format)) need(!!q.rubricId || !!keyOf.get(q.id)?.referenceAnswer, `question ${q.id}: subjective format ${q.format} needs a rubricId or a referenceAnswer on its key`);
    if (q.format === "single-choice" || q.format === "multiple-choice") need((q.options?.length ?? 0) >= 2, `question ${q.id}: needs at least 2 options`);
  }
  for (const k of c.questionKeys) {
    const q = c.questions.find((x) => x.id === k.questionId);
    need(!!q, `questionKey: unknown question ${k.questionId}`);
    if (q?.options && k.correctOptionIds) {
      const opts = new Set(q.options.map((o) => o.id));
      for (const o of k.correctOptionIds) need(opts.has(o), `questionKey ${k.questionId}: correct option ${o} not among options`);
    }
    if (q && objective.has(q.format)) need(!!k.correctOptionIds?.length || !!k.acceptedAnswers?.length, `questionKey ${k.questionId}: objective question has no answer`);
  }

  for (const b of c.blueprints) {
    for (const t of b.eligibleTopicIds) need(topics.has(t), `blueprint ${b.id}: unknown topic ${t}`);
    for (const t of b.eligibleTopicIds) need(!fixtureTopics.has(t), `blueprint ${b.id}: topic ${t} is a fixture and cannot be assessment-eligible`);
    const weights = b.sections.reduce((a, s) => a + s.weight, 0);
    need(Math.abs(weights - 100) < 1e-9, `blueprint ${b.id}: section weights sum to ${weights}, expected 100`);
  }
  for (const r of c.rubrics) {
    const w = r.criteria.reduce((a, x) => a + x.weight, 0);
    need(Math.abs(w - 100) < 1e-9, `rubric ${r.id}: criterion weights sum to ${w}, expected 100`);
    dupes(`rubric ${r.id} criterion`, r.criteria.map((x) => x.id), errors);
  }

  // External assessments (Phase 4): safe https links only, real parents, fixture isolation.
  for (const a of c.externalAssessments) {
    need(skills.has(a.skillId), `assessment ${a.id}: unknown skillId ${a.skillId}`);
    for (const t of a.topicIds) {
      need(topics.has(t), `assessment ${a.id}: unknown topic ${t}`);
      if (topicSkill.has(t)) need(topicSkill.get(t) === a.skillId, `assessment ${a.id}: topic ${t} belongs to a different skill`);
      need(a.fixture ? fixtureTopics.has(t) : !fixtureTopics.has(t), `assessment ${a.id}: ${a.fixture ? "a fixture assessment may only belong to fixture topics" : "a real assessment must not belong to a fixture topic"} (${t})`);
    }
    let url: URL | null = null;
    try {
      url = new URL(a.url);
    } catch {
      url = null;
    }
    need(!!url && url.protocol === "https:" && !url.username && !url.password && url.hostname.includes("."), `assessment ${a.id}: the link must be a plain https URL with a real host and no credentials`);
  }
  // Learning tracks (R4 experience, R5 communication): real parents, same-track references, fixture isolation, ownership safeguards.
  dupes("learning track", c.learningTracks.map((x) => x.id), errors);
  dupes("track unit", c.trackUnits.map((x) => x.id), errors);
  dupes("track question", c.trackQuestions.map((x) => x.id), errors);
  const tracks = new Map(c.learningTracks.map((t) => [t.id, t]));
  const units = new Map(c.trackUnits.map((u) => [u.id, u]));
  const keyByQuestion = new Map(c.trackQuestionKeys.map((k) => [k.questionId, k]));
  dupes("track question key", c.trackQuestionKeys.map((k) => k.questionId), errors);
  for (const u of c.trackUnits) {
    const t = tracks.get(u.trackId);
    need(!!t, `track unit ${u.id}: unknown track ${u.trackId}`);
    if (t) {
      need(u.fixture === t.fixture, `track unit ${u.id}: a unit must be a ${t.fixture ? "fixture" : "real"} unit like its track`);
      if (u.readiness === "published") need(t.readiness === "published", `track unit ${u.id}: its track ${t.id} is not published`);
    }
  }
  for (const q of c.trackQuestions) {
    const t = tracks.get(q.trackId);
    need(!!t, `track question ${q.id}: unknown track ${q.trackId}`);
    for (const uid of q.unitIds) {
      const u = units.get(uid);
      need(!!u, `track question ${q.id}: unknown unit ${uid}`);
      if (u) {
        need(u.trackId === q.trackId, `track question ${q.id}: unit ${uid} belongs to another track`);
        if (q.readiness === "published") need(u.readiness === "published", `track question ${q.id}: unit ${uid} is not published`);
      }
    }
    if (t) {
      need(q.fixture === t.fixture, `track question ${q.id}: a question must be a ${t.fixture ? "fixture" : "real"} question like its track`);
      if (q.readiness === "published") need(t.readiness === "published", `track question ${q.id}: its track ${t.id} is not published`);
      // Experience answers must say whose work it was, so an answer can never claim ownership the learner does not have.
      if (t.kind === "experience" && q.readiness !== "draft") need(q.ownership !== "general", `track question ${q.id}: an experience question must state its ownership (professional, collaborative, ai_assisted or independent_rebuild)`);
    }
    if (q.readiness !== "draft") {
      const k = keyByQuestion.get(q.id);
      need(!!k, `track question ${q.id}: a ${q.readiness} question needs its key record (hidden reference answer)`);
      if (k && t?.kind === "experience") need(!!k.ownershipNote, `track question ${q.id}: an experience question key needs an ownershipNote`);
    }
  }
  for (const k of c.trackQuestionKeys) need(c.trackQuestions.some((q) => q.id === k.questionId), `track question key: unknown question ${k.questionId}`);

  // Lab exercises (R6): real parents, no dependency cycles, complete authored structure before validation or publication.
  dupes("lab exercise", c.labExercises.map((x) => x.id), errors);
  dupes("lab exercise key", c.labExerciseKeys.map((k) => k.exerciseId), errors);
  const labs = new Map(c.labExercises.map((l) => [l.id, l]));
  const labKeys = new Map(c.labExerciseKeys.map((k) => [k.exerciseId, k]));
  const labEdges = new Map<string, string[]>();
  for (const l of c.labExercises) {
    for (const sid of [...l.skillIds, ...l.prerequisiteSkillIds]) need(skills.has(sid), `lab exercise ${l.id}: unknown skill ${sid}`);
    for (const d of l.dependsOn) {
      need(labs.has(d), `lab exercise ${l.id}: unknown dependency ${d}`);
      need(d !== l.id, `lab exercise ${l.id}: cannot depend on itself`);
      const dep = labs.get(d);
      if (dep) need(dep.fixture === l.fixture, `lab exercise ${l.id}: a ${l.fixture ? "fixture" : "real"} exercise cannot depend on a ${dep.fixture ? "fixture" : "real"} exercise (${d})`);
    }
    labEdges.set(l.id, l.dependsOn);
    // Company 2 (experience-only learning) never has a practical rebuild.
    need(!/company-2/i.test(`${l.project} ${l.title} ${l.objective}`), `lab exercise ${l.id}: company-2 has no practical rebuild (experience learning only)`);
    if (l.readiness !== "draft") {
      for (const kind of ["positive", "negative", "edge"] as const) need(l.testScenarios.some((t) => t.kind === kind), `lab exercise ${l.id}: a ${l.readiness} exercise needs at least one ${kind} test scenario`);
      const k = labKeys.get(l.id);
      need(!!k, `lab exercise ${l.id}: a ${l.readiness} exercise needs its key record (hints, reference, solution)`);
      if (k) {
        need(k.hints.length === 3, `lab exercise ${l.id}: exactly three hints are required, got ${k.hints.length}`);
        need(k.criteria.length >= 1, `lab exercise ${l.id}: the evaluation criteria are required`);
      }
    }
    if (l.readiness === "published") for (const d of l.dependsOn) need(labs.get(d)?.readiness === "published", `lab exercise ${l.id}: dependency ${d} is not published`);
  }
  for (const k of c.labExerciseKeys) need(labs.has(k.exerciseId), `lab exercise key: unknown exercise ${k.exerciseId}`);
  const labCycle = findCycle(labEdges);
  need(!labCycle, `lab exercise dependency cycle: ${labCycle?.join(" -> ")}`);

  for (const s of c.skills) {
    if (s.syllabusApproved) {
      need(realTopics(c).some((t) => t.skillId === s.id), `skill ${s.id}: syllabusApproved needs the registered syllabus topics`);
      // P1/P2 skills progress through a Job Readiness milestone: at least one topic must be recommended for immediate JR.
      if (s.priority !== "P0") need(realTopics(c).some((t) => t.skillId === s.id && t.jobReadiness), `skill ${s.id}: a ${s.priority} skill with an approved syllabus needs at least one topic flagged jobReadiness`);
    }
  }

  for (const s of c.skills) {
    const own = realTopics(c).filter((t) => t.skillId === s.id);
    if (own.length) need(own.some((t) => t.importance === "essential"), `skill ${s.id}: has topics but none essential`);
  }
  void questions;

  return errors.length ? { ok: false, errors } : { ok: true, errors, catalog: c };
}

// The only way later rollups, completion, assessment eligibility, mastery and proficiency read topics: fixtures never count.
export const realTopics = (c: Pick<Catalog, "topics">) => c.topics.filter((t) => !t.fixture);

// The only shape ever sent to the client: no private keys, hidden tests or solutions.
export function publicExercise(c: Catalog, exerciseId: string) {
  const e = c.exercises.find((x) => x.id === exerciseId);
  return e ? { ...e } : null; // exerciseKeys / questionKeys are separate arrays and are never included
}
