import type { AppConfig } from "../config/env";
import type { Snapshot } from "../content/loader";
import type { ModelService } from "../ai/models";
import type { AiClient } from "../ai/types";
import { MAX_EXPLANATION_CHARS, labEvaluationMessages, labEvaluationSystem, parseLabEvaluation } from "../ai/lab";
import { LabProgress, type LabProgressLean } from "../models/LabProgress";
import { TrackSubmission, type TrackSubmissionLean } from "../models/TrackSubmission";
import { ProgressError, loadLearner, type Learner } from "../progress/service";
import { runEvaluation } from "../tracks/evaluate";

// R6 Independent Rebuild Lab. Every published exercise is open from day one: prerequisites and dependencies only produce warnings. The
// learner works in an external editor; ARC never receives, runs or reviews code. Lab state is independent of curriculum progress, milestones,
// revisions, the daily plan and interview eligibility: nothing in this file writes to any of them.
export const CATEGORIES = ["castwise", "company-1", "general"] as const;
// Neutral defaults; the real display names come from the content (catalog.labCategoryLabels).
export const DEFAULT_CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = { castwise: "CastWise rebuilds", "company-1": "Company 1 rebuilds", general: "General engineering" };
const labelOf = (s: Snapshot, c: (typeof CATEGORIES)[number]) => s.catalog.labCategoryLabels?.[c] ?? DEFAULT_CATEGORY_LABEL[c];
const CHECKS = ["independent", "testing", "debugging", "requirementChange"] as const;
type Check = (typeof CHECKS)[number];
export const CHECK_LABEL: Record<Check | "explanation", string> = {
  independent: "I implemented this independently in my own editor",
  testing: "I tested positive, negative and edge cases",
  debugging: "I diagnosed and fixed problems independently",
  requirementChange: "I implemented the small requirement change",
  explanation: "My written explanation was evaluated",
};
const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const isDuplicate = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: number }).code === 11000;
const key = (id: string) => `lab:${id}`;

type Ex = Snapshot["catalog"]["labExercises"][number];
const publishedList = (s: Snapshot): Ex[] => {
  const order = new Map<string, number>();
  for (const l of s.catalog.labExercises) if (!order.has(`${l.category}|${l.project}`)) order.set(`${l.category}|${l.project}`, order.size);
  return s.catalog.labExercises
    .filter((l) => l.readiness === "published" && s.privateLab.has(l.id))
    .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || (order.get(`${a.category}|${a.project}`) ?? 0) - (order.get(`${b.category}|${b.project}`) ?? 0) || a.order - b.order);
};
function findPublished(s: Snapshot, id: string): Ex {
  const e = publishedList(s).find((x) => x.id === id);
  if (!e) throw new ProgressError(404, "not_found", "Exercise not found");
  return e;
}

const stateOf = (p: LabProgressLean | undefined) => ({
  status: (p ? p.status : "not_started") as "not_started" | "in_progress" | "completed",
  checks: { independent: !!p?.independent, testing: !!p?.testing, debugging: !!p?.debugging, requirementChange: !!p?.requirementChange, explanation: !!p?.explanationEvaluated },
  hintsUnlocked: p?.hintsUnlocked ?? 0,
  retryCount: p?.retryCount ?? 0,
  completionCount: p?.completions.length ?? 0,
  lastCompletedAt: iso(p?.completions.at(-1)?.completedAt),
});
const checksDone = (st: ReturnType<typeof stateOf>) => Object.values(st.checks).filter(Boolean).length;
const completedBefore = (p: LabProgressLean | undefined) => (p?.completions.length ?? 0) > 0; // the solution unlocks on a completion RECORD, never on the current status

function skillRefs(s: Snapshot, L: Learner, ids: string[]) {
  return ids.map((id) => {
    const sk = s.catalog.skills.find((k) => k.id === id);
    const topic = s.catalog.topics.filter((t) => t.skillId === id && !t.fixture && t.readiness === "published").sort((a, b) => a.order - b.order)[0];
    const status = L.skills.get(id)?.status ?? "not_started";
    return { id, title: sk?.title ?? id, status, link: topic ? `/learning/${id}/${topic.id}` : "/curriculum" };
  });
}
// Prerequisite satisfaction follows the existing rule: the skill's gating milestone is complete (P0 full syllabus, P1/P2 Job Readiness).
const warningsFor = (s: Snapshot, L: Learner, e: Ex, progressOf: (id: string) => LabProgressLean | undefined) => ({
  prerequisites: skillRefs(s, L, e.prerequisiteSkillIds).filter((x) => x.status !== "completed"),
  dependencies: e.dependsOn.filter((d) => !completedBefore(progressOf(d))).map((d) => ({ id: d, title: s.catalog.labExercises.find((x) => x.id === d)?.title ?? d })),
});

async function loadProgress(userId: string) {
  const rows = await LabProgress.find({ userId }).lean<LabProgressLean[]>();
  return new Map(rows.map((r) => [r.exerciseId, r]));
}

export async function listLab(userId: string, s: Snapshot, f: { category?: string; skill?: string; status?: string }, aiAvailable: boolean) {
  const [L, prog] = await Promise.all([loadLearner(userId, s), loadProgress(userId)]);
  const all = publishedList(s);
  const real = all.filter((e) => !e.fixture);
  const doneIds = new Set(real.filter((e) => completedBefore(prog.get(e.id))).map((e) => e.id));
  // Recommended next: the first unfinished real exercise whose dependencies are done, else the first unfinished one.
  const open = real.filter((e) => !doneIds.has(e.id));
  const recommendedId = (open.find((e) => e.dependsOn.every((d) => doneIds.has(d))) ?? open[0])?.id ?? null;
  const items = all
    .filter((e) => (!f.category || e.category === f.category) && (!f.skill || e.skillIds.includes(f.skill)))
    .map((e) => {
      const p = prog.get(e.id);
      const st = stateOf(p);
      const w = warningsFor(s, L, e, (id) => prog.get(id));
      return { id: e.id, title: e.title, category: e.category, project: e.project, order: e.order, difficulty: e.difficulty, estimatedMinutes: e.estimatedMinutes, status: st.status, checksDone: checksDone(st), hintsUnlocked: st.hintsUnlocked, retryCount: st.retryCount, completedBefore: completedBefore(p), fixture: e.fixture, recommended: e.id === recommendedId, warningCount: w.prerequisites.length + w.dependencies.length, skills: skillRefs(s, L, e.skillIds).map(({ id, title }) => ({ id, title })) };
    })
    // Completed = completed at least once (a completion record exists), whatever the current attempt is doing; In progress = a run is underway, including
    // a retry. A practised-again exercise therefore appears under BOTH filters, which matches the progress counts.
    .filter((i) => !f.status || (f.status === "completed" ? i.completedBefore : i.status === f.status));
  const summary = CATEGORIES.map((c) => {
    const inCat = real.filter((e) => e.category === c);
    const projects = [...new Set(inCat.map((e) => e.project))].map((p) => ({ project: p, total: inCat.filter((e) => e.project === p).length, completed: inCat.filter((e) => e.project === p && doneIds.has(e.id)).length }));
    const unpublished = s.catalog.labExercises.filter((e) => !e.fixture && e.category === c && e.readiness !== "published").length;
    return { category: c, label: labelOf(s, c), total: inCat.length, completed: inCat.filter((e) => doneIds.has(e.id)).length, unpublished, projects };
  });
  return { items, summary, recommendedId, aiAvailable, skills: [...new Map(all.flatMap((e) => e.skillIds).map((id) => [id, s.catalog.skills.find((k) => k.id === id)?.title ?? id])).entries()].map(([id, title]) => ({ id, title })) };
}

export async function labDetail(userId: string, s: Snapshot, id: string, aiAvailable: boolean) {
  const e = findPublished(s, id);
  const priv = s.privateLab.get(e.id);
  const [L, prog] = await Promise.all([loadLearner(userId, s), loadProgress(userId)]);
  const p = prog.get(e.id);
  const st = stateOf(p);
  const subs = await TrackSubmission.find({ userId, questionId: key(e.id) }).sort({ attempt: 1 }).lean<TrackSubmissionLean[]>();
  const missing = (Object.entries(st.checks) as [keyof typeof CHECK_LABEL, boolean][]).filter(([, v]) => !v).map(([k]) => k);
  const w = warningsFor(s, L, e, (x) => prog.get(x));
  return {
    id: e.id, title: e.title, category: e.category, categoryLabel: labelOf(s, e.category), project: e.project, order: e.order, difficulty: e.difficulty, estimatedMinutes: e.estimatedMinutes, fixture: e.fixture,
    objective: e.objective, requirements: e.requirements, constraints: e.constraints, expectedBehaviour: e.expectedBehaviour, testScenarios: e.testScenarios,
    debuggingGuidance: e.debuggingGuidance, requirementChange: e.requirementChange, explanationInstructions: e.explanationInstructions,
    skills: skillRefs(s, L, e.skillIds), warnings: { prerequisites: w.prerequisites, dependencies: w.dependencies },
    state: st, checkLabels: CHECK_LABEL,
    // Only the hints the learner has unlocked (in level order). Locked hints never leave the server.
    hints: (priv?.hints ?? []).slice(0, st.hintsUnlocked),
    // The reference solution is authorised by a completion RECORD (permanent), never by the current status, and never before the first completion.
    solution: completedBefore(p) ? priv?.solution.text ?? null : null,
    solutionUnlocked: completedBefore(p),
    canComplete: st.status === "in_progress" && missing.length === 0,
    missing: st.status === "completed" ? [] : missing,
    submissions: subs.map(submissionDto),
    maxExplanationChars: MAX_EXPLANATION_CHARS, aiAvailable,
  };
}

export const submissionDto = (x: TrackSubmissionLean) => ({ id: String(x._id), attempt: x.attempt, explanation: x.answer, status: x.status, createdAt: iso(x.createdAt), evaluatedAt: iso(x.evaluatedAt), evaluation: x.status === "evaluated" ? x.evaluation : null });

async function ensure(userId: string, exerciseId: string, now: Date) {
  const op = () => LabProgress.updateOne({ userId, exerciseId }, { $setOnInsert: { status: "in_progress", startedAt: now }, $set: { lastActivityAt: now } }, { upsert: true });
  try {
    await op();
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    await op();
  }
}

export async function setCheck(userId: string, s: Snapshot, id: string, check: string, value: boolean, now: Date) {
  const e = findPublished(s, id);
  if (!(CHECKS as readonly string[]).includes(check)) throw new ProgressError(400, "invalid_input", "Unknown check");
  await ensure(userId, e.id, now);
  const r = await LabProgress.updateOne({ userId, exerciseId: e.id, status: "in_progress" }, { $set: { [check]: value, lastActivityAt: now } });
  if (!r.matchedCount) throw new ProgressError(409, "already_completed", "This exercise is completed. Practise again to change the checks.");
}

export async function nextHint(userId: string, s: Snapshot, id: string, level: number, now: Date) {
  const e = findPublished(s, id);
  await ensure(userId, e.id, now);
  const r = await LabProgress.findOneAndUpdate({ userId, exerciseId: e.id, hintsUnlocked: level - 1 }, { $set: { hintsUnlocked: level, lastActivityAt: now }, $push: { hintUnlockedAt: now } }, { new: true });
  if (!r) throw new ProgressError(409, "hint_out_of_order", "That hint is not the next one. The exercise was refreshed.");
}

export async function completeLab(userId: string, s: Snapshot, id: string, now: Date) {
  const e = findPublished(s, id);
  const r = await LabProgress.findOneAndUpdate(
    { userId, exerciseId: e.id, status: "in_progress", independent: true, testing: true, debugging: true, requirementChange: true, explanationEvaluated: true },
    { $set: { status: "completed", lastActivityAt: now }, $push: { completions: { completedAt: now, contentVersion: s.contentVersion } } },
    { new: true }
  );
  if (r) return;
  const p = await LabProgress.findOne({ userId, exerciseId: e.id }).lean<LabProgressLean>();
  if (p?.status === "completed") throw new ProgressError(409, "already_completed", "This exercise is already completed.");
  const st = stateOf(p ?? undefined);
  const missing = (Object.entries(st.checks) as [string, boolean][]).filter(([, v]) => !v).map(([k]) => k);
  throw new ProgressError(409, "checks_incomplete", "All five checks are required before completing.", { missing });
}

// Practise again: earlier completion records and the unlocked solution are kept; the run's checks start over.
export async function retryLab(userId: string, s: Snapshot, id: string, now: Date) {
  const e = findPublished(s, id);
  const r = await LabProgress.findOneAndUpdate({ userId, exerciseId: e.id, status: "completed" }, { $set: { status: "in_progress", independent: false, testing: false, debugging: false, requirementChange: false, explanationEvaluated: false, lastActivityAt: now }, $inc: { retryCount: 1 } }, { new: true });
  if (!r) throw new ProgressError(409, "not_completed", "This exercise is not completed, so there is nothing to practise again.");
}

export type SubmitResult =
  | { ok: true; submission: ReturnType<typeof submissionDto> }
  | { ok: false; status: number; code: string; message: string; retryAfterSeconds?: number; submission?: ReturnType<typeof submissionDto> };

export async function submitExplanation(c: { userId: string; snapshot: Snapshot; config: AppConfig; ai?: AiClient; models: ModelService; now: Date }, id: string, clientSubmissionId: string, rawExplanation: string): Promise<SubmitResult> {
  const { userId, snapshot: s, now } = c;
  const e = findPublished(s, id);
  const priv = s.privateLab.get(e.id)!;
  await ensure(userId, e.id, now);
  // Only the exercise statement, the requirement change and the private evaluation reference and criteria are sent: never the reference SOLUTION or the hints.
  const r = await runEvaluation(c, {
    key: key(e.id), clientSubmissionId, rawAnswer: rawExplanation, maxChars: MAX_EXPLANATION_CHARS, what: "The evaluator", maxTokens: 1100,
    system: labEvaluationSystem({ title: e.title, objective: e.objective, requirements: e.requirements, requirementChange: e.requirementChange, reference: priv.reference.text, criteria: priv.criteria }),
    messages: labEvaluationMessages, parse: parseLabEvaluation,
    onEvaluated: async () => void (await LabProgress.updateOne({ userId, exerciseId: e.id, status: "in_progress" }, { $set: { explanationEvaluated: true, lastActivityAt: now } })),
  });
  return r.ok ? { ok: true, submission: submissionDto(r.sub) } : { ok: false, status: r.status, code: r.code, message: r.message, retryAfterSeconds: r.retryAfterSeconds, submission: r.sub ? submissionDto(r.sub) : undefined };
}
