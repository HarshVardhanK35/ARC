import type { Types } from "mongoose";
import crypto from "node:crypto";
import type { AppConfig } from "../config/env";
import type { Snapshot } from "../content/loader";
import type { ModelService } from "../ai/models";
import type { AiClient } from "../ai/types";
import { callAi } from "../ai/engine";
import { BEGIN_EXTRA, FEEDBACK_EXTRA, MAX_ANSWERS, MAX_ANSWER_CHARS, MAX_HINTS_PER_QUESTION, NEXT_EXTRA, hintExtra, interviewSystem, parseFeedback, parseHint, parseTurn, transcript, wrapAnswer, type StudiedScope } from "../ai/interview";
import { sanitizeLearnerText } from "../ai/context";
import { InterviewMessage, type InterviewMessageLean } from "../models/InterviewMessage";
import { InterviewSession, type InterviewSessionLean } from "../models/InterviewSession";
import { ProgressError, evaluateSkill, loadLearner } from "../progress/service";

// R3: skill-adaptive AI interview practice. A learning activity: it never changes progress, gates or scores. Unlock = the skill's
// progression milestone is complete (P0: full syllabus; P1/P2: Job Readiness, which is the stored completed status).
export const MAX_LEVEL = { P0: 3, P1: 2, P2: 1 } as const;
const MAX_MESSAGES = 120;
const isDuplicate = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: number }).code === 11000;
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export const messageDto = (m: InterviewMessageLean) => ({ seq: m.seq, role: m.role, kind: m.kind, content: m.content, difficulty: m.difficulty ?? null, status: m.status, createdAt: iso(m.createdAt) });
export const sessionDto = (x: InterviewSessionLean) => ({
  id: String(x._id), skillId: x.skillId, skillTitle: x.skillTitle, priority: x.priority, startLevel: x.startLevel, maxLevel: x.maxLevel, status: x.status, awaiting: x.awaiting,
  answers: x.answers, hintsUsed: x.hintsUsed, maxAnswers: MAX_ANSWERS, maxHintsPerQuestion: MAX_HINTS_PER_QUESTION, feedback: x.feedback ?? null, startedAt: iso(x.createdAt), finishedAt: iso(x.finishedAt),
});

export async function eligibility(userId: string, s: Snapshot) {
  const L = await loadLearner(userId, s);
  const skills = [...s.catalog.skills].sort((a, b) => a.order - b.order);
  const unlocked = skills.filter((k) => evaluateSkill(s, k, L).status === "completed").map((k) => ({ id: k.id, title: k.title, priority: k.priority, levels: Array.from({ length: MAX_LEVEL[k.priority] }, (_, i) => i + 1) }));
  const active = await InterviewSession.findOne({ userId, status: "active" }).lean<InterviewSessionLean>();
  return { skills: unlocked, lockedCount: skills.length - unlocked.length, activeSession: active ? sessionDto(active) : null };
}

export async function listSessions(userId: string) {
  const rows = await InterviewSession.find({ userId }).sort({ createdAt: -1 }).limit(50).lean<InterviewSessionLean[]>();
  return rows.map(sessionDto);
}

export async function createSession(userId: string, s: Snapshot, skillId: string, level: number) {
  const skill = s.catalog.skills.find((k) => k.id === skillId);
  if (!skill) throw new ProgressError(404, "not_found", "Skill not found");
  const L = await loadLearner(userId, s);
  if (evaluateSkill(s, skill, L).status !== "completed") throw new ProgressError(409, "skill_not_completed", "Interview practice unlocks when this skill's milestone is completed.");
  const max = MAX_LEVEL[skill.priority];
  if (level < 1 || level > max) throw new ProgressError(400, "level_not_available", `This skill offers levels 1 to ${max}.`);
  const active = await InterviewSession.findOne({ userId, status: "active" }).lean<InterviewSessionLean>();
  if (active) throw new ProgressError(409, "interview_active", "Finish your current interview first.", { sessionId: String(active._id) });
  try {
    const doc = await InterviewSession.create({ userId, skillId, skillTitle: skill.title, priority: skill.priority, startLevel: level, maxLevel: max });
    return sessionDto(doc.toObject() as unknown as InterviewSessionLean);
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    const again = await InterviewSession.findOne({ userId, status: "active" }).lean<InterviewSessionLean>();
    throw new ProgressError(409, "interview_active", "Finish your current interview first.", { sessionId: again ? String(again._id) : null });
  }
}

export async function sessionDetail(userId: string, id: string) {
  const x = await findSession(userId, id);
  const msgs = await InterviewMessage.find({ userId, sessionId: x._id }).sort({ seq: 1 }).lean<InterviewMessageLean[]>();
  return { session: sessionDto(x), messages: msgs.map(messageDto) };
}

async function findSession(userId: string, id: string): Promise<InterviewSessionLean> {
  const ok = /^[a-f0-9]{24}$/.test(id);
  const x = ok ? await InterviewSession.findOne({ _id: id, userId }).lean<InterviewSessionLean>() : null;
  if (!x) throw new ProgressError(404, "not_found", "Interview not found");
  return x;
}

// Bounded scope: titles and short key concepts of the topics the learner studied in this skill. No lesson bodies, no other skills.
function scopeFor(s: Snapshot, skillId: string, title: string, completed: Set<string>): StudiedScope {
  const topics = s.catalog.topics.filter((t) => t.skillId === skillId && !t.fixture && t.readiness === "published").sort((a, b) => a.order - b.order);
  const studied = topics.filter((t) => completed.has(t.id));
  return { skillTitle: title, topics: (studied.length ? studied : topics).map((t) => ({ title: t.title, keyConcepts: s.revisionContent.get(t.id)?.keyConcepts ?? null })) };
}

export type StepResult =
  | { ok: true; session: ReturnType<typeof sessionDto>; messages: ReturnType<typeof messageDto>[] }
  | { ok: false; status: number; code: string; message: string; retryAfterSeconds?: number; session?: ReturnType<typeof sessionDto>; messages?: ReturnType<typeof messageDto>[] };

type Ctx = { userId: string; snapshot: Snapshot; config: AppConfig; ai?: AiClient; models: ModelService; now: Date };
const fail = (status: number, code: string, message: string, extra: Partial<Extract<StepResult, { ok: false }>> = {}): Extract<StepResult, { ok: false }> => ({ ok: false, status, code, message, ...extra });

// Takes the session's in-flight lock; the caller must release it.
async function lock(sessionId: unknown, userId: string, now: Date, config: AppConfig) {
  const until = new Date(now.getTime() + config.ai.timeoutMs + 5000);
  return InterviewSession.findOneAndUpdate({ _id: sessionId, userId, $or: [{ inflightUntil: { $exists: false } }, { inflightUntil: null }, { inflightUntil: { $lt: now } }] }, { $set: { inflightUntil: until } }, { new: true }).lean<InterviewSessionLean>();
}
const release = (sessionId: unknown) => InterviewSession.updateOne({ _id: sessionId }, { $unset: { inflightUntil: "" } });
const nextSeq = async (sessionId: unknown) => ((await InterviewSession.findOneAndUpdate({ _id: sessionId }, { $inc: { messageSeq: 1 } }, { new: true }).lean<InterviewSessionLean>())?.messageSeq ?? 1);

export async function interviewStep(c: Ctx, sessionId: string, input: { action: "begin" | "answer" | "hint"; clientMessageId: string; content?: string }): Promise<StepResult> {
  const { userId, snapshot: s, config, now } = c;
  const found = await findSession(userId, sessionId);
  if (found.status === "finished") return fail(409, "interview_finished", "This interview is finished.", { session: sessionDto(found) });
  const text = input.action === "answer" ? sanitizeLearnerText(input.content ?? "") : input.action === "begin" ? "Start the interview." : "Hint requested.";
  if (input.action === "answer" && (text.length < 1 || text.length > MAX_ANSWER_CHARS)) return fail(400, "invalid_input", `An answer must be 1 to ${MAX_ANSWER_CHARS} characters.`);
  const session = await lock(found._id, userId, now, config);
  if (!session) return fail(409, "busy", "The interviewer is already working on your last message.");

  try {
    const hash = sha(`${input.action}:${text}`);
    let learner = await InterviewMessage.findOne({ sessionId: found._id, clientMessageId: input.clientMessageId }).lean<InterviewMessageLean>();
    const retried = !!learner;
    if (learner) {
      if (learner.contentHash !== hash) return fail(409, "id_reused", "That message id was already used for different text.");
      const reply = await InterviewMessage.findOne({ sessionId: found._id, inReplyTo: learner.seq }).lean<InterviewMessageLean>();
      if (reply) return { ok: true, session: sessionDto(session), messages: [messageDto(learner), messageDto(reply)] }; // already answered: no AI call
    } else {
      if (input.action === "begin" && session.awaiting !== "begin") return fail(409, "not_expected", "The interview has already started.", { session: sessionDto(session) });
      if (input.action !== "begin" && session.awaiting === "begin") return fail(409, "not_expected", "Start the interview first.", { session: sessionDto(session) });
      if (session.awaiting === "closed") return fail(409, "not_expected", "That was the last question. Finish the interview to get your feedback.", { session: sessionDto(session) });
      if ((await InterviewMessage.countDocuments({ sessionId: found._id })) >= MAX_MESSAGES) return fail(409, "interview_full", "This interview is full. Finish it to get your feedback.", { session: sessionDto(session) });
      if (input.action === "hint") {
        const all = await InterviewMessage.find({ sessionId: found._id, status: "ok" }).sort({ seq: 1 }).lean<InterviewMessageLean[]>();
        const q = [...all].reverse().find((m) => m.kind === "question" || m.kind === "followup");
        const used = all.filter((m) => m.kind === "hint_request" && m.seq > (q?.seq ?? 0)).length;
        if (used >= MAX_HINTS_PER_QUESTION) return fail(409, "hints_used_up", `All ${MAX_HINTS_PER_QUESTION} hints for this question are used.`, { session: sessionDto(session) });
      }
      const seq = await nextSeq(found._id);
      const kind = input.action === "begin" ? "begin" : input.action === "answer" ? "answer" : "hint_request";
      learner = (await InterviewMessage.create({ userId, sessionId: found._id, seq, role: "learner", kind, content: text, status: "failed", clientMessageId: input.clientMessageId, contentHash: hash })).toObject() as unknown as InterviewMessageLean;
    }
    const failedLearner = [messageDto(learner)];
    const rows = await InterviewMessage.find({ sessionId: found._id, status: "ok", seq: { $lt: learner.seq } }).sort({ seq: 1 }).lean<InterviewMessageLean[]>();

    // The last answer of the interview needs no model call: the learner is pointed to the feedback.
    if (input.action === "answer" && session.answers + 1 >= MAX_ANSWERS) {
      const reply = await saveReply(found._id, userId, learner.seq, { kind: "closing", content: "That was the last question. Finish the interview to get your feedback." });
      await InterviewSession.updateOne({ _id: found._id }, { $inc: { answers: 1 }, $set: { awaiting: "closed" } });
      await InterviewMessage.updateOne({ _id: learner._id }, { $set: { status: "ok" } });
      return { ok: true, session: sessionDto((await findSession(userId, sessionId))), messages: [messageDto({ ...learner, status: "ok" }), messageDto(reply)] };
    }

    const L = await loadLearner(userId, s);
    const completed = new Set([...L.topics.values()].filter((t) => t.state === "completed").map((t) => t.topicId));
    const scope = scopeFor(s, session.skillId, session.skillTitle, completed);
    let system: string;
    let messages: { role: "user" | "assistant"; content: string }[];
    if (input.action === "begin") {
      system = interviewSystem(scope, session.startLevel, session.maxLevel, 0, BEGIN_EXTRA);
      messages = [{ role: "user", content: "Please begin the interview." }];
    } else if (input.action === "answer") {
      system = interviewSystem(scope, session.startLevel, session.maxLevel, session.answers, NEXT_EXTRA);
      messages = [...transcript(rows, config.ai.contextMessages), { role: "user", content: wrapAnswer(text) }];
    } else {
      const q = [...rows].reverse().find((m) => m.kind === "question" || m.kind === "followup");
      const n = rows.filter((m) => m.kind === "hint_request" && m.seq > (q?.seq ?? 0)).length + 1;
      system = interviewSystem(scope, session.startLevel, session.maxLevel, session.answers, hintExtra(q?.content ?? "", n));
      messages = [{ role: "user", content: `Please give me hint ${n}.` }];
    }
    const out = await callAi({ userId, scope: `interview:${String(found._id)}`, config, ai: c.ai, models: c.models, now, retry: retried, system, messages, what: "The interviewer" });
    if (!out.ok) return fail(out.status, out.code, out.message, { retryAfterSeconds: out.retryAfterSeconds, messages: failedLearner });

    let reply: InterviewMessageLean;
    if (input.action === "hint") {
      const hint = parseHint(out.text);
      if (!hint) return fail(502, "ai_invalid_response", "The interviewer sent an unusable reply. Your request is saved; try again.", { messages: failedLearner });
      reply = await saveReply(found._id, userId, learner.seq, { kind: "hint", content: hint });
      await InterviewSession.updateOne({ _id: found._id }, { $inc: { hintsUsed: 1 } });
    } else {
      const turn = parseTurn(out.text, session.maxLevel);
      if (!turn || (input.action === "begin" && turn.kind !== "question")) return fail(502, "ai_invalid_response", "The interviewer sent an unusable reply. Your message is saved; try again.", { messages: failedLearner });
      reply = await saveReply(found._id, userId, learner.seq, { kind: turn.kind, content: turn.text, difficulty: turn.difficulty });
      await InterviewSession.updateOne({ _id: found._id }, input.action === "begin" ? { $set: { awaiting: "answer" } } : { $inc: { answers: 1 }, $set: { awaiting: "answer" } });
    }
    await InterviewMessage.updateOne({ _id: learner._id }, { $set: { status: "ok" } });
    return { ok: true, session: sessionDto(await findSession(userId, sessionId)), messages: [messageDto({ ...learner, status: "ok" }), messageDto(reply)] };
  } finally {
    await release(found._id);
  }
}

// Stores the reply once: a concurrent duplicate returns the stored one (unique inReplyTo), and counters are then not applied twice.
async function saveReply(sessionId: Types.ObjectId, userId: string, inReplyTo: number, r: { kind: InterviewMessageLean["kind"]; content: string; difficulty?: number }): Promise<InterviewMessageLean> {
  try {
    const seq = await nextSeq(sessionId);
    return (await InterviewMessage.create({ userId, sessionId, seq, role: "interviewer", kind: r.kind, content: r.content, difficulty: r.difficulty, status: "ok", inReplyTo })).toObject() as unknown as InterviewMessageLean;
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    return (await InterviewMessage.findOne({ sessionId, inReplyTo }).lean<InterviewMessageLean>()) as InterviewMessageLean;
  }
}

// Ends the interview and produces detailed feedback. Idempotent: a finished interview returns its stored feedback; a failed attempt can be repeated.
export async function finishInterview(c: Ctx, sessionId: string): Promise<StepResult> {
  const { userId, snapshot: s, config, now } = c;
  const found = await findSession(userId, sessionId);
  if (found.status === "finished") return { ok: true, session: sessionDto(found), messages: [] };
  const session = await lock(found._id, userId, now, config);
  if (!session) return fail(409, "busy", "The interviewer is already working on this interview.");
  try {
    const rows = await InterviewMessage.find({ sessionId: found._id, status: "ok" }).sort({ seq: 1 }).lean<InterviewMessageLean[]>();
    const answered = rows.some((m) => m.kind === "answer");
    let feedback: InterviewSessionLean["feedback"] = null;
    if (answered) {
      const L = await loadLearner(userId, s);
      const completed = new Set([...L.topics.values()].filter((t) => t.state === "completed").map((t) => t.topicId));
      const scope = scopeFor(s, session.skillId, session.skillTitle, completed);
      const dialogue = rows.filter((m) => ["question", "followup", "answer", "hint"].includes(m.kind)).map((m) => (m.role === "learner" ? `Candidate: ${wrapAnswer(m.content)}` : m.kind === "hint" ? `Interviewer (hint given): ${m.content}` : `Interviewer: ${m.content}`)).join("\n\n");
      const hintNote = `Hints used: ${session.hintsUsed}.`;
      const out = await callAi({
        userId, scope: `interview:${String(found._id)}`, config, ai: c.ai, models: c.models, now, retry: false,
        system: interviewSystem(scope, session.startLevel, session.maxLevel, session.answers, FEEDBACK_EXTRA),
        messages: [{ role: "user", content: `Interview transcript (oldest first). ${hintNote}\n\n${dialogue.slice(-9000)}\n\nGive the final feedback now.` }],
        maxTokens: Math.max(config.ai.maxOutputTokens, 1000), what: "The interviewer",
      });
      if (!out.ok) return fail(out.status, out.code, out.message, { retryAfterSeconds: out.retryAfterSeconds });
      feedback = parseFeedback(out.text);
      if (!feedback) return fail(502, "ai_invalid_response", "The feedback could not be prepared. Your interview is saved; try finishing again.");
    }
    await InterviewSession.updateOne({ _id: found._id, status: "active" }, { $set: { status: "finished", finishedAt: now, feedback } });
    return { ok: true, session: sessionDto(await findSession(userId, sessionId)), messages: [] };
  } finally {
    await release(found._id);
  }
}
