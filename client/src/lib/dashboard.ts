import { api, type ApiFailure } from "./api";
import { formatDay } from "./format";

// Phase 4 Batch 3: one read-only call composed on the server from the existing progress, plan and revision logic. No business rules here.
export interface DashboardRow {
  key: string;
  kind: "revision" | "lesson" | "exercise" | "assessment";
  title: string;
  meta: string;
  state: "overdue" | "due" | "not_started" | "in_progress";
  daysLate: number;
  link: string;
}
export interface DashboardUpdate {
  skill: { id: string; title: string };
  kind: "lesson" | "exercise" | "assessment";
  title: string;
  reopened: boolean;
  link: string;
}
export interface Dashboard {
  today: string;
  target: { date: string; daysLeft: number };
  activeSkill: {
    id: string;
    title: string;
    priority: "P0" | "P1" | "P2";
    dual: boolean;
    percent: number;
    done: number;
    total: number;
    topicsPublished: number;
    topicsTotal: number;
    contentReady: boolean;
    full: { percent: number; done: number; total: number } | null;
    next: { kind: "lesson" | "exercise" | "assessment"; title: string; stage: string | null; link: string } | null;
  } | null;
  hasCompletedSkill: boolean;
  todayPlan: { stage: string | null; count: number; items: DashboardRow[] };
  revisions: { overdue: number; dueToday: number; oldest: { topic: string; daysLate: number } | null; nextDueDate: string | null };
  contentUpdates: { count: number; items: DashboardUpdate[] };
  overall: { skillsCompleted: number; skillsFullyCompleted: number; skillsTotal: number; itemsDone: number; itemsTotal: number };
}

const bad = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export async function getDashboard(): Promise<Dashboard> {
  const d = await api.get<unknown>("/dashboard");
  if (!obj(d) || !obj(d.target) || !obj(d.todayPlan) || !Array.isArray(d.todayPlan.items) || !obj(d.revisions) || !obj(d.contentUpdates) || !obj(d.overall)) throw bad();
  return d as unknown as Dashboard;
}

export const targetText = (t: Dashboard["target"]) => (t.daysLeft > 0 ? `${t.daysLeft} ${t.daysLeft === 1 ? "day" : "days"} left` : t.daysLeft === 0 ? "Today" : `${-t.daysLeft} ${t.daysLeft === -1 ? "day" : "days"} past`);
export const targetDate = (t: Dashboard["target"]) => formatDay(t.date);
