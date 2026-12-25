import { api, isApiFailure, type ApiFailure } from "./api";

// Shapes returned by /api/v1/practice/*. Practical completion is self-attested; no scores or mastery exist.
export type ExerciseType = "coding" | "debugging" | "prediction";
export type ExerciseStatus = "not_started" | "in_progress" | "completed";

export interface ExerciseState {
  status: ExerciseStatus;
  hintsUnlocked: number;
  retryCount: number;
  completedBefore: boolean;
  completionCount?: number;
  lastCompletedAt: string | null;
  lastActivityAt: string | null;
  startedAt?: string | null;
}

interface Placement {
  skill: { id: string; title: string };
  topics: { id: string; title: string; order: number; lessonAvailable: boolean }[];
}

export interface ExerciseListItem extends Placement {
  id: string;
  title: string;
  type: ExerciseType;
  difficulty: string;
  estimatedMinutes: number;
  mandatory: boolean;
  fixture: boolean;
  state: ExerciseState;
}

export interface ExerciseDetail extends Placement {
  id: string;
  title: string;
  type: ExerciseType;
  difficulty: string;
  prompt: string;
  starterCode: string | null;
  publicTestCases: { name: string; input: string; expected: string }[];
  deliverables: string[];
  estimatedMinutes: number;
  mandatory: boolean;
  fixture: boolean;
  state: ExerciseState;
  hints: { level: number; text: string }[];
  hintsTotal: number;
  solution: { markdown: string } | null;
  solutionUnlocked: boolean;
  ai: { available: boolean };
  contentVersion: string;
}

export interface Rollup {
  total: number;
  completed: number;
  percent: number;
}
export interface Summary {
  overall: Rollup;
  mandatory: Rollup;
  byType: ({ id: string } & Rollup)[];
  bySkill: ({ id: string; title: string } & Rollup)[];
  byTopic: ({ id: string; title: string; skillId: string | null } & Rollup)[];
  hintUses: number;
  retries: number;
  lastActivityAt: string | null;
}

export interface ChatMessage {
  seq: number;
  role: "user" | "assistant";
  content: string;
  status: "ok" | "failed" | "filtered";
  clientMessageId?: string;
  inReplyTo?: number;
  createdAt: string;
}

export interface ListFilters {
  skill?: string;
  topic?: string;
  type?: string;
  status?: string;
}

export const COACH_LIMIT = 4000;
const P = "/practice";
const enc = encodeURIComponent;

const bad = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function filterQuery(f: ListFilters): string {
  const q = new URLSearchParams();
  for (const k of ["skill", "topic", "type", "status"] as const) if (f[k]) q.set(k, f[k] as string);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export async function listExercises(f: ListFilters): Promise<ExerciseListItem[]> {
  const d = await api.get<unknown>(`${P}/exercises${filterQuery(f)}`);
  if (!obj(d) || !Array.isArray(d.exercises)) throw bad();
  return d.exercises as ExerciseListItem[];
}

export async function getSummary(): Promise<Summary> {
  const d = await api.get<unknown>(`${P}/summary`);
  if (!obj(d) || !obj(d.summary) || !Array.isArray(d.summary.byTopic)) throw bad();
  return d.summary as unknown as Summary;
}

const exerciseOf = (d: unknown): ExerciseDetail => {
  if (!obj(d) || !obj(d.exercise) || typeof d.exercise.id !== "string") throw bad();
  return d.exercise as unknown as ExerciseDetail;
};

export const getExercise = async (id: string) => exerciseOf(await api.get<unknown>(`${P}/exercises/${enc(id)}`));
export const startExercise = async (id: string) => exerciseOf(await api.put<unknown>(`${P}/exercises/${enc(id)}/start`));
export const nextHint = async (id: string, level: number) => exerciseOf(await api.post<unknown>(`${P}/exercises/${enc(id)}/hints/next`, { level }));
export const completeExercise = async (id: string) => exerciseOf(await api.post<unknown>(`${P}/exercises/${enc(id)}/complete`, { confirmed: true }));
export const retryExercise = async (id: string) => exerciseOf(await api.post<unknown>(`${P}/exercises/${enc(id)}/retry`));

export async function getMessages(id: string): Promise<{ messages: ChatMessage[]; aiAvailable: boolean }> {
  const d = await api.get<unknown>(`${P}/exercises/${enc(id)}/messages`);
  if (!obj(d) || !Array.isArray(d.messages)) throw bad();
  return { messages: d.messages as ChatMessage[], aiAvailable: obj(d.ai) ? d.ai.available === true : false };
}

export async function sendMessage(id: string, clientMessageId: string, content: string): Promise<ChatMessage[]> {
  const d = await api.post<unknown>(`${P}/exercises/${enc(id)}/messages`, { clientMessageId, content });
  if (!obj(d) || !Array.isArray(d.messages)) throw bad();
  return d.messages as ChatMessage[];
}

export const clearMessages = async (id: string) => void (await api.delete<unknown>(`${P}/exercises/${enc(id)}/messages`));

// A 409 on a state action carries the refreshed exercise; a failed message send carries the stored messages.
export const refreshedExercise = (e: unknown): ExerciseDetail | null => {
  if (!isApiFailure(e) || !e.body || !obj(e.body.exercise)) return null;
  return e.body.exercise as unknown as ExerciseDetail;
};
export const storedMessages = (e: unknown): ChatMessage[] | null => (isApiFailure(e) && e.body && Array.isArray(e.body.messages) ? (e.body.messages as ChatMessage[]) : null);

// Coach failure kinds the designs show. Anything else becomes a generic "unavailable".
export type CoachProblem = "unavailable" | "rate_limited" | "timeout" | "daily_limit" | "busy" | "full" | "reused" | "network" | "invalid" | "model";
export function coachProblem(e: unknown): { kind: CoachProblem; retryAfterSeconds?: number } {
  if (!isApiFailure(e)) return { kind: "unavailable" };
  switch (e.code) {
    case "ai_rate_limited":
    case "rate_limited":
      return { kind: "rate_limited", retryAfterSeconds: e.retryAfterSeconds };
    case "ai_timeout":
      return { kind: "timeout" };
    case "ai_limit_reached":
      return { kind: "daily_limit" };
    case "ai_model_unavailable":
    case "ai_no_model":
      return { kind: "model" };
    case "busy":
      return { kind: "busy" };
    case "conversation_full":
      return { kind: "full" };
    case "id_reused":
      return { kind: "reused" };
    case "invalid_input":
      return { kind: "invalid" };
    case "network":
      return { kind: "network" };
    default:
      return { kind: "unavailable" };
  }
}
