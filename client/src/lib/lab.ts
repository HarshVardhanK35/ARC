import { api, type ApiFailure } from "./api";

// R6 Independent Rebuild Lab. Self-attested work in the learner's own editor: ARC never receives, runs or reviews code.
export type Category = "castwise" | "company-1" | "general";
export type LabStatus = "not_started" | "in_progress" | "completed";
export interface SkillRef { id: string; title: string; status: string; link: string }
export interface LabListItem {
  id: string; title: string; category: Category; project: string; order: number; difficulty: string; estimatedMinutes: number;
  status: LabStatus; checksDone: number; hintsUnlocked: number; retryCount: number; completedBefore: boolean; fixture: boolean; recommended: boolean; warningCount: number;
  skills: { id: string; title: string }[];
}
export interface LabList {
  items: LabListItem[];
  summary: { category: Category; label: string; total: number; completed: number; unpublished: number; projects: { project: string; total: number; completed: number }[] }[];
  recommendedId: string | null;
  aiAvailable: boolean;
  skills: { id: string; title: string }[];
}
export interface LabEvaluation { score: number; dimensions: Record<string, number | null>; summary: string; mistakes: string[]; improvements: string[]; strengths?: string[]; gaps?: string[] }
export interface LabSubmission { id: string; attempt: number; explanation: string; status: "pending" | "evaluated"; createdAt: string | null; evaluatedAt: string | null; evaluation: LabEvaluation | null }
export type CheckKey = "independent" | "testing" | "debugging" | "requirementChange" | "explanation";
export interface LabExercise {
  id: string; title: string; category: Category; categoryLabel: string; project: string; order: number; difficulty: string; estimatedMinutes: number; fixture: boolean;
  objective: string; requirements: string; constraints: string[]; expectedBehaviour: string;
  testScenarios: { kind: "positive" | "negative" | "edge"; name: string; description: string; expected: string }[];
  debuggingGuidance: string; requirementChange: string; explanationInstructions: string;
  skills: SkillRef[]; warnings: { prerequisites: SkillRef[]; dependencies: { id: string; title: string }[] };
  state: { status: LabStatus; checks: Record<CheckKey, boolean>; hintsUnlocked: number; retryCount: number; completionCount: number; lastCompletedAt: string | null };
  checkLabels: Record<CheckKey, string>;
  hints: string[]; solution: string | null; solutionUnlocked: boolean; canComplete: boolean; missing: CheckKey[];
  submissions: LabSubmission[]; maxExplanationChars: number; aiAvailable: boolean;
}

const bad = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const enc = encodeURIComponent;
const exerciseOf = (d: unknown): LabExercise => {
  if (!obj(d) || !obj(d.exercise) || !Array.isArray(d.exercise.hints)) throw bad();
  return d.exercise as unknown as LabExercise;
};

export async function getLabList(f: { category?: string; skill?: string; status?: string } = {}): Promise<LabList> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
  const d = await api.get<unknown>(`/lab/exercises${q.toString() ? `?${q}` : ""}`);
  if (!obj(d) || !Array.isArray(d.items) || !Array.isArray(d.summary)) throw bad();
  return d as unknown as LabList;
}
export const getLabExercise = async (id: string) => exerciseOf(await api.get<unknown>(`/lab/exercises/${enc(id)}`));
export const setLabCheck = async (id: string, check: Exclude<CheckKey, "explanation">, value: boolean) => exerciseOf(await api.put<unknown>(`/lab/exercises/${enc(id)}/checks`, { check, value }));
export const unlockLabHint = async (id: string, level: number) => exerciseOf(await api.post<unknown>(`/lab/exercises/${enc(id)}/hints/next`, { level }));
export const completeLab = async (id: string) => exerciseOf(await api.post<unknown>(`/lab/exercises/${enc(id)}/complete`, { confirmed: true }));
export const retryLab = async (id: string) => exerciseOf(await api.post<unknown>(`/lab/exercises/${enc(id)}/retry`, {}));
export async function submitLabExplanation(id: string, clientSubmissionId: string, explanation: string): Promise<{ submission: LabSubmission; exercise: LabExercise }> {
  const d = await api.post<unknown>(`/lab/exercises/${enc(id)}/submissions`, { clientSubmissionId, explanation });
  if (!obj(d) || !obj(d.submission)) throw bad();
  return { submission: d.submission as unknown as LabSubmission, exercise: exerciseOf(d) };
}

// Fallback names only; the server sends the real display names (they come from the private content).
export const CATEGORY_LABEL: Record<Category, string> = { castwise: "CastWise rebuilds", "company-1": "Company 1 rebuilds", general: "General engineering" };
export const DIMENSION_LABEL: Record<string, string> = {
  accuracy: "Technical accuracy", completeness: "Completeness and relevance", reasoning: "Implementation reasoning and internal understanding", testing: "Testing and debugging explanation",
  requirementChange: "Requirement-change reasoning", decisions: "Engineering decisions and trade-offs", clarity: "Clarity of communication",
};
export const SKILL_STATUS: Record<string, string> = { not_started: "Not started", active: "Active", completed: "Completed" };
