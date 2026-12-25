import crypto from "node:crypto";
import type { AppConfig } from "../config/env";
import type { Snapshot } from "../content/loader";
import { AiUsage } from "../models/AiUsage";
import { AiRequestLog } from "../models/AiRequestLog";
import { ExerciseMessage, type ExerciseMessageLean } from "../models/ExerciseMessage";
import { ExerciseProgress, type ExerciseProgressLean } from "../models/ExerciseProgress";
import { User } from "../models/User";
import { SAFE_REPLY, guardReply } from "../ai/guard";
import { buildChatRequest, sanitizeLearnerText, MAX_LEARNER_MESSAGE_CHARS, type ExerciseContextInput } from "../ai/context";
import { AiError, type AiClient, type AiResponse, type ChatMessage } from "../ai/types";
import type { ModelService } from "../ai/models";
import { ensureProgress, getProgress, hasCompletion, toState } from "./transitions";
import { messageDto, type CatalogExercise } from "./project";

// Exercise-specific AI coach conversation. The learner's message is stored before Groq is called, so it survives any failure;
// resending with the same clientMessageId never duplicates the message or its reply.

export const MAX_CONVERSATION_MESSAGES = 200;

export type MessageDtoShape = ReturnType<typeof messageDto>;
export type ChatResult =
  | { ok: true; messages: MessageDtoShape[] }
  | { ok: false; status: number; code: string; message: string; retryAfterSeconds?: number; messages?: MessageDtoShape[] };

const isDuplicate = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: number }).code === 11000;
const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export function dayKey(now: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

// Atomically reserves one Groq request against the daily cap (no reservation if the cap is reached).
export async function reserveDailyRequest(userId: string, day: string, limit: number): Promise<boolean> {
  try {
    await AiUsage.updateOne({ userId, day, requests: { $lt: limit } }, { $inc: { requests: 1 } }, { upsert: true, setDefaultsOnInsert: false });
    return true;
  } catch (e) {
    if (isDuplicate(e)) return false;
    throw e;
  }
}

function contextFor(s: Snapshot, e: CatalogExercise, progress: ExerciseProgressLean | null): ExerciseContextInput {
  const priv = s.privateExercises.get(e.id);
  const unlocked = toState(progress).hintsUnlocked;
  return {
    title: e.title,
    type: e.type,
    difficulty: e.difficulty,
    prompt: e.prompt,
    deliverables: e.deliverables,
    publicTestCases: e.publicTestCases,
    unlockedHints: (priv?.hints ?? []).slice(0, unlocked),
    lessonMarkdown: e.topicIds.map((t) => s.lessons.get(t)?.text).find((x) => !!x) ?? null,
    // Solution access follows the existence of a completion record, never the current status.
    solutionMarkdown: hasCompletion(progress) && priv ? priv.solution.text : null,
  };
}

export async function sendChatMessage(args: {
  userId: string;
  snapshot: Snapshot;
  exercise: CatalogExercise;
  clientMessageId: string;
  content: string;
  config: AppConfig;
  ai?: AiClient;
  models: ModelService;
  now?: Date;
}): Promise<ChatResult> {
  const { userId, snapshot, exercise, clientMessageId, config, ai, models } = args;
  const now = args.now ?? new Date();
  const exerciseId = exercise.id;
  const content = sanitizeLearnerText(args.content);
  if (content.length < 1 || content.length > MAX_LEARNER_MESSAGE_CHARS) return { ok: false, status: 400, code: "invalid_input", message: "Message must be 1 to 4000 characters" };
  if (!ai || !config.ai.enabled) return { ok: false, status: 503, code: "ai_unavailable", message: "The AI coach is not available right now. Practice, hints and completion still work." };

  await ensureProgress(userId, exerciseId, now);
  const model = (await models.selected()).id;
  if (!model) return { ok: false, status: 503, code: "ai_no_model", message: "No AI model is selected. Choose one in Settings. Practice, hints and completion still work." };
  const lockUntil = new Date(now.getTime() + config.ai.timeoutMs + 5000);
  const locked = await ExerciseProgress.findOneAndUpdate(
    { userId, exerciseId, $or: [{ inflightUntil: { $exists: false } }, { inflightUntil: null }, { inflightUntil: { $lt: now } }] },
    { $set: { inflightUntil: lockUntil } },
    { new: true }
  );
  if (!locked) return { ok: false, status: 409, code: "busy", message: "A reply is already being prepared for this exercise." };

  try {
    const hash = sha256(content);
    let user = await ExerciseMessage.findOne({ userId, exerciseId, clientMessageId }).lean<ExerciseMessageLean>();
    const retried = !!user; // a resend of a stored message whose reply never arrived
    if (user) {
      if (user.contentHash !== hash) return { ok: false, status: 409, code: "id_reused", message: "That message id was already used for different text." };
      const reply = await ExerciseMessage.findOne({ userId, exerciseId, inReplyTo: user.seq }).lean<ExerciseMessageLean>();
      if (reply) return { ok: true, messages: [messageDto(user), messageDto(reply)] }; // already answered: no Groq call
    } else {
      if ((await ExerciseMessage.countDocuments({ userId, exerciseId })) >= MAX_CONVERSATION_MESSAGES) {
        return { ok: false, status: 400, code: "conversation_full", message: "This conversation is full. Clear it to continue." };
      }
      const seq = await nextSeq(userId, exerciseId, now);
      user = (await ExerciseMessage.create({ userId, exerciseId, seq, role: "user", content, status: "failed", clientMessageId, contentHash: hash })).toObject() as ExerciseMessageLean;
    }
    const failedUser = [messageDto(user)];

    const owner = await User.findById(userId).select("timezone").lean<{ timezone?: string }>();
    if (!(await reserveDailyRequest(userId, dayKey(now, owner?.timezone ?? "UTC"), config.ai.dailyLimit))) {
      return { ok: false, status: 429, code: "ai_limit_reached", message: "The daily AI coach limit has been reached. Everything else still works.", messages: failedUser };
    }

    const progress = await getProgress(userId, exerciseId);
    const ctx = contextFor(snapshot, exercise, progress);
    const prior = await ExerciseMessage.find({ userId, exerciseId, seq: { $lt: user.seq }, status: "ok" }).sort({ seq: -1 }).limit(config.ai.contextMessages).lean<ExerciseMessageLean[]>();
    // Keep only answered exchanges (a learner message whose reply was filtered is left out so roles alternate).
    const answered = new Set(prior.filter((m) => m.role === "assistant" && m.inReplyTo).map((m) => m.inReplyTo));
    const history: ChatMessage[] = prior.reverse().filter((m) => m.role === "assistant" || answered.has(m.seq)).map((m) => ({ role: m.role, content: m.content }));
    const request = buildChatRequest(ctx, history, content, config.ai.contextMessages);

    let text: string;
    let usage: { promptTokens?: number; completionTokens?: number };
    let okOut: AiResponse;
    const startedAt = Date.now();
    const logBase = { requestId: crypto.randomUUID(), userId, exerciseId, model, retry: retried };
    try {
      const out = await ai.complete({ ...request, model, maxTokens: config.ai.maxOutputTokens, timeoutMs: config.ai.timeoutMs });
      text = out.text;
      usage = out;
      okOut = out;
    } catch (e) {
      const code = e instanceof AiError ? e.code : "ai_unavailable";
      await recordRequest({ ...logBase, status: code === "ai_timeout" ? "timeout" : code === "ai_rate_limited" ? "rate_limited" : code === "ai_model_unavailable" ? "model_unavailable" : "failed", errorCode: code, durationMs: Date.now() - startedAt, rateLimit: e instanceof AiError ? e.rateLimit : undefined });
      const status = code === "ai_rate_limited" ? 429 : code === "ai_timeout" ? 504 : 503;
      if (code === "ai_model_unavailable") return { ok: false, status, code, message: "The selected AI model is not available. Your message is saved. Choose another model in Settings and resend.", messages: failedUser };
      const message = code === "ai_rate_limited" ? "The AI coach is busy. Try again shortly." : code === "ai_timeout" ? "The AI coach took too long to answer. Your message is saved; try again." : "The AI coach is not available right now. Your message is saved; try again later.";
      return { ok: false, status, code, message, retryAfterSeconds: e instanceof AiError ? e.retryAfterSeconds : undefined, messages: failedUser };
    }

    // Before completion, replies that reproduce the reference solution or contain long code are replaced (best effort; see guard.ts).
    const priv = snapshot.privateExercises.get(exerciseId);
    const verdict = hasCompletion(progress) ? ({ ok: true } as const) : guardReply(text, priv?.solution.text ?? null, [exercise.prompt, exercise.starterCode ?? "", exercise.deliverables.join("\n"), ...(priv?.hints ?? []).slice(0, toState(progress).hintsUnlocked)].join("\n"));
    const replyText = verdict.ok ? text.trim() : SAFE_REPLY;
    const replyStatus = verdict.ok ? "ok" : "filtered";
    if (!verdict.ok) console.log(JSON.stringify({ event: "ai_reply_filtered", reason: verdict.reason, exerciseId }));

    let reply: ExerciseMessageLean;
    try {
      const seq = await nextSeq(userId, exerciseId, now);
      reply = (await ExerciseMessage.create({ userId, exerciseId, seq, role: "assistant", content: replyText, status: replyStatus, inReplyTo: user.seq })).toObject() as ExerciseMessageLean;
    } catch (e) {
      if (!isDuplicate(e)) throw e;
      reply = (await ExerciseMessage.findOne({ userId, exerciseId, inReplyTo: user.seq }).lean<ExerciseMessageLean>()) as ExerciseMessageLean;
    }
    await ExerciseMessage.updateOne({ userId, exerciseId, seq: user.seq }, { $set: { status: "ok" } });
    await recordRequest({ ...logBase, status: replyStatus, durationMs: Date.now() - startedAt, usage: okOut, rateLimit: okOut.rateLimit });
    await AiUsage.updateOne({ userId, day: dayKey(now, owner?.timezone ?? "UTC") }, { $inc: { promptTokens: usage.promptTokens ?? 0, completionTokens: usage.completionTokens ?? 0 } });
    return { ok: true, messages: [messageDto({ ...user, status: "ok" }), messageDto(reply)] };
  } finally {
    await ExerciseProgress.updateOne({ userId, exerciseId }, { $unset: { inflightUntil: "" } });
  }
}

async function nextSeq(userId: string, exerciseId: string, now: Date): Promise<number> {
  const doc = await ExerciseProgress.findOneAndUpdate({ userId, exerciseId }, { $inc: { messageSeq: 1 }, $set: { lastActivityAt: now } }, { new: true }).lean<ExerciseProgressLean>();
  return doc?.messageSeq ?? 1;
}

// Measurement only. A failure to write the record is logged (no content) and never interrupts coaching or repeats the Groq call.
export async function recordRequest(r: { requestId: string; userId: string; exerciseId: string; model: string; retry: boolean; status: "ok" | "filtered" | "failed" | "timeout" | "rate_limited" | "model_unavailable"; errorCode?: string; durationMs: number; usage?: AiResponse; rateLimit?: Record<string, string> }): Promise<void> {
  try {
    await AiRequestLog.create({
      requestId: r.requestId, userId: r.userId, exerciseId: r.exerciseId, model: r.model, retry: r.retry, status: r.status, errorCode: r.errorCode ?? null, durationMs: r.durationMs,
      promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, reasoningTokens: r.usage?.reasoningTokens ?? null, totalTokens: r.usage?.totalTokens ?? null,
      rateLimit: r.rateLimit ?? null,
    });
  } catch {
    console.log(JSON.stringify({ event: "ai_usage_record_failed", exerciseId: r.exerciseId }));
  }
}

export async function listMessages(userId: string, exerciseId: string, after: number, limit: number) {
  const rows = await ExerciseMessage.find({ userId, exerciseId, seq: { $gt: after } }).sort({ seq: 1 }).limit(limit).lean<ExerciseMessageLean[]>();
  return rows.map(messageDto);
}

// Clearing deletes this exercise's messages only; completion, hint and retry records are untouched. Refused while a reply is being prepared.
export async function clearConversation(userId: string, exerciseId: string, now = new Date()): Promise<{ ok: true; deleted: number } | { ok: false }> {
  const progress = await getProgress(userId, exerciseId);
  if (progress?.inflightUntil && new Date(progress.inflightUntil).getTime() > now.getTime()) return { ok: false };
  const r = await ExerciseMessage.deleteMany({ userId, exerciseId });
  return { ok: true, deleted: r.deletedCount ?? 0 };
}
