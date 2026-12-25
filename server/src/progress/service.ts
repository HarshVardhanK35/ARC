import type { Snapshot } from "../content/loader";
import { realTopics } from "../content/validate";
import { AssessmentCompletion, type AssessmentCompletionLean } from "../models/AssessmentCompletion";
import { ExerciseProgress } from "../models/ExerciseProgress";
import { Revision } from "../models/Revision";
import { SkillProgress, type SkillProgressLean } from "../models/SkillProgress";
import { TopicProgress, type TopicProgressLean } from "../models/TopicProgress";
import { REVISION_OFFSETS, addDays, istDate } from "./ist";

// Phase 4 Batch 1: skill progress, activation, lesson and assessment completion with confirmed undo, completion snapshots and pending
// content updates. Rules: docs/PHASE_4_PLAN.md section 12. All learner state is keyed by stable content ids and by userId (never
// client-supplied); every transition is one conditional update, so repeated and concurrent requests are idempotent.

type Skill = Snapshot["catalog"]["skills"][number];
type Topic = Snapshot["catalog"]["topics"][number];
type Assessment = Snapshot["catalog"]["externalAssessments"][number];

export class ProgressError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly extra?: Record<string, unknown>) {
    super(message);
  }
}
const isDuplicate = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: number }).code === 11000;

export interface Learner {
  skills: Map<string, SkillProgressLean>;
  topics: Map<string, TopicProgressLean>;
  assessments: Map<string, AssessmentCompletionLean>;
  exercisesDone: Set<string>;
}

export async function loadLearner(userId: string, s: Snapshot): Promise<Learner> {
  const exIds = s.catalog.exercises.filter((e) => e.mandatory && !e.fixture).map((e) => e.id);
  const [skills, topics, assessments, exercises] = await Promise.all([
    SkillProgress.find({ userId }).lean<SkillProgressLean[]>(),
    TopicProgress.find({ userId }).lean<TopicProgressLean[]>(),
    AssessmentCompletion.find({ userId }).lean<AssessmentCompletionLean[]>(),
    ExerciseProgress.find({ userId, exerciseId: { $in: exIds }, "completions.0": { $exists: true } }).select("exerciseId").lean<{ exerciseId: string }[]>(),
  ]);
  return {
    skills: new Map(skills.map((d) => [d.skillId, d])),
    topics: new Map(topics.map((d) => [d.topicId, d])),
    assessments: new Map(assessments.map((d) => [d.assessmentId, d])),
    exercisesDone: new Set(exercises.map((d) => d.exerciseId)),
  };
}

// Required items of a skill: every registered NON-fixture topic (published or not, so a partly published syllabus cannot look complete),
// every mandatory exercise and every required external assessment. Fixtures never count.
export function requiredOf(s: Snapshot, skillId: string) {
  const c = s.catalog;
  return {
    lessons: realTopics(c).filter((t) => t.skillId === skillId),
    exercises: c.exercises.filter((e) => e.skillId === skillId && e.mandatory && !e.fixture),
    assessments: c.externalAssessments.filter((a) => a.skillId === skillId && a.required && !a.fixture),
  };
}

export interface PendingUpdate {
  kind: "lesson" | "exercise" | "assessment";
  id: string;
  title: string;
  reopened: boolean;
  topicId?: string;
}

type ReqSet = ReturnType<typeof requiredOf>;
type Snap = NonNullable<SkillProgressLean["completionSnapshot"]>;

// Job Readiness subset of the required items. P0 skills have ONE milestone (everything required). For P1/P2 the JR set is the topics
// flagged jobReadiness, plus the exercises and assessments that belong to them (derived from their topics unless flagged explicitly;
// a skill-level assessment is JR only when flagged true). Everything else required is extended learning.
export function jrSetOf(skill: Skill, req: ReqSet): ReqSet {
  if (skill.priority === "P0") return req;
  const jrTopics = new Set(req.lessons.filter((x) => x.jobReadiness).map((x) => x.id));
  const derived = (topicIds: string[]) => topicIds.length > 0 && topicIds.every((id) => jrTopics.has(id));
  return {
    lessons: req.lessons.filter((x) => jrTopics.has(x.id)),
    exercises: req.exercises.filter((e) => e.jobReadiness ?? derived(e.topicIds)),
    assessments: req.assessments.filter((x) => x.jobReadiness ?? derived(x.topicIds)),
  };
}

function milestone(set: ReqSet, approved: boolean, L: Learner, snap: Snap | null) {
  const lessonDone = (id: string) => L.topics.get(id)?.state === "completed";
  const assessDone = (id: string) => L.assessments.get(id)?.state === "completed";
  const published = <T extends { readiness: string }>(xs: T[]) => xs.filter((x) => x.readiness === "published");
  const pubLessons = published(set.lessons), pubEx = published(set.exercises), pubAs = published(set.assessments);
  const done = set.lessons.filter((x) => lessonDone(x.id)).length + set.exercises.filter((e) => L.exercisesDone.has(e.id)).length + set.assessments.filter((x) => assessDone(x.id)).length;
  const total = set.lessons.length + set.exercises.length + set.assessments.length;
  const contentReady = approved && total > 0 && pubLessons.length === set.lessons.length && pubEx.length === set.exercises.length && pubAs.length === set.assessments.length;
  const pending: PendingUpdate[] = [];
  if (snap) {
    for (const x of pubLessons) if (!lessonDone(x.id)) pending.push({ kind: "lesson", id: x.id, topicId: x.id, title: x.title, reopened: snap.lessonTopicIds.includes(x.id) });
    for (const e of pubEx) if (!L.exercisesDone.has(e.id)) pending.push({ kind: "exercise", id: e.id, title: e.title, reopened: snap.exerciseIds.includes(e.id) });
    for (const x of pubAs) if (!assessDone(x.id)) pending.push({ kind: "assessment", id: x.id, title: x.title, reopened: snap.assessmentIds.includes(x.id) });
  }
  return { done, total, percent: total === 0 ? 0 : Math.floor((100 * done) / total), contentReady, topicsPublished: pubLessons.length, topicsTotal: set.lessons.length, exercisesPending: set.exercises.length - pubEx.length, assessmentsPending: set.assessments.length - pubAs.length, pending, pubLessons, pubEx, pubAs };
}

// Top-level fields describe the milestone that gates progression (Job Readiness; for P0 the whole syllabus). `full` is the Full Syllabus
// milestone, meaningful only for P1/P2 (`dual`).
export function evaluateSkill(s: Snapshot, skill: Skill, L: Learner) {
  const req = requiredOf(s, skill.id);
  const jr = jrSetOf(skill, req);
  const dual = skill.priority !== "P0";
  const doc = L.skills.get(skill.id) ?? null;
  const approved = !!skill.syllabusApproved;
  const jrSnap = doc?.status === "completed" ? doc.completionSnapshot : null;
  const fullSnap = dual && doc?.fullCompletedAt ? doc.fullSnapshot ?? null : null;
  const m = milestone(jr, approved, L, jrSnap);
  const f = dual ? milestone(req, approved, L, fullSnap) : m;
  return {
    skillId: skill.id,
    priority: skill.priority,
    dual,
    status: (doc?.status ?? "not_started") as "not_started" | "active" | "completed",
    doc,
    snapshot: jrSnap,
    syllabusApproved: approved,
    ...m,
    req,
    jr,
    jrLessonIds: new Set(jr.lessons.map((x) => x.id)),
    jrExerciseIds: new Set(jr.exercises.map((x) => x.id)),
    jrAssessmentIds: new Set(jr.assessments.map((x) => x.id)),
    full: { ...f, completedAt: dual ? doc?.fullCompletedAt ?? null : doc?.completedAt ?? null },
  };
}
export type SkillEval = ReturnType<typeof evaluateSkill>;

export type Activation = { allowed: true } | { allowed: false; reason: "already_completed" | "already_active" | "another_skill_active" | "syllabus_not_approved" | "content_not_ready"; detail?: Record<string, unknown> };

export function activationFor(ev: SkillEval, skill: Skill, L: Learner, s: Snapshot): Activation {
  if (ev.status === "completed") return { allowed: false, reason: "already_completed" };
  if (ev.status === "active") return { allowed: false, reason: "already_active" };
  const other = [...L.skills.values()].find((d) => d.status === "active" && d.skillId !== skill.id);
  if (other) return { allowed: false, reason: "another_skill_active", detail: { skillId: other.skillId, title: s.catalog.skills.find((k) => k.id === other.skillId)?.title ?? other.skillId } };
  if (!ev.syllabusApproved) return { allowed: false, reason: "syllabus_not_approved" };
  if (!ev.contentReady) return { allowed: false, reason: "content_not_ready", detail: { scope: ev.dual ? "job_readiness" : "full", topicsPublished: ev.topicsPublished, topicsTotal: ev.topicsTotal, exercisesPending: ev.exercisesPending, assessmentsPending: ev.assessmentsPending } };
  return { allowed: true };
}

export const prerequisiteWarnings = (s: Snapshot, skill: Skill, L: Learner) =>
  skill.prerequisiteSkillIds.filter((id) => L.skills.get(id)?.status !== "completed").map((id) => ({ id, title: s.catalog.skills.find((k) => k.id === id)?.title ?? id }));

const MESSAGES: Record<string, string> = {
  already_completed: "This skill is already Job Readiness completed.",
  already_active: "This skill is already active.",
  another_skill_active: "Another skill is active. Complete it first.",
  syllabus_not_approved: "The Job Readiness syllabus for this skill is not approved yet.",
  content_not_ready: "Content is still being published for this skill.",
  skill_not_active: "Activate this skill to record completion.",
};

export function overall(s: Snapshot, L: Learner) {
  let itemsDone = 0, itemsTotal = 0, skillsCompleted = 0, fullyCompleted = 0;
  for (const k of s.catalog.skills) {
    const ev = evaluateSkill(s, k, L);
    if (ev.status === "completed") skillsCompleted += 1;
    if (ev.syllabusApproved) {
      itemsDone += ev.full.done;
      itemsTotal += ev.full.total;
    }
    if (ev.full.completedAt) fullyCompleted += 1;
  }
  return { skillsCompleted, skillsFullyCompleted: fullyCompleted, skillsTotal: s.catalog.skills.length, itemsDone, itemsTotal };
}

// ---------- activation ----------
export async function activateSkill(userId: string, s: Snapshot, skillId: string, now = new Date()) {
  const skill = s.catalog.skills.find((k) => k.id === skillId);
  if (!skill) throw new ProgressError(404, "not_found", "Skill not found");
  const refuse = async () => {
    const L = await loadLearner(userId, s);
    const act = activationFor(evaluateSkill(s, skill, L), skill, L, s);
    if (act.allowed) return null;
    return new ProgressError(409, act.reason, MESSAGES[act.reason], act.detail);
  };
  const first = await refuse();
  if (first) throw first;
  try {
    await SkillProgress.create({ userId, skillId, status: "active", activatedAt: now });
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    throw (await refuse()) ?? new ProgressError(409, "another_skill_active", MESSAGES.another_skill_active);
  }
}

// ---------- completion of the skill ----------
// Called after any required item is completed. One conditional update (active -> completed) writes the snapshot exactly once.
export async function recomputeSkillCompletion(userId: string, s: Snapshot, skillId: string, now = new Date()): Promise<boolean> {
  const skill = s.catalog.skills.find((k) => k.id === skillId);
  if (!skill) return false;
  const L = await loadLearner(userId, s);
  const ev = evaluateSkill(s, skill, L);
  const ids = (m: { pubLessons: { id: string }[]; pubEx: { id: string }[]; pubAs: { id: string }[] }) => ({ contentVersion: s.contentVersion, lessonTopicIds: m.pubLessons.map((x) => x.id), exerciseIds: m.pubEx.map((x) => x.id), assessmentIds: m.pubAs.map((x) => x.id) });
  let changed = false;
  // Milestone 1: Job Readiness (P0: the whole syllabus). Written once by one conditional update; never revoked.
  if (ev.status === "active" && ev.contentReady && ev.total > 0 && ev.done === ev.total) {
    const r = await SkillProgress.findOneAndUpdate({ userId, skillId, status: "active" }, { $set: { status: "completed", completedAt: now, completionSnapshot: ids(ev) } });
    changed = !!r;
  }
  // Milestone 2 (P1/P2 only): Full Syllabus, once the JR milestone is reached and every required item of the whole syllabus is done and published.
  if (ev.dual && (ev.status === "completed" || changed) && !ev.doc?.fullCompletedAt && ev.full.contentReady && ev.full.total > 0 && ev.full.done === ev.full.total) {
    const r = await SkillProgress.findOneAndUpdate({ userId, skillId, status: "completed", fullCompletedAt: null }, { $set: { fullCompletedAt: now, fullSnapshot: ids(ev.full) } });
    changed = changed || !!r;
  }
  return changed;
}

// ---------- lessons ----------
function lessonTopic(s: Snapshot, topicId: string): Topic {
  const t = s.catalog.topics.find((x) => x.id === topicId);
  if (!t || t.readiness !== "published" || t.fixture) throw new ProgressError(404, "not_found", "Lesson not found");
  return t;
}

// jr = the item belongs to the Job Readiness milestone (always true for P0). In a skill whose JR milestone is completed, EXTENDED (non-JR)
// items stay completable without switching the active skill; JR items only as a pending update or a reopened item.
export function lessonGate(action: "complete" | "undo", skillDoc: SkillProgressLean | undefined, topicId: string, topicDoc: TopicProgressLean | undefined, jr = true): boolean {
  if (!skillDoc) return false;
  if (skillDoc.status === "active") return true;
  if (action === "undo") return true;
  if (!jr) return true;
  return !skillDoc.completionSnapshot?.lessonTopicIds.includes(topicId) || topicDoc?.state === "undone";
}

export async function ensureRevisions(userId: string, topicId: string, localDate: string): Promise<void> {
  const ops = REVISION_OFFSETS.map((offset, cycle) => ({
    updateOne: {
      filter: { userId, topicId, cycle },
      update: { $setOnInsert: { dueDate: addDays(localDate, offset), originalDueDate: addDays(localDate, offset), completedAt: null, suspended: false, reschedules: [] } },
      upsert: true,
    },
  }));
  try {
    await Revision.bulkWrite(ops, { ordered: false });
  } catch (e) {
    if (!isDuplicate(e) && !/E11000/.test(String((e as Error)?.message))) throw e; // a concurrent request created the same cycles
  }
}

export async function completeLesson(userId: string, s: Snapshot, topicId: string, now = new Date()) {
  const topic = lessonTopic(s, topicId);
  const L = await loadLearner(userId, s);
  const doc = L.topics.get(topicId);
  if (doc?.state === "completed") return; // repeat: nothing changes
  const ev0 = evaluateSkill(s, s.catalog.skills.find((k) => k.id === topic.skillId) as Skill, L);
  if (!lessonGate("complete", L.skills.get(topic.skillId), topicId, doc, !ev0.dual || ev0.jrLessonIds.has(topicId))) throw new ProgressError(409, "skill_not_active", MESSAGES.skill_not_active, { skillId: topic.skillId });
  const localDate = doc?.completionLocalDate ?? istDate(now);
  if (!doc) {
    try {
      await TopicProgress.create({ userId, topicId, skillId: topic.skillId, state: "completed", completionLocalDate: localDate, completedAt: now, completions: [{ at: now, localDate }] });
    } catch (e) {
      if (!isDuplicate(e)) throw e; // a concurrent request completed it first
    }
  } else {
    const r = await TopicProgress.findOneAndUpdate({ userId, topicId, state: "undone" }, { $set: { state: "completed", completedAt: now, undoneAt: null }, $push: { completions: { at: now, localDate: istDate(now) } } });
    if (r) await Revision.updateMany({ userId, topicId, suspended: true }, { $set: { suspended: false, suspendedAt: null } }); // restore with stored dates
  }
  await ensureRevisions(userId, topicId, localDate); // creates only missing cycles (self-healing)
  await recomputeSkillCompletion(userId, s, topic.skillId, now);
}

export async function undoLesson(userId: string, s: Snapshot, topicId: string, now = new Date()) {
  const topic = lessonTopic(s, topicId);
  const L = await loadLearner(userId, s);
  const doc = L.topics.get(topicId);
  if (!doc || doc.state !== "completed") return; // not completed (or already undone): nothing changes
  if (!lessonGate("undo", L.skills.get(topic.skillId), topicId, doc)) throw new ProgressError(409, "skill_not_active", MESSAGES.skill_not_active);
  const r = await TopicProgress.findOneAndUpdate({ userId, topicId, state: "completed" }, { $set: { state: "undone", undoneAt: now } });
  if (r) await Revision.updateMany({ userId, topicId, completedAt: null }, { $set: { suspended: true, suspendedAt: now } }); // completed revisions stay as history
}

// ---------- external assessments ----------
function assessmentOf(s: Snapshot, id: string): Assessment {
  const a = s.catalog.externalAssessments.find((x) => x.id === id);
  if (!a || a.readiness !== "published" || a.fixture) throw new ProgressError(404, "not_found", "Assessment not found");
  return a;
}

export function assessmentGate(action: "complete" | "undo", a: Assessment, skillDoc: SkillProgressLean | undefined, doc: AssessmentCompletionLean | undefined, jr = true): boolean {
  if (!skillDoc) return false;
  if (skillDoc.status === "active") return true;
  if (action === "undo") return true;
  if (!jr) return true; // extended learning (P1/P2), required or optional, stays completable after Job Readiness
  if (!a.required) return false;
  return !skillDoc.completionSnapshot?.assessmentIds.includes(a.id) || doc?.state === "undone";
}

export async function completeAssessment(userId: string, s: Snapshot, id: string, now = new Date()) {
  const a = assessmentOf(s, id);
  const L = await loadLearner(userId, s);
  const doc = L.assessments.get(id);
  if (doc?.state === "completed") return;
  const ev0 = evaluateSkill(s, s.catalog.skills.find((k) => k.id === a.skillId) as Skill, L);
  if (!assessmentGate("complete", a, L.skills.get(a.skillId), doc, !ev0.dual || ev0.jrAssessmentIds.has(a.id))) throw new ProgressError(409, "skill_not_active", MESSAGES.skill_not_active, { skillId: a.skillId });
  if (!doc) {
    try {
      await AssessmentCompletion.create({ userId, assessmentId: id, skillId: a.skillId, state: "completed", completedAt: now, completions: [{ at: now }] });
    } catch (e) {
      if (!isDuplicate(e)) throw e;
    }
  } else {
    await AssessmentCompletion.findOneAndUpdate({ userId, assessmentId: id, state: "undone" }, { $set: { state: "completed", completedAt: now, undoneAt: null }, $push: { completions: { at: now } } });
  }
  await recomputeSkillCompletion(userId, s, a.skillId, now);
}

export async function undoAssessment(userId: string, s: Snapshot, id: string, now = new Date()) {
  const a = assessmentOf(s, id);
  const L = await loadLearner(userId, s);
  const doc = L.assessments.get(id);
  if (!doc || doc.state !== "completed") return;
  if (!assessmentGate("undo", a, L.skills.get(a.skillId), doc)) throw new ProgressError(409, "skill_not_active", MESSAGES.skill_not_active);
  await AssessmentCompletion.findOneAndUpdate({ userId, assessmentId: id, state: "completed" }, { $set: { state: "undone", undoneAt: now } });
}
