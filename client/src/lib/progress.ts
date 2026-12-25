import { api, isApiFailure, type ApiFailure } from "./api";

// Phase 4 Batch 1: skill progress, activation, lesson and external assessment completion. Rules live on the server; this file only
// carries data and calls. Dates are IST calendar dates; the server sends today so the client never uses the browser time zone.
export type SkillStatus = "not_started" | "active" | "completed";
export type ActivationReason = "already_completed" | "already_active" | "another_skill_active" | "syllabus_not_approved" | "content_not_ready";

export interface Activation {
  allowed: boolean;
  reason?: ActivationReason;
  detail?: { scope?: "job_readiness" | "full"; skillId?: string; title?: string; topicsPublished?: number; topicsTotal?: number; exercisesPending?: number; assessmentsPending?: number } | null;
}
export type Milestone = "core" | "jr" | "extended";
export interface FullProgress {
  percent: number;
  done: number;
  total: number;
  contentReady: boolean;
  topicsPublished: number;
  topicsTotal: number;
  completedAt: string | null;
  pendingUpdates: number;
}
export interface SkillProgress {
  id: string;
  // P0 skills have one milestone (the whole syllabus). P1/P2 (dual) have Job Readiness (the fields below) and Full Syllabus (full).
  priority?: "P0" | "P1" | "P2";
  dual?: boolean;
  full?: FullProgress;
  title: string;
  status: SkillStatus;
  percent: number;
  done: number;
  total: number;
  topicsPublished: number;
  topicsTotal: number;
  syllabusApproved: boolean;
  contentReady: boolean;
  completedAt: string | null;
  activation: Activation;
  pendingUpdates: number;
  prerequisiteWarnings: { id: string; title: string }[];
}
export interface ProgressOverview {
  today: string;
  activeSkillId: string | null;
  skills: SkillProgress[];
  overall: { skillsCompleted: number; skillsTotal: number; itemsDone: number; itemsTotal: number };
}
export type Tag = "content_update" | "reopened" | null;
export interface SkillDetail {
  skill: SkillProgress;
  topics: { id: string; title: string; order: number; published: boolean; state: "not_started" | "completed" | "undone"; tag: Tag; milestone?: Milestone }[];
  updates: { kind: "lesson" | "exercise" | "assessment"; id: string; title: string; reopened: boolean; topicId?: string }[];
}
export interface LessonProgress {
  topicId: string;
  fixture: boolean;
  skill: { id: string; title: string; status?: SkillStatus };
  state?: "not_started" | "completed" | "undone";
  completedAt?: string | null;
  canComplete?: boolean;
  canUndo?: boolean;
  reason?: "skill_not_active" | null;
  tag?: Tag;
  milestone?: Milestone;
  revisions?: { scheduled: number; suspended: boolean; next: string | null };
  prerequisiteWarnings?: { id: string; title: string }[];
}
export interface ExternalAssessment {
  id: string;
  title: string;
  provider: string;
  url: string;
  host: string;
  required: boolean;
  scope: "topic" | "skill";
  skill: { id: string; title: string; order: number };
  topics: { id: string; title: string }[];
  state: "not_started" | "completed";
  completedAt: string | null;
  canComplete: boolean;
  canUndo: boolean;
  reasonDisabled: "skill_not_active" | null;
  milestone?: Milestone;
  pendingUpdate: boolean;
  reopened: boolean;
}

const bad = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const C = { confirmed: true };
const enc = encodeURIComponent;

export async function getProgress(): Promise<ProgressOverview> {
  const d = await api.get<unknown>("/progress");
  if (!obj(d) || !Array.isArray(d.skills)) throw bad();
  return d as unknown as ProgressOverview;
}
export async function getSkillDetail(id: string): Promise<SkillDetail> {
  const d = await api.get<unknown>(`/progress/skills/${enc(id)}`);
  if (!obj(d) || !obj(d.skill)) throw bad();
  return d as unknown as SkillDetail;
}
export const activateSkill = (id: string) => api.put<unknown>(`/progress/skills/${enc(id)}/activate`, {});
export async function getLessonProgress(topicId: string): Promise<LessonProgress> {
  const d = await api.get<unknown>(`/topics/${enc(topicId)}/progress`);
  if (!obj(d) || typeof d.topicId !== "string") throw bad();
  return d as unknown as LessonProgress;
}
export const completeLesson = (id: string) => api.put<unknown>(`/topics/${enc(id)}/lesson-completion`, C);
export const undoLesson = (id: string) => api.delete<unknown>(`/topics/${enc(id)}/lesson-completion`, C);

export async function listAssessments(f: { skill?: string; topic?: string; status?: string }): Promise<ExternalAssessment[]> {
  const q = new URLSearchParams();
  for (const k of ["skill", "topic", "status"] as const) if (f[k]) q.set(k, f[k] as string);
  const d = await api.get<unknown>(`/assessments${q.toString() ? `?${q}` : ""}`);
  if (!obj(d) || !Array.isArray(d.assessments)) throw bad();
  return d.assessments as ExternalAssessment[];
}
export const completeAssessment = (id: string) => api.put<unknown>(`/assessments/${enc(id)}/completion`, C);
export const undoAssessment = (id: string) => api.delete<unknown>(`/assessments/${enc(id)}/completion`, C);

// Server refusals carry a code (and for activation a detail); the client only maps them to wording.
export const failureCode = (e: unknown): string | null => (isApiFailure(e) ? e.code : null);
export const failureDetail = (e: unknown): Activation["detail"] => (isApiFailure(e) && e.body && obj(e.body.detail) ? (e.body.detail as Activation["detail"]) : null);

export function activationText(a: Activation): string | null {
  if (a.allowed || !a.reason) return null;
  const d = a.detail ?? {};
  switch (a.reason) {
    case "another_skill_active":
      return `Complete ${d.title ?? "the active skill"} first`;
    case "syllabus_not_approved":
      return "The Job Readiness syllabus for this skill is not approved yet";
    case "content_not_ready":
      return d.scope === "job_readiness"
        ? `Job Readiness content is still being published: ${d.topicsPublished ?? 0} of ${d.topicsTotal ?? 0} Job Readiness topics published; ${d.exercisesPending ?? 0} required exercises and ${d.assessmentsPending ?? 0} required assessments pending`
        : `Content is still being published: ${d.topicsPublished ?? 0} of ${d.topicsTotal ?? 0} topics published; ${d.exercisesPending ?? 0} required exercises and ${d.assessmentsPending ?? 0} required assessments pending`;
    default:
      return null;
  }
}

export async function getTopicStates(): Promise<Map<string, { state: "not_started" | "completed" | "undone"; tag: Tag; milestone?: Milestone }>> {
  const d = await api.get<unknown>("/progress/topics");
  if (!obj(d) || !Array.isArray(d.topics)) throw bad();
  return new Map((d.topics as { id: string; state: "not_started" | "completed" | "undone"; tag: Tag; milestone?: Milestone }[]).map((t) => [t.id, { state: t.state, tag: t.tag, milestone: t.milestone }]));
}
