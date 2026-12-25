import { api, type ApiFailure } from "./api";

// R3 interview practice (a learning activity: no scores, no gates). Answers are saved by the server before the AI is called, so a failed
// request is retried by resending the same clientMessageId.
export interface InterviewSession {
  id: string;
  skillId: string;
  skillTitle: string;
  priority: "P0" | "P1" | "P2";
  startLevel: number;
  maxLevel: number;
  status: "active" | "finished";
  awaiting: "begin" | "answer" | "closed";
  answers: number;
  hintsUsed: number;
  maxAnswers: number;
  maxHintsPerQuestion: number;
  feedback: { summary: string; strengths: string[]; gaps: string[]; suggestions: string[]; topicsToRevisit: string[] } | null;
  startedAt: string | null;
  finishedAt: string | null;
}
export interface InterviewMessage {
  seq: number;
  role: "interviewer" | "learner";
  kind: "begin" | "question" | "followup" | "answer" | "hint_request" | "hint" | "closing";
  content: string;
  difficulty: number | null;
  status: "ok" | "failed";
  createdAt: string | null;
}
export interface Eligibility {
  skills: { id: string; title: string; priority: "P0" | "P1" | "P2"; levels: number[] }[];
  lockedCount: number;
  activeSession: InterviewSession | null;
  aiAvailable: boolean;
}

const bad = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const enc = encodeURIComponent;

export async function getEligibility(): Promise<Eligibility> {
  const d = await api.get<unknown>("/interviews/eligibility");
  if (!obj(d) || !Array.isArray(d.skills)) throw bad();
  return d as unknown as Eligibility;
}
export async function listInterviews(): Promise<InterviewSession[]> {
  const d = await api.get<unknown>("/interviews");
  if (!obj(d) || !Array.isArray(d.sessions)) throw bad();
  return d.sessions as InterviewSession[];
}
export async function createInterview(skillId: string, level: number): Promise<InterviewSession> {
  const d = await api.post<unknown>("/interviews", { skillId, level });
  if (!obj(d) || !obj(d.session)) throw bad();
  return d.session as unknown as InterviewSession;
}
export async function getInterview(id: string): Promise<{ session: InterviewSession; messages: InterviewMessage[]; aiAvailable: boolean }> {
  const d = await api.get<unknown>(`/interviews/${enc(id)}`);
  if (!obj(d) || !obj(d.session) || !Array.isArray(d.messages)) throw bad();
  return d as unknown as { session: InterviewSession; messages: InterviewMessage[]; aiAvailable: boolean };
}
export async function sendInterviewStep(id: string, action: "begin" | "answer" | "hint", clientMessageId: string, content?: string): Promise<{ session: InterviewSession; messages: InterviewMessage[] }> {
  const d = await api.post<unknown>(`/interviews/${enc(id)}/messages`, { action, clientMessageId, ...(content !== undefined ? { content } : {}) });
  if (!obj(d) || !obj(d.session) || !Array.isArray(d.messages)) throw bad();
  return d as unknown as { session: InterviewSession; messages: InterviewMessage[] };
}
export async function finishInterview(id: string): Promise<InterviewSession> {
  const d = await api.post<unknown>(`/interviews/${enc(id)}/finish`, {});
  if (!obj(d) || !obj(d.session)) throw bad();
  return d.session as unknown as InterviewSession;
}
export const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `m-${Date.now()}-${Math.random().toString(36).slice(2)}`);
export const levelLabel = (n: number) => `Level ${n}`;
