import { api, type ApiFailure } from "./api";

// Phase 4 Batch 2: revisions and the daily plan. All dates are IST calendar dates computed by the server ("today" comes from it).
export type RevisionState = "overdue" | "due" | "upcoming" | "suspended" | "completed";
export interface RevisionItem {
  id: string;
  topic: { id: string; title: string };
  skill: { id: string; title: string };
  cycle: number;
  dueDate: string;
  originalDueDate: string;
  rescheduled: boolean;
  state: RevisionState;
  completedAt: string | null;
  daysLate: number;
  minutes: number;
}
export interface RevisionList {
  today: string;
  windowDays: number;
  counts: { overdue: number; due: number; upcoming: number; upcomingShown: number; suspended: number; completed: number };
  items: RevisionItem[];
}
export interface RevisionSummary {
  today: string;
  overdue: number;
  due: number;
  oldest: { topic: string; daysLate: number } | null;
  nextDueDate: string | null;
}
export interface RevisionDetail extends RevisionItem {
  today: string;
  history: { from: string; to: string; at: string }[];
  revision: { keyConcepts: string; syntax: string; mistakes: string; questions: { q: string; a: string }[] } | null;
  links: { lesson: { skillId: string; topicId: string }; exercises: number; assessments: number };
}
export interface PlanTask {
  key: string;
  kind: "lesson" | "exercise" | "assessment";
  title: string;
  skill: { id: string; title: string };
  topic: { id: string; title: string } | null;
  minutes: number | null;
  state: "not_started" | "in_progress";
  reopened: boolean;
  isNew: boolean;
  plannedDate: string | null;
  originalDate: string | null;
  link: string;
}
export interface Plan {
  date: string;
  activeSkill: { id: string; title: string; dual: boolean } | null;
  overdueRevisions: RevisionItem[];
  todayRevisions: RevisionItem[];
  today: { stage: string | null; tasks: PlanTask[] };
  upNext: { stage: string; tasks: PlanTask[] }[];
  contentUpdates: { skill: { id: string; title: string }; tasks: PlanTask[] }[];
  scheduledLater: { date: string; tasks: PlanTask[] }[];
}

const bad = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const enc = encodeURIComponent;

export async function getRevisions(opts: { all?: boolean; skill?: string } = {}): Promise<RevisionList> {
  const q = new URLSearchParams();
  if (opts.all) q.set("upcoming", "all");
  if (opts.skill) q.set("skill", opts.skill);
  const d = await api.get<unknown>(`/revisions${q.toString() ? `?${q}` : ""}`);
  if (!obj(d) || !Array.isArray(d.items) || !obj(d.counts)) throw bad();
  return d as unknown as RevisionList;
}
export async function getRevisionSummary(): Promise<RevisionSummary> {
  const d = await api.get<unknown>("/revisions/summary");
  if (!obj(d) || typeof d.overdue !== "number") throw bad();
  return d as unknown as RevisionSummary;
}
const detailOf = (d: unknown): RevisionDetail => {
  if (!obj(d) || !obj(d.revision) || typeof d.revision.id !== "string") throw bad();
  return d.revision as unknown as RevisionDetail;
};
export const getRevision = async (id: string) => detailOf(await api.get<unknown>(`/revisions/${enc(id)}`));
export const completeRevision = async (id: string) => detailOf(await api.post<unknown>(`/revisions/${enc(id)}/complete`, { confirmed: true }));
export const rescheduleRevision = async (id: string, date: string) => detailOf(await api.post<unknown>(`/revisions/${enc(id)}/reschedule`, { date }));

export async function getPlan(): Promise<Plan> {
  const d = await api.get<unknown>("/plan");
  if (!obj(d) || !obj(d.today) || !Array.isArray(d.overdueRevisions)) throw bad();
  return d as unknown as Plan;
}
export const moveTask = (key: string, date: string) => api.put<unknown>(`/plan/tasks/${enc(key)}/reschedule`, { date });
export const resetTask = (key: string) => api.delete<unknown>(`/plan/tasks/${enc(key)}/reschedule`);

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const lateText = (d: number) => `${d} ${d === 1 ? "day" : "days"} late`;
