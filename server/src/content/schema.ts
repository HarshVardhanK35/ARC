import { z } from "zod";

// ARC content contract. schemaVersion 1. Learner-visible content and private keys/solutions are separate records,
// so the client can only ever be sent the public projection. See docs/CONTENT_CONTRACT.md.
export const SCHEMA_VERSION = 1;

const id = z.string().regex(/^[a-z0-9]+(?:[-.][a-z0-9]+)*$/, "ids are lowercase letters, digits, '-' or '.'").max(80);
const minutes = z.number().int().min(0).max(100_000);
const order = z.number().int().min(0);

export const priority = z.enum(["P0", "P1", "P2"]);
export const proficiency = z.enum(["fundamental", "intermediate", "advanced"]);
export const importance = z.enum(["essential", "important", "optional"]);
// Content readiness is separate from learner progress. Only "published" topics are served to the learner.
export const readiness = z.enum(["draft", "validated", "published"]);
export const exerciseType = z.enum(["coding", "debugging", "dsa", "machine-coding", "lld", "hld", "frontend-system-design", "resume-preparation", "prediction"]); // "prediction" covers prediction and diagram answers
export const difficulty = z.enum(["easy", "medium", "hard"]);
export const assessmentType = z.enum(["topic", "skill", "revision", "mock-interview"]);
export const questionFormat = z.enum(["single-choice", "multiple-choice", "output-prediction", "written", "coding", "debugging", "scenario", "practical"]);
// Lesson and rubric files live under content/ and are referenced by relative path, never absolute or parent-relative.
const contentPath = z.string().regex(/^(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]+\.(md|json)$/, "relative content path");

export const categorySchema = z.object({ id, title: z.string().min(1), order });

export const skillSchema = z.object({
  id,
  categoryId: id,
  title: z.string().min(1),
  priority,
  targetProficiency: proficiency,
  prerequisiteSkillIds: z.array(id),
  order,
  // Optional: the approved registry has no effort estimates and none are invented. validate.ts requires them once a skill has real validated/published content.
  estimatedLearningMinutes: minutes.optional(),
  estimatedPracticeMinutes: minutes.optional(),
  estimatedAssessmentMinutes: minutes.optional(),
  estimatedRevisionMinutes: minutes.optional(),
  // Display-only, verbatim "minimum module coverage" from the approved registry. Not a syllabus and never used to derive topics.
  outline: z.array(z.string().min(1)).default([]),
  // Phase 4: true only when the skill's FULL approved Job Readiness syllabus is registered as topics. Optional (no default) so releases that never set it keep their digest.
  syllabusApproved: z.boolean().optional(),
});

export const moduleSchema = z.object({ id, skillId: id, title: z.string().min(1), order });

export const topicSchema = z.object({
  id,
  skillId: id,
  moduleId: id.optional(),
  title: z.string().min(1),
  importance,
  prerequisiteTopicIds: z.array(id),
  order,
  // Estimates and blueprint are optional only for drafts and fixtures; validate.ts enforces them for real validated/published topics.
  estimatedLearningMinutes: minutes.optional(),
  estimatedPracticeMinutes: minutes.optional(),
  estimatedAssessmentMinutes: minutes.optional(), // knowledge check
  estimatedRevisionMinutes: minutes.optional(),
  lessonPath: contentPath,
  exerciseIds: z.array(id),
  // Phase 4 (priority model): for P1/P2 skills a topic flagged true is recommended for immediate Job Readiness (JR); the rest is extended learning.
  // Ignored for P0 skills (everything required is needed). Optional with no default so existing digests are unchanged.
  jobReadiness: z.boolean().optional(),
  assessmentBlueprintId: id.optional(),
  readiness: readiness.default("draft"),
  // A fixture exercises the pipeline only. It never counts toward completion, assessment eligibility, mastery, proficiency or skill availability.
  fixture: z.boolean().default(false),
});

export const subtopicSchema = z.object({
  id,
  topicId: id,
  title: z.string().min(1),
  order,
  lessonPath: contentPath,
  estimatedLearningMinutes: minutes,
  exerciseIds: z.array(id),
});

// Public exercise: everything the learner may see before eligible review.
export const exerciseSchema = z.object({
  id,
  skillId: id,
  topicIds: z.array(id).min(1),
  type: exerciseType,
  difficulty,
  title: z.string().min(1),
  prompt: z.string().min(1),
  starterCode: z.string().optional(),
  publicTestCases: z.array(z.object({ name: z.string().min(1), input: z.string(), expected: z.string() })),
  deliverables: z.array(z.string().min(1)).min(1),
  estimatedMinutes: minutes,
  mandatory: z.boolean(),
  // Optional: Job Readiness exercises are self-attested, not rubric-graded. If present it must exist.
  rubricId: id.optional(),
  // Only "published" exercises are served. A fixture exercises the pipeline only and never counts toward progress.
  readiness: readiness.default("draft"),
  fixture: z.boolean().default(false),
  // Optional override of the derived JR membership (default: JR when every linked topic is a JR topic).
  jobReadiness: z.boolean().optional(),
});

// Private companion record: server-side only. Hints are progressive (first = lightest) and gated by 20 independent minutes.
export const exerciseKeySchema = z.object({
  exerciseId: id,
  hints: z.array(z.string().min(1)),
  solutionPath: contentPath,
  hiddenTestCases: z.array(z.object({ name: z.string().min(1), input: z.string(), expected: z.string() })).default([]),
});

export const questionSchema = z.object({
  id,
  topicIds: z.array(id).min(1),
  format: questionFormat,
  difficulty,
  prompt: z.string().min(1),
  options: z.array(z.object({ id, text: z.string().min(1) })).optional(),
  points: z.number().positive(),
  rubricId: id.optional(),
  version: z.number().int().min(1),
});

// Private: answers and explanations, server-side only. Objective formats need an answer key; subjective ones need a rubricId on the question.
export const questionKeySchema = z.object({
  questionId: id,
  correctOptionIds: z.array(id).optional(),
  acceptedAnswers: z.array(z.string()).optional(),
  explanation: z.string().min(1),
  // The reference answer a written explanation is judged against (Job Readiness). A subjective question needs a rubricId or this.
  referenceAnswer: z.string().min(1).optional(),
});

export const blueprintSchema = z.object({
  id,
  type: assessmentType,
  eligibleTopicIds: z.array(id).min(1),
  sections: z.array(z.object({ format: questionFormat, count: z.number().int().min(1), weight: z.number().positive() })).min(1),
  durationMinutes: z.number().int().min(1).optional(), // absent = untimed
  requiredPracticalCriteria: z.array(z.string().min(1)),
  passThresholdPercent: z.number().min(0).max(100).optional(), // absent = no pass mark (Job Readiness)
});

export const rubricSchema = z.object({
  id,
  version: z.number().int().min(1),
  criteria: z
    .array(
      z.object({
        id,
        name: z.string().min(1),
        weight: z.number().positive(),
        evidence: z.string().min(1),
        anchors: z.array(z.object({ score: z.number().min(0), description: z.string().min(1) })).min(2),
        critical: z.boolean().default(false),
      })
    )
    .min(1),
});

// Phase 4: curated third-party assessment. ARC only links to it and records a self-attested completion; nothing is graded or verified.
export const externalAssessmentSchema = z.object({
  id,
  skillId: id,
  topicIds: z.array(id).default([]), // empty = skill-level assessment
  title: z.string().min(1).max(200),
  provider: z.string().min(1).max(100),
  url: z.string().url().max(500),
  required: z.boolean().default(false),
  readiness: readiness.default("draft"),
  fixture: z.boolean().default(false),
  // Default: JR when it has topics and every topic is a JR topic; a skill-level assessment is JR only when flagged true.
  jobReadiness: z.boolean().optional(),
  notes: z.string().max(500).optional(),
});

// Phase 4 Batch 4: learning tracks outside the 49-skill registry. "experience" (R4: professional experience and project learning) and
// "communication" (R5). Units are factual learning Markdown (no ready-made answers); questions are authored; reference answers live
// in private files and are revealed only after a successful evaluation. ownership keeps professional work, collaboration,
// AI-assisted work and independent rebuilds strictly apart.
const ownership = z.enum(["professional", "collaborative", "ai_assisted", "independent_rebuild", "general"]);
const referencePath = z.string().regex(/^references\/(?!.*\.\.)[A-Za-z0-9._/-]+\.md$/, "references/**/*.md path");
export const learningTrackSchema = z.object({
  id,
  kind: z.enum(["experience", "communication"]),
  title: z.string().min(1).max(120),
  summary: z.string().max(500).optional(),
  order: z.number().int().min(1),
  readiness: readiness.default("draft"),
  fixture: z.boolean().default(false),
});
export const trackUnitSchema = z.object({
  id,
  trackId: id,
  title: z.string().min(1).max(200),
  order: z.number().int().min(1),
  lessonPath: contentPath,
  ownership: ownership.default("general"),
  readiness: readiness.default("draft"),
  fixture: z.boolean().default(false),
});
export const trackQuestionSchema = z.object({
  id,
  trackId: id,
  unitIds: z.array(id).min(1), // the associated learning that unlocks written-answer evaluation
  title: z.string().min(1).max(200),
  prompt: z.string().min(1).max(2000),
  ownership: ownership.default("general"),
  readiness: readiness.default("draft"),
  fixture: z.boolean().default(false),
});
// Private companion record: the hidden reference answer, key points and what the learner may truthfully claim.
export const trackQuestionKeySchema = z.object({
  questionId: id,
  referencePath,
  keyPoints: z.array(z.string().min(1).max(300)).max(12).default([]),
  ownershipNote: z.string().min(1).max(600).optional(),
});

// Phase 4 Batch 5: Independent Rebuild Lab (R6). Instructions only: no implementation is given upfront. The private companion record holds
// the three hints, the evaluation reference and criteria, and the complete reference solution. Company 2 (experience-only learning) is never a Lab category.
function labPath(prefix: string) {
  return z.string().regex(new RegExp("^" + prefix + "/(?!.*\\.\\.)[A-Za-z0-9._/-]+\\.md$"), prefix + "/**/*.md path");
}
export const labExerciseSchema = z.object({
  id,
  category: z.enum(["castwise", "company-1", "general"]),
  project: z.string().min(1).max(100), // project or feature grouping inside the category
  order: z.number().int().min(1), // logical sequence inside the project
  title: z.string().min(1).max(200),
  objective: z.string().min(1).max(2000),
  difficulty,
  estimatedMinutes: z.number().int().min(1).max(100000),
  skillIds: z.array(id).default([]), // associated curriculum skills
  prerequisiteSkillIds: z.array(id).default([]), // warnings only, never access restrictions
  dependsOn: z.array(id).default([]), // earlier Lab exercises recommended first (warnings only)
  requirements: z.string().min(1).max(8000),
  constraints: z.array(z.string().min(1).max(500)).default([]),
  expectedBehaviour: z.string().min(1).max(4000),
  testScenarios: z.array(z.object({ kind: z.enum(["positive", "negative", "edge"]), name: z.string().min(1).max(200), description: z.string().min(1).max(1000), expected: z.string().min(1).max(1000) })).default([]),
  debuggingGuidance: z.string().min(1).max(6000),
  requirementChange: z.string().min(1).max(3000),
  explanationInstructions: z.string().min(1).max(3000),
  readiness: readiness.default("draft"),
  fixture: z.boolean().default(false),
});
export const labExerciseKeySchema = z.object({
  exerciseId: id,
  hints: z.array(z.string().min(1).max(4000)),
  solutionPath: labPath("solutions"),
  evaluationReferencePath: labPath("references"),
  criteria: z.array(z.string().min(1).max(400)).max(12).default([]),
});

// Display names of the Lab categories come from the (private) content, so real employer names never need to appear in source code.
export const labCategoryLabelsSchema = z.object({ castwise: z.string().min(1).max(80).optional(), "company-1": z.string().min(1).max(80).optional(), general: z.string().min(1).max(80).optional() }).strict();

export const catalogSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  contentVersion: z.string().min(1),
  categories: z.array(categorySchema),
  skills: z.array(skillSchema),
  modules: z.array(moduleSchema).default([]),
  topics: z.array(topicSchema).default([]),
  subtopics: z.array(subtopicSchema).default([]),
  exercises: z.array(exerciseSchema).default([]),
  exerciseKeys: z.array(exerciseKeySchema).default([]),
  questions: z.array(questionSchema).default([]),
  questionKeys: z.array(questionKeySchema).default([]),
  blueprints: z.array(blueprintSchema).default([]),
  rubrics: z.array(rubricSchema).default([]),
  externalAssessments: z.array(externalAssessmentSchema).default([]),
  learningTracks: z.array(learningTrackSchema).default([]),
  trackUnits: z.array(trackUnitSchema).default([]),
  trackQuestions: z.array(trackQuestionSchema).default([]),
  trackQuestionKeys: z.array(trackQuestionKeySchema).default([]),
  labExercises: z.array(labExerciseSchema).default([]),
  labExerciseKeys: z.array(labExerciseKeySchema).default([]),
  labCategoryLabels: labCategoryLabelsSchema.default({}),
});

export type Catalog = z.infer<typeof catalogSchema>;
