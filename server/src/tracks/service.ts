import crypto from "node:crypto";
import type { AppConfig } from "../config/env";
import type { Snapshot } from "../content/loader";
import type { ModelService } from "../ai/models";
import type { AiClient } from "../ai/types";
import { sanitizeLearnerText } from "../ai/context";
import { callAi } from "../ai/engine";
import { MAX_ANSWER_CHARS, evaluationMessages, evaluationSystem, parseEvaluation } from "../ai/track";
import { runEvaluation } from "./evaluate";
import { TrackSubmission, type TrackSubmissionLean } from "../models/TrackSubmission";
import { TrackUnitCompletion, type TrackUnitCompletionLean } from "../models/TrackUnitCompletion";
import { ProgressError } from "../progress/service";

// R4 (experience and projects) and R5 (behavioural and communication): authored factual learning, authored questions with hidden reference
// answers, written-answer evaluation by Groq. No scores gate anything; the reference answer is revealed after every successful evaluation.
export type Kind = "experience" | "communication";
const isDuplicate = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: number }).code === 11000;
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const MAX_SUBMISSIONS = 50;

const pub = <T extends { readiness: string }>(xs: T[]) => xs.filter((x) => x.readiness === "published");
const doneUnits = async (userId: string) => new Set((await TrackUnitCompletion.find({ userId, state: "completed" }).lean<TrackUnitCompletionLean[]>()).map((d) => d.unitId));

export async function listTrack(userId: string, s: Snapshot, kind: Kind, aiAvailable: boolean) {
  const c = s.catalog;
  const done = await doneUnits(userId);
  const subs = await TrackSubmission.find({ userId, status: "evaluated" }).select("questionId attempt evaluation").lean<TrackSubmissionLean[]>();
  const best = new Map<string, { attempts: number; last: number | null }>();
  for (const x of subs.sort((a, b) => a.attempt - b.attempt)) best.set(x.questionId, { attempts: (best.get(x.questionId)?.attempts ?? 0) + 1, last: x.evaluation?.score ?? null });
  const tracks = pub(c.learningTracks).filter((t) => t.kind === kind).sort((a, b) => a.order - b.order).map((t) => {
    const units = pub(c.trackUnits).filter((u) => u.trackId === t.id).sort((a, b) => a.order - b.order);
    const questions = pub(c.trackQuestions).filter((q) => q.trackId === t.id);
    return {
      id: t.id, title: t.title, summary: t.summary ?? null, fixture: t.fixture,
      units: units.map((u) => ({ id: u.id, title: u.title, ownership: u.ownership, completed: done.has(u.id) })),
      questions: questions.map((q) => ({ id: q.id, title: q.title, ownership: q.ownership, unlocked: q.unitIds.every((id) => done.has(id)), unitIds: q.unitIds, attempts: best.get(q.id)?.attempts ?? 0, lastScore: best.get(q.id)?.last ?? null })),
    };
  });
  return { kind, tracks, aiAvailable };
}

function publishedUnit(s: Snapshot, id: string) {
  const u = s.catalog.trackUnits.find((x) => x.id === id && x.readiness === "published");
  const track = u && s.catalog.learningTracks.find((t) => t.id === u.trackId && t.readiness === "published");
  const text = u ? s.trackLessons.get(u.id) : undefined;
  if (!u || !track || !text) throw new ProgressError(404, "not_found", "Learning unit not found");
  return { u, track, text };
}

export async function unitDetail(userId: string, s: Snapshot, id: string) {
  const { u, track, text } = publishedUnit(s, id);
  const doc = await TrackUnitCompletion.findOne({ userId, unitId: u.id }).lean<TrackUnitCompletionLean>();
  const siblings = pub(s.catalog.trackUnits).filter((x) => x.trackId === u.trackId).sort((a, b) => a.order - b.order);
  const i = siblings.findIndex((x) => x.id === u.id);
  return {
    id: u.id, title: u.title, ownership: u.ownership, fixture: u.fixture,
    track: { id: track.id, kind: track.kind, title: track.title },
    markdown: text.text,
    completed: doc?.state === "completed", completedAt: doc?.state === "completed" ? iso(doc.completedAt) : null,
    previous: i > 0 ? { id: siblings[i - 1].id, title: siblings[i - 1].title } : null,
    next: i >= 0 && i < siblings.length - 1 ? { id: siblings[i + 1].id, title: siblings[i + 1].title } : null,
  };
}

export async function setUnitCompletion(userId: string, s: Snapshot, id: string, complete: boolean, now: Date) {
  const { u } = publishedUnit(s, id);
  if (complete) {
    await TrackUnitCompletion.updateOne({ userId, unitId: u.id }, { $set: { state: "completed", completedAt: now }, $unset: { undoneAt: "" } }, { upsert: true });
  } else {
    await TrackUnitCompletion.updateOne({ userId, unitId: u.id, state: "completed" }, { $set: { state: "undone", undoneAt: now } });
  }
}

export const submissionDto = (x: TrackSubmissionLean, s: Snapshot) => ({
  id: String(x._id), attempt: x.attempt, answer: x.answer, status: x.status, createdAt: iso(x.createdAt), evaluatedAt: iso(x.evaluatedAt),
  evaluation: x.status === "evaluated" ? x.evaluation : null,
  // The hidden reference answer is revealed only with a successful evaluation, whatever the score.
  referenceAnswer: x.status === "evaluated" ? s.privateTrack.get(x.questionId)?.reference.text ?? null : null,
});

function publishedQuestion(s: Snapshot, id: string) {
  const q = s.catalog.trackQuestions.find((x) => x.id === id && x.readiness === "published");
  const track = q && s.catalog.learningTracks.find((t) => t.id === q.trackId && t.readiness === "published");
  const priv = q ? s.privateTrack.get(q.id) : undefined;
  if (!q || !track || !priv) throw new ProgressError(404, "not_found", "Question not found");
  return { q, track, priv };
}

export async function questionDetail(userId: string, s: Snapshot, id: string, aiAvailable: boolean) {
  const { q, track } = publishedQuestion(s, id);
  const done = await doneUnits(userId);
  const units = q.unitIds.map((uid) => s.catalog.trackUnits.find((u) => u.id === uid)).filter((u): u is NonNullable<typeof u> => !!u);
  const rows = await TrackSubmission.find({ userId, questionId: q.id }).sort({ attempt: 1 }).lean<TrackSubmissionLean[]>();
  return {
    id: q.id, title: q.title, prompt: q.prompt, ownership: q.ownership, fixture: q.fixture,
    track: { id: track.id, kind: track.kind, title: track.title },
    units: units.map((u) => ({ id: u.id, title: u.title, completed: done.has(u.id) })),
    unlocked: units.every((u) => done.has(u.id)),
    maxAnswerChars: MAX_ANSWER_CHARS, aiAvailable,
    submissions: rows.map((r) => submissionDto(r, s)),
  };
}

export type SubmitResult =
  | { ok: true; submission: ReturnType<typeof submissionDto> }
  | { ok: false; status: number; code: string; message: string; retryAfterSeconds?: number; submission?: ReturnType<typeof submissionDto> };

export async function submitAnswer(c: { userId: string; snapshot: Snapshot; config: AppConfig; ai?: AiClient; models: ModelService; now: Date }, questionId: string, clientSubmissionId: string, rawAnswer: string): Promise<SubmitResult> {
  const { userId, snapshot: s } = c;
  const { q, track, priv } = publishedQuestion(s, questionId);
  const done = await doneUnits(userId);
  if (!q.unitIds.every((id) => done.has(id))) return { ok: false, status: 409, code: "learning_incomplete", message: "Complete the associated learning first. Evaluation unlocks afterwards." };
  const r = await runEvaluation(c, {
    key: questionId, clientSubmissionId, rawAnswer, maxChars: MAX_ANSWER_CHARS, what: "The evaluator",
    system: evaluationSystem({ kind: track.kind, trackTitle: track.title, question: q.prompt, ownership: q.ownership, ownershipNote: priv.ownershipNote, reference: priv.reference.text, keyPoints: priv.keyPoints }),
    messages: evaluationMessages, parse: parseEvaluation,
  });
  return r.ok ? { ok: true, submission: submissionDto(r.sub, s) } : { ok: false, status: r.status, code: r.code, message: r.message, retryAfterSeconds: r.retryAfterSeconds, submission: r.sub ? submissionDto(r.sub, s) : undefined };
}
