import type { Snapshot } from "../content/loader";
import { ExerciseProgress } from "../models/ExerciseProgress";
import { PlanOverride, type PlanOverrideLean } from "../models/PlanOverride";
import { addDays, istDate } from "./ist";
import { MAX_RESCHEDULE_DAYS, allItems, type RevisionItem } from "./revisions";
import { ProgressError, evaluateSkill, loadLearner } from "./service";

// Batch 2: the daily study plan, derived on every read from persisted progress. Only manual moves (PlanOverride) are stored.
// Order: overdue revisions, today's revisions, then the first incomplete stage of the ACTIVE skill (P0: every required item;
// P1/P2: Job Readiness items only; extended learning never enters automatically), then "Up next" (later stages). Completed skills'
// pending content updates are listed separately. No time budgets, timetables or predictions.
type Skill = Snapshot["catalog"]["skills"][number];
export type TaskKind = "lesson" | "exercise" | "assessment";

export interface PlanTask {
  key: string;
  kind: TaskKind;
  title: string;
  skill: { id: string; title: string };
  topic: { id: string; title: string } | null;
  minutes: number | null;
  state: "not_started" | "in_progress";
  reopened: boolean;
  isNew: boolean; // a content update that arrived after completion (not a reopened item)
  plannedDate: string | null;
  originalDate: string | null;
  link: string;
  stageOrder: number;
}

const SKILL_STAGE = Number.MAX_SAFE_INTEGER; // skill-level assessments come after the last topic
// Approved order inside a stage: lesson, then exercises, then assessments (never alphabetical by key, which put assessments first).
const KIND_RANK: Record<TaskKind, number> = { lesson: 0, exercise: 1, assessment: 2 };
export const byPlanOrder = (a: PlanTask, b: PlanTask) => a.stageOrder - b.stageOrder || KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.key.localeCompare(b.key);

export async function collectTasks(userId: string, s: Snapshot) {
  const L = await loadLearner(userId, s);
  const topicsById = new Map(s.catalog.topics.map((t) => [t.id, t]));
  const skillsById = new Map(s.catalog.skills.map((k) => [k.id, k]));
  const skillRef = (k: Skill) => ({ id: k.id, title: k.title });

  const exerciseIds = new Set<string>();
  type Raw = { kind: TaskKind; id: string; skill: Skill; topicIds: string[]; title: string; minutes: number | null; reopened: boolean; isNew: boolean };
  const planRaw: Raw[] = [];
  const updateRaw: Raw[] = [];

  const mk = (kind: TaskKind, id: string, title: string, skill: Skill, topicIds: string[], minutes: number | null, reopened: boolean, isNew: boolean): Raw => ({ kind, id, title, skill, topicIds, minutes, reopened, isNew });

  for (const skill of s.catalog.skills) {
    const ev = evaluateSkill(s, skill, L);
    if (ev.status === "active") {
      const set = ev.jr; // P0: the whole required syllabus; P1/P2: Job Readiness only
      for (const t of set.lessons.filter((x) => x.readiness === "published" && L.topics.get(x.id)?.state !== "completed")) planRaw.push(mk("lesson", t.id, `Lesson: ${t.title}`, skill, [t.id], t.estimatedLearningMinutes ?? null, L.topics.get(t.id)?.state === "undone", false));
      for (const e of set.exercises.filter((x) => x.readiness === "published" && !L.exercisesDone.has(x.id))) {
        exerciseIds.add(e.id);
        planRaw.push(mk("exercise", e.id, e.title, skill, e.topicIds, e.estimatedMinutes, false, false));
      }
      for (const a of set.assessments.filter((x) => x.readiness === "published" && L.assessments.get(x.id)?.state !== "completed")) planRaw.push(mk("assessment", a.id, a.title, skill, a.topicIds, null, L.assessments.get(a.id)?.state === "undone", false));
    } else if (ev.status === "completed") {
      for (const p of ev.pending) {
        if (p.kind === "exercise") {
          const e = s.catalog.exercises.find((x) => x.id === p.id);
          if (e) exerciseIds.add(e.id);
          updateRaw.push(mk("exercise", p.id, p.title, skill, e?.topicIds ?? [], e?.estimatedMinutes ?? null, p.reopened, !p.reopened));
        } else if (p.kind === "assessment") {
          updateRaw.push(mk("assessment", p.id, p.title, skill, s.catalog.externalAssessments.find((x) => x.id === p.id)?.topicIds ?? [], null, p.reopened, !p.reopened));
        } else {
          const t = topicsById.get(p.id);
          updateRaw.push(mk("lesson", p.id, `Lesson: ${p.title}`, skill, [p.id], t?.estimatedLearningMinutes ?? null, p.reopened, !p.reopened));
        }
      }
    }
  }
  const progress = exerciseIds.size ? await ExerciseProgress.find({ userId, exerciseId: { $in: [...exerciseIds] } }).select("exerciseId status").lean<{ exerciseId: string; status: string }[]>() : [];
  const inProgress = new Set(progress.filter((p) => p.status === "in_progress").map((p) => p.exerciseId));

  const link = (r: Raw) => (r.kind === "lesson" ? `/learning/${r.skill.id}/${r.id}` : r.kind === "exercise" ? `/practice/${r.id}` : `/assessments?skill=${r.skill.id}`);
  const finish = (r: Raw): PlanTask => {
    const topics = r.topicIds.map((id) => topicsById.get(id)).filter((t): t is NonNullable<typeof t> => !!t).sort((a, b) => a.order - b.order);
    const last = topics[topics.length - 1];
    return {
      key: `${r.kind}:${r.id}`,
      kind: r.kind,
      title: r.title,
      skill: skillRef(r.skill),
      topic: topics[0] ? { id: topics[0].id, title: topics[0].title } : null,
      minutes: r.minutes,
      state: r.kind === "exercise" && inProgress.has(r.id) ? "in_progress" : "not_started",
      reopened: r.reopened,
      isNew: r.isNew,
      plannedDate: null,
      originalDate: null,
      link: link(r),
      stageOrder: r.kind === "assessment" && r.topicIds.length === 0 ? SKILL_STAGE : last?.order ?? SKILL_STAGE, // a cross-topic item waits for its LAST topic
    };
  };
  return { L, skillsById, topicsById, plan: planRaw.map(finish), updates: updateRaw.map(finish) };
}

export async function buildPlan(userId: string, s: Snapshot, now: Date) {
  const today = istDate(now);
  const [{ L, plan, updates, skillsById }, revs, overrides] = await Promise.all([collectTasks(userId, s), allItems(userId, s, today), PlanOverride.find({ userId }).lean<PlanOverrideLean[]>()]);
  const byKey = new Map(overrides.map((o) => [o.taskKey, o]));
  const placed = (t: PlanTask): PlanTask => {
    const o = byKey.get(t.key);
    return o ? { ...t, plannedDate: o.date, originalDate: o.originalDate } : t;
  };

  const all = plan.map(placed);
  const later = (t: PlanTask) => !!t.plannedDate && t.plannedDate > today;
  const pulled = all.filter((t) => t.plannedDate && t.plannedDate <= today); // moved to today (or a past date that has arrived)
  const rest = all.filter((t) => !t.plannedDate);
  rest.sort(byPlanOrder);
  const stages = [...new Set(rest.map((t) => t.stageOrder))].sort((a, b) => a - b);
  const stageTitle = (tasks: PlanTask[], order: number) => {
    if (order === SKILL_STAGE) return "Skill assessments";
    const sample = tasks[0];
    const topic = s.catalog.topics.find((t) => t.skillId === sample.skill.id && t.order === order);
    const ev = evaluateSkill(s, skillsById.get(sample.skill.id) as Skill, L);
    const jrOrder = [...ev.jr.lessons].sort((a, b) => a.order - b.order);
    const idx = topic ? jrOrder.findIndex((x) => x.id === topic.id) : -1;
    return topic ? (idx >= 0 ? `Topic ${idx + 1} of ${jrOrder.length}: ${topic.title}` : topic.title) : "Skill";
  };
  const staged = stages.map((o) => ({ stage: stageTitle(rest.filter((t) => t.stageOrder === o), o), tasks: rest.filter((t) => t.stageOrder === o) }));
  const [first, ...upNext] = staged;

  const updateTasks = updates.map(placed).sort(byPlanOrder);
  const groupBySkill = (ts: PlanTask[]) => [...new Map(ts.map((t) => [t.skill.id, t.skill])).values()].map((skill) => ({ skill, tasks: ts.filter((t) => t.skill.id === skill.id) }));
  const scheduledLater = [...all, ...updateTasks].filter(later).sort(byPlanOrder);
  const dates = [...new Set(scheduledLater.map((t) => t.plannedDate as string))].sort();
  const activeDoc = [...L.skills.values()].find((d) => d.status === "active");
  const activeSkill = activeDoc ? skillsById.get(activeDoc.skillId) : undefined;

  return {
    date: today,
    activeSkill: activeSkill ? { id: activeSkill.id, title: activeSkill.title, dual: activeSkill.priority !== "P0" } : null,
    overdueRevisions: revs.filter((r) => r.state === "overdue"),
    todayRevisions: revs.filter((r) => r.state === "due"),
    today: {
      stage: first?.stage ?? (pulled.length ? "Moved to today" : null),
      tasks: [...(first?.tasks ?? []), ...pulled].sort(byPlanOrder),
    },
    upNext,
    contentUpdates: groupBySkill(updateTasks.filter((t) => !later(t))),
    scheduledLater: dates.map((date) => ({ date, tasks: scheduledLater.filter((t) => t.plannedDate === date) })),
  };
}

const KEY = /^(lesson|exercise|assessment):[a-z0-9.-]{1,100}$/;
export async function moveTask(userId: string, s: Snapshot, key: string, date: string, now: Date) {
  const today = istDate(now);
  if (!KEY.test(key)) throw new ProgressError(400, "invalid_input", "Invalid task");
  if (date < today) throw new ProgressError(400, "invalid_date", "Choose today or a later date.");
  if (date > addDays(today, MAX_RESCHEDULE_DAYS)) throw new ProgressError(400, "invalid_date", "That date is too far ahead.");
  const { plan, updates } = await collectTasks(userId, s);
  if (![...plan, ...updates].some((t) => t.key === key)) throw new ProgressError(404, "not_found", "That task is not in your plan.");
  const set = { $set: { date }, $setOnInsert: { originalDate: today } };
  try {
    await PlanOverride.updateOne({ userId, taskKey: key }, set, { upsert: true });
  } catch (e) {
    if ((e as { code?: number })?.code !== 11000) throw e;
    await PlanOverride.updateOne({ userId, taskKey: key }, set); // a concurrent first move created it
  }
}

export const resetTask = async (userId: string, key: string) => {
  if (!KEY.test(key)) throw new ProgressError(400, "invalid_input", "Invalid task");
  await PlanOverride.deleteOne({ userId, taskKey: key });
};
