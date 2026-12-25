import mongoose from "mongoose";
import type { Snapshot } from "../content/loader";
import { Revision } from "../models/Revision";
import { addDays, istDate } from "./ist";
import { ProgressError } from "./service";

// Batch 2: revision list, session, completion and rescheduling. Dates are IST date strings. Nothing here scores, grades or gates
// anything: a revision is a self-recall session confirmed by the learner. Overdue revisions stay overdue until completed or moved.
export const UPCOMING_WINDOW_DAYS = 14;
export const MAX_RESCHEDULE_DAYS = 365;

export type RevisionState = "overdue" | "due" | "upcoming" | "suspended" | "completed";
interface RevRow {
  _id: unknown;
  topicId: string;
  cycle: number;
  dueDate: string;
  originalDueDate: string;
  completedAt: Date | null;
  suspended: boolean;
  reschedules?: { from: string; to: string; at: Date }[];
}

const dayNumber = (d: string) => Math.floor(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000);
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

export function stateOf(r: Pick<RevRow, "dueDate" | "completedAt" | "suspended">, today: string): RevisionState {
  if (r.completedAt) return "completed";
  if (r.suspended) return "suspended";
  return r.dueDate < today ? "overdue" : r.dueDate === today ? "due" : "upcoming";
}

export function revisionItem(s: Snapshot, r: RevRow, today: string) {
  const topic = s.catalog.topics.find((t) => t.id === r.topicId);
  if (!topic || topic.readiness !== "published" || topic.fixture) return null; // unpublished or removed topics stay hidden
  const skill = s.catalog.skills.find((k) => k.id === topic.skillId);
  const state = stateOf(r, today);
  return {
    id: String(r._id),
    topic: { id: topic.id, title: topic.title },
    skill: { id: topic.skillId, title: skill?.title ?? topic.skillId },
    cycle: r.cycle + 1,
    dueDate: r.dueDate,
    originalDueDate: r.originalDueDate,
    rescheduled: r.dueDate !== r.originalDueDate || (r.reschedules?.length ?? 0) > 0,
    state,
    completedAt: r.completedAt ? new Date(r.completedAt).toISOString() : null,
    daysLate: state === "overdue" ? daysBetween(r.dueDate, today) : 0,
    minutes: topic.estimatedRevisionMinutes ?? 10,
  };
}
export type RevisionItem = NonNullable<ReturnType<typeof revisionItem>>;

const order: Record<RevisionState, number> = { overdue: 0, due: 1, upcoming: 2, suspended: 3, completed: 4 };
export function sortItems(items: RevisionItem[]): RevisionItem[] {
  return [...items].sort((a, b) => order[a.state] - order[b.state] || (a.state === "completed" ? (b.completedAt ?? "").localeCompare(a.completedAt ?? "") : a.dueDate.localeCompare(b.dueDate) || a.topic.title.localeCompare(b.topic.title) || a.cycle - b.cycle));
}

export async function allItems(userId: string, s: Snapshot, today: string): Promise<RevisionItem[]> {
  const rows = await Revision.find({ userId }).lean<RevRow[]>();
  return sortItems(rows.map((r) => revisionItem(s, r, today)).filter((x): x is RevisionItem => !!x));
}

export async function revisionList(userId: string, s: Snapshot, now: Date, opts: { all?: boolean; skill?: string }) {
  const today = istDate(now);
  const items = (await allItems(userId, s, today)).filter((i) => !opts.skill || i.skill.id === opts.skill);
  const horizon = addDays(today, UPCOMING_WINDOW_DAYS);
  const upcoming = items.filter((i) => i.state === "upcoming");
  const hidden = opts.all ? [] : upcoming.filter((i) => i.dueDate > horizon);
  const count = (st: RevisionState) => items.filter((i) => i.state === st).length;
  return {
    today,
    windowDays: UPCOMING_WINDOW_DAYS,
    counts: { overdue: count("overdue"), due: count("due"), upcoming: upcoming.length, upcomingShown: upcoming.length - hidden.length, suspended: count("suspended"), completed: count("completed") },
    items: items.filter((i) => !hidden.includes(i)),
  };
}

export async function revisionSummary(userId: string, s: Snapshot, now: Date) {
  const today = istDate(now);
  const items = await allItems(userId, s, today);
  const overdue = items.filter((i) => i.state === "overdue");
  const due = items.filter((i) => i.state === "due");
  const pending = items.filter((i) => i.state === "overdue" || i.state === "due" || i.state === "upcoming");
  const oldest = overdue[0] ?? null;
  return { today, overdue: overdue.length, due: due.length, oldest: oldest ? { topic: oldest.topic.title, daysLate: oldest.daysLate } : null, nextDueDate: pending[0]?.dueDate ?? null };
}

const rowFor = async (userId: string, id: string): Promise<RevRow> => {
  if (!mongoose.isValidObjectId(id)) throw new ProgressError(404, "not_found", "Revision not found");
  const row = await Revision.findOne({ _id: id, userId }).lean<RevRow>();
  if (!row) throw new ProgressError(404, "not_found", "Revision not found");
  return row;
};

export async function revisionDetail(userId: string, s: Snapshot, id: string, now: Date) {
  const row = await rowFor(userId, id);
  const item = revisionItem(s, row, istDate(now));
  if (!item) throw new ProgressError(404, "not_found", "Revision not found");
  const topicId = item.topic.id;
  return {
    ...item,
    today: istDate(now),
    history: (row.reschedules ?? []).map((h) => ({ from: h.from, to: h.to, at: new Date(h.at).toISOString() })),
    revision: s.revisionContent.get(topicId) ?? null, // null: the lesson has no (valid) Revision section
    links: {
      lesson: { skillId: item.skill.id, topicId },
      exercises: s.catalog.exercises.filter((e) => e.readiness === "published" && !e.fixture && e.topicIds.includes(topicId)).length,
      assessments: s.catalog.externalAssessments.filter((a) => a.readiness === "published" && !a.fixture && a.topicIds.includes(topicId)).length,
    },
  };
}

// Completion is an explicit confirmation. Conditional update: repeated and concurrent requests complete it once; a suspended revision
// (its lesson is marked not completed) cannot be completed.
export async function completeRevision(userId: string, id: string, now: Date) {
  const row = await rowFor(userId, id);
  if (row.completedAt) return;
  if (row.suspended) throw new ProgressError(409, "suspended", "This revision is suspended because the lesson is marked as not completed.");
  await Revision.updateOne({ _id: id, userId, completedAt: null, suspended: false }, { $set: { completedAt: now } });
}

export async function rescheduleRevision(userId: string, id: string, date: string, now: Date) {
  const row = await rowFor(userId, id);
  const today = istDate(now);
  if (row.completedAt) throw new ProgressError(409, "completed", "A completed revision cannot be rescheduled.");
  if (row.suspended) throw new ProgressError(409, "suspended", "This revision is suspended because the lesson is marked as not completed.");
  if (date < today) throw new ProgressError(400, "invalid_date", "Choose today or a later date.");
  if (date > addDays(today, MAX_RESCHEDULE_DAYS)) throw new ProgressError(400, "invalid_date", "That date is too far ahead.");
  if (date === row.dueDate) return; // nothing changes
  // originalDueDate is never touched; every move is appended to the history.
  await Revision.updateOne({ _id: id, userId, completedAt: null, suspended: false }, { $set: { dueDate: date }, $push: { reschedules: { from: row.dueDate, to: date, at: now } } });
}
