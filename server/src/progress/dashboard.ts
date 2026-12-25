import type { Snapshot } from "../content/loader";
import { istDate } from "./ist";
import { buildPlan, type PlanTask } from "./plan";
import { allItems, daysBetween, revisionSummary } from "./revisions";
import { evaluateSkill, loadLearner, overall, type PendingUpdate } from "./service";

// Batch 3: the Dashboard is a read-only composition of existing logic (skill evaluation, the derived daily plan, the revision summary).
// It owns no business rules and stores nothing. Fixtures never count (requiredOf excludes them).
export const EMPLOYMENT_TARGET = "2027-02-28";
const TODAY_PREVIEW = 3;
const UPDATE_PREVIEW = 8;

const linkOf = (skillId: string, u: Pick<PendingUpdate, "kind" | "id">) => (u.kind === "lesson" ? `/learning/${skillId}/${u.id}` : u.kind === "exercise" ? `/practice/${u.id}` : `/assessments?skill=${skillId}`);

export async function buildDashboard(userId: string, s: Snapshot, now: Date) {
  const today = istDate(now);
  const [L, plan, revisions, revItems] = await Promise.all([loadLearner(userId, s), buildPlan(userId, s, now), revisionSummary(userId, s, now), allItems(userId, s, today)]);
  const skills = [...s.catalog.skills].sort((a, b) => a.order - b.order);
  const evs = skills.map((k) => ({ k, ev: evaluateSkill(s, k, L) }));

  // Active skill: the gating milestone (P0 whole syllabus; P1/P2 Job Readiness) plus the separate Full Syllabus milestone for P1/P2.
  const act = evs.find((x) => x.ev.status === "active");
  const planned: { task: PlanTask; stage: string | null }[] = [
    ...plan.today.tasks.map((task) => ({ task, stage: plan.today.stage })),
    ...plan.upNext.flatMap((g) => g.tasks.map((task) => ({ task, stage: g.stage }))),
    ...plan.scheduledLater.flatMap((g) => g.tasks.filter((t) => t.skill.id === act?.k.id).map((task) => ({ task, stage: null }))),
  ];
  const next = planned.find((p) => p.task.skill.id === act?.k.id) ?? null;
  const activeSkill = act
    ? {
        id: act.k.id,
        title: act.k.title,
        priority: act.k.priority,
        dual: act.ev.dual,
        percent: act.ev.percent,
        done: act.ev.done,
        total: act.ev.total,
        topicsPublished: act.ev.topicsPublished,
        topicsTotal: act.ev.topicsTotal,
        contentReady: act.ev.contentReady,
        full: act.ev.dual ? { percent: act.ev.full.percent, done: act.ev.full.done, total: act.ev.full.total } : null,
        next: next ? { kind: next.task.kind, title: next.task.title, stage: next.stage, link: next.task.link } : null,
      }
    : null;

  // Today: overdue revisions first, then today's revisions, then today's learning tasks (already in lesson, exercise, assessment order).
  const revRow = (r: (typeof revItems)[number]) => ({ key: `revision:${r.id}`, kind: "revision" as const, title: r.topic.title, meta: `${r.skill.title} · Revision ${r.cycle} of 6`, state: r.state === "overdue" ? ("overdue" as const) : ("due" as const), daysLate: r.daysLate, link: `/revision/${r.id}` });
  const learnRow = (t: PlanTask) => ({ key: t.key, kind: t.kind, title: t.title, meta: [t.skill.title, t.minutes ? `${t.minutes} min` : null].filter(Boolean).join(" · "), state: t.state, daysLate: 0, link: t.link });
  const todayAll = [...plan.overdueRevisions.map(revRow), ...plan.todayRevisions.map(revRow), ...plan.today.tasks.map(learnRow)];

  // Content updates across ALL completed skills, independent of the active skill. Completion is never invalidated: these are separate items.
  const updates = evs.flatMap(({ k, ev }) => {
    if (ev.status !== "completed") return [];
    const extended = ev.dual && ev.full.completedAt ? ev.full.pending : [];
    const seen = new Set<string>();
    return [...ev.pending, ...extended].filter((u) => (seen.has(`${u.kind}:${u.id}`) ? false : (seen.add(`${u.kind}:${u.id}`), true))).map((u) => ({ skill: { id: k.id, title: k.title }, kind: u.kind, title: u.title, reopened: u.reopened, link: linkOf(k.id, u) }));
  });

  return {
    today,
    target: { date: EMPLOYMENT_TARGET, daysLeft: daysBetween(today, EMPLOYMENT_TARGET) },
    activeSkill,
    hasCompletedSkill: evs.some((x) => x.ev.status === "completed"),
    todayPlan: { stage: plan.today.stage, count: todayAll.length, items: todayAll.slice(0, TODAY_PREVIEW) },
    revisions: { overdue: revisions.overdue, dueToday: revisions.due, oldest: revisions.oldest, nextDueDate: revisions.nextDueDate },
    contentUpdates: { count: updates.length, items: updates.slice(0, UPDATE_PREVIEW) },
    overall: overall(s, L),
  };
}
