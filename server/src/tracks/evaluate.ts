import crypto from "node:crypto";
import type { AppConfig } from "../config/env";
import type { ModelService } from "../ai/models";
import type { AiClient } from "../ai/types";
import { callAi } from "../ai/engine";
import { sanitizeLearnerText } from "../ai/context";
import { TrackSubmission, type TrackEvaluation, type TrackSubmissionLean } from "../models/TrackSubmission";

// Shared idempotent written-answer evaluation (R4/R5 track questions and R6 Lab explanations). The answer is stored BEFORE the model is
// called; resending the same clientSubmissionId retries the evaluation without a second submission; a per-submission lock makes concurrent
// duplicates return 409. `key` namespaces the owner of the submission (a question id or "lab:<exerciseId>").
const isDuplicate = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: number }).code === 11000;
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const MAX_SUBMISSIONS = 50;

export type EvalOutcome =
  | { ok: true; sub: TrackSubmissionLean }
  | { ok: false; status: number; code: string; message: string; retryAfterSeconds?: number; sub?: TrackSubmissionLean };
const fail = (status: number, code: string, message: string, extra: { retryAfterSeconds?: number; sub?: TrackSubmissionLean } = {}): EvalOutcome => ({ ok: false, status, code, message, ...extra });

export async function runEvaluation(
  c: { userId: string; config: AppConfig; ai?: AiClient; models: ModelService; now: Date },
  a: { key: string; clientSubmissionId: string; rawAnswer: string; maxChars: number; system: string; messages: (answer: string) => { role: "user" | "assistant"; content: string }[]; parse: (text: string) => TrackEvaluation | null; what: string; maxTokens?: number; onEvaluated?: () => Promise<void> }
): Promise<EvalOutcome> {
  const { userId, config, now } = c;
  const answer = sanitizeLearnerText(a.rawAnswer);
  if (answer.length < 1 || answer.length > a.maxChars) return fail(400, "invalid_input", `An answer must be 1 to ${a.maxChars} characters.`);
  const hash = sha(answer);
  const questionId = a.key;
  let sub = await TrackSubmission.findOne({ userId, questionId, clientSubmissionId: a.clientSubmissionId }).lean<TrackSubmissionLean>();
  const retried = !!sub;
  if (sub) {
    if (sub.answerHash !== hash) return fail(409, "id_reused", "That submission id was already used for a different answer.");
    if (sub.status === "evaluated") return { ok: true, sub }; // already evaluated: no AI call, no duplicate
  } else {
    if ((await TrackSubmission.countDocuments({ userId, questionId })) >= MAX_SUBMISSIONS) return fail(409, "too_many_submissions", "This item has reached its submission limit.");
    for (let attempts = 0; attempts < 3 && !sub; attempts++) {
      const attempt = (await TrackSubmission.countDocuments({ userId, questionId })) + 1;
      try {
        sub = (await TrackSubmission.create({ userId, questionId, clientSubmissionId: a.clientSubmissionId, attempt, answer, answerHash: hash, status: "pending" })).toObject() as unknown as TrackSubmissionLean;
      } catch (e) {
        if (!isDuplicate(e)) throw e;
        const same = await TrackSubmission.findOne({ userId, questionId, clientSubmissionId: a.clientSubmissionId }).lean<TrackSubmissionLean>();
        if (same) sub = same; // a concurrent first send with the same id
      }
    }
    if (!sub) return fail(409, "busy", "Another submission is being saved. Try again.");
  }
  const pending = sub;
  const until = new Date(now.getTime() + config.ai.timeoutMs + 5000);
  const locked = await TrackSubmission.findOneAndUpdate({ _id: pending._id, status: "pending", $or: [{ inflightUntil: { $exists: false } }, { inflightUntil: null }, { inflightUntil: { $lt: now } }] }, { $set: { inflightUntil: until } }, { new: true }).lean<TrackSubmissionLean>();
  if (!locked) {
    const again = await TrackSubmission.findById(pending._id).lean<TrackSubmissionLean>();
    return again?.status === "evaluated" ? { ok: true, sub: again } : fail(409, "busy", "This answer is already being evaluated.", { sub: pending });
  }
  try {
    const out = await callAi({ userId, scope: questionId.startsWith("lab:") ? questionId : `track:${questionId}`, config, ai: c.ai, models: c.models, now, retry: retried, system: a.system, messages: a.messages(answer), maxTokens: Math.max(config.ai.maxOutputTokens, a.maxTokens ?? 900), what: a.what });
    if (!out.ok) return fail(out.status, out.code, out.message, { retryAfterSeconds: out.retryAfterSeconds, sub: pending });
    const evaluation = a.parse(out.text);
    if (!evaluation) return fail(502, "ai_invalid_response", "The evaluation could not be read. Your answer is saved; try again.", { sub: pending });
    const upd = await TrackSubmission.findOneAndUpdate({ _id: pending._id, status: "pending" }, { $set: { status: "evaluated", evaluation, model: out.model, evaluatedAt: now } }, { new: true }).lean<TrackSubmissionLean>();
    if (upd && a.onEvaluated) await a.onEvaluated();
    return { ok: true, sub: upd ?? ((await TrackSubmission.findById(pending._id).lean<TrackSubmissionLean>()) as TrackSubmissionLean) };
  } finally {
    await TrackSubmission.updateOne({ _id: pending._id }, { $unset: { inflightUntil: "" } });
  }
}
