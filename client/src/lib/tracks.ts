import { api, type ApiFailure } from "./api";

// R4 experience and R5 communication tracks: authored learning, authored questions, written-answer evaluation.
export type Kind = "experience" | "communication";
export type Ownership = "professional" | "collaborative" | "ai_assisted" | "independent_rebuild" | "general";
export interface TrackList {
  kind: Kind;
  aiAvailable: boolean;
  tracks: {
    id: string;
    title: string;
    summary: string | null;
    fixture: boolean;
    units: { id: string; title: string; ownership: Ownership; completed: boolean }[];
    questions: { id: string; title: string; ownership: Ownership; unlocked: boolean; unitIds: string[]; attempts: number; lastScore: number | null }[];
  }[];
}
export interface TrackUnit {
  id: string;
  title: string;
  ownership: Ownership;
  fixture: boolean;
  track: { id: string; kind: Kind; title: string };
  markdown: string;
  completed: boolean;
  completedAt: string | null;
  previous: { id: string; title: string } | null;
  next: { id: string; title: string } | null;
}
export interface Evaluation {
  score: number;
  dimensions: Record<string, number | null>;
  summary: string;
  mistakes: string[];
  improvements: string[];
}
export interface Submission {
  id: string;
  attempt: number;
  answer: string;
  status: "pending" | "evaluated";
  createdAt: string | null;
  evaluatedAt: string | null;
  evaluation: Evaluation | null;
  referenceAnswer: string | null;
}
export interface TrackQuestion {
  id: string;
  title: string;
  prompt: string;
  ownership: Ownership;
  fixture: boolean;
  track: { id: string; kind: Kind; title: string };
  units: { id: string; title: string; completed: boolean }[];
  unlocked: boolean;
  maxAnswerChars: number;
  aiAvailable: boolean;
  submissions: Submission[];
}

const bad = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const enc = encodeURIComponent;

export async function getTrackList(kind: Kind): Promise<TrackList> {
  const d = await api.get<unknown>(`/tracks/kinds/${kind}`);
  if (!obj(d) || !Array.isArray(d.tracks)) throw bad();
  return d as unknown as TrackList;
}
const unitOf = (d: unknown): TrackUnit => {
  if (!obj(d) || !obj(d.unit) || typeof d.unit.markdown !== "string") throw bad();
  return d.unit as unknown as TrackUnit;
};
export const getTrackUnit = async (id: string) => unitOf(await api.get<unknown>(`/tracks/units/${enc(id)}`));
export const completeTrackUnit = async (id: string) => unitOf(await api.put<unknown>(`/tracks/units/${enc(id)}/completion`, { confirmed: true }));
export const undoTrackUnit = async (id: string) => unitOf(await api.delete<unknown>(`/tracks/units/${enc(id)}/completion`, { confirmed: true }));
export async function getTrackQuestion(id: string): Promise<TrackQuestion> {
  const d = await api.get<unknown>(`/tracks/questions/${enc(id)}`);
  if (!obj(d) || !obj(d.question) || !Array.isArray(d.question.submissions)) throw bad();
  return d.question as unknown as TrackQuestion;
}
export async function submitTrackAnswer(questionId: string, clientSubmissionId: string, answer: string): Promise<Submission> {
  const d = await api.post<unknown>(`/tracks/questions/${enc(questionId)}/submissions`, { clientSubmissionId, answer });
  if (!obj(d) || !obj(d.submission)) throw bad();
  return d.submission as unknown as Submission;
}

export const OWNERSHIP_LABEL: Record<Ownership, string> = {
  professional: "Professional work",
  collaborative: "Collaborative work",
  ai_assisted: "AI-assisted work",
  independent_rebuild: "Independent rebuild",
  general: "General",
};
export const DIMENSION_LABEL: Record<string, string> = {
  accuracy: "Technical accuracy",
  completeness: "Completeness",
  relevance: "Relevance",
  language: "Grammar and vocabulary",
  structure: "Structure and clarity",
  professional: "Professional communication",
  ownership: "Ownership accuracy",
};
