import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { AppConfig } from "../config/env";
import type { CatalogStore } from "../content/store";
import type { Snapshot } from "../content/loader";
import type { AiClient } from "../ai/types";
import type { ModelService } from "../ai/models";
import { recomputeSkillCompletion } from "../progress/service";
import { ExerciseProgress, type ExerciseProgressLean } from "../models/ExerciseProgress";
import { protect } from "../middleware/protect";
import { sendError } from "../utils/errors";
import { clearConversation, listMessages, sendChatMessage } from "../practice/chat";
import { computeSummary } from "../practice/progress";
import { detailDto, findPublished, listItem, publishedExercises, type CatalogExercise } from "../practice/project";
import { completeExercise, getProgress, retryExercise, startExercise, toState, unlockHint, type TransitionResult } from "../practice/transitions";

const ID = /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/;
const idParam = z.string().regex(ID).max(80);
const listQuery = z.object({
  skill: idParam.optional(),
  topic: idParam.optional(),
  type: z.enum(["coding", "debugging", "dsa", "machine-coding", "lld", "hld", "frontend-system-design", "resume-preparation", "prediction"]).optional(),
  status: z.enum(["not_started", "in_progress", "completed"]).optional(),
}).strict(); // unknown keys (for example status[$ne]) are rejected, not ignored
const hintBody = z.object({ level: z.number().int().min(1).max(3) }).strict();
const completeBody = z.object({ confirmed: z.literal(true) }).strict();
const messageBody = z.object({ clientMessageId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/), content: z.string().min(1).max(4000) }).strict();
const afterQuery = z.object({ after: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(200) }).strict();

// Job Readiness Practice. Every query is filtered by the authenticated user; exercise ids are checked against the loaded catalog
// (only published exercises exist for the learner); all state changes are atomic conditional updates.
export function practiceRouter(config: AppConfig, store: CatalogStore, models: ModelService, ai?: AiClient): Router {
  const router = Router();
  router.use(protect(config));
  const aiAvailable = async () => !!ai && config.ai.enabled && !!(await models.selected()).id;

  const messageLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.ai.requestsPerMinute,
    keyGenerator: (req) => (req as Request).userId ?? "anonymous",
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => sendError(req, res, 429, "rate_limited", "Too many messages. Wait a moment and try again."),
  });

  // Resolves the exercise or answers 404 (unknown, draft and validated exercises are indistinguishable).
  function resolve(req: Request, res: Response): { snapshot: Snapshot; exercise: CatalogExercise } | null {
    const parsed = idParam.safeParse(req.params.id);
    const snapshot = store.snapshot();
    const exercise = parsed.success ? findPublished(snapshot, parsed.data) : undefined;
    if (!exercise) {
      sendError(req, res, 404, "not_found", "Exercise not found");
      return null;
    }
    return { snapshot, exercise };
  }
  const invalid = (req: Request, res: Response) => sendError(req, res, 400, "invalid_input", "Invalid input");
  const detail = async (userId: string, snapshot: Snapshot, exercise: CatalogExercise) => detailDto(snapshot, exercise, await getProgress(userId, exercise.id), await aiAvailable());
  const conflict = async (req: Request, res: Response, r: Extract<TransitionResult, { ok: false }>, snapshot: Snapshot, exercise: CatalogExercise) => {
    const aiOn = await aiAvailable();
    const messages: Record<string, string> = {
      hint_out_of_order: "That hint is not the next one. The exercise was refreshed.",
      already_completed: "This exercise is already completed. It was refreshed.",
      not_completed: "This exercise is not completed, so there is nothing to retry. It was refreshed.",
    };
    res.status(409).json({ error: { code: r.code, message: messages[r.code], requestId: req.requestId }, exercise: detailDto(snapshot, exercise, r.doc, aiOn) });
  };

  router.get("/exercises", async (req, res) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) return invalid(req, res);
    const snapshot = store.snapshot();
    const all = publishedExercises(snapshot);
    const docs = await ExerciseProgress.find({ userId: req.userId, exerciseId: { $in: all.map((e) => e.id) } }).lean<ExerciseProgressLean[]>();
    const byId = new Map(docs.map((d) => [d.exerciseId, d]));
    const topicOrder = new Map(snapshot.catalog.topics.map((t) => [t.id, t.order]));
    const skillOrder = new Map(snapshot.catalog.skills.map((k) => [k.id, k.order]));
    const items = all
      .filter((e) => (!q.data.skill || e.skillId === q.data.skill) && (!q.data.topic || e.topicIds.includes(q.data.topic)) && (!q.data.type || e.type === q.data.type))
      .filter((e) => !q.data.status || toState(byId.get(e.id) ?? null).status === q.data.status)
      .sort((a, b) => (skillOrder.get(a.skillId) ?? 0) - (skillOrder.get(b.skillId) ?? 0) || (topicOrder.get(a.topicIds[0]) ?? 0) - (topicOrder.get(b.topicIds[0]) ?? 0) || a.id.localeCompare(b.id))
      .map((e) => listItem(snapshot, e, byId.get(e.id) ?? null));
    res.json({ exercises: items, contentVersion: snapshot.contentVersion });
  });

  router.get("/summary", async (req, res) => {
    const snapshot = store.snapshot();
    const counted = publishedExercises(snapshot).filter((e) => !e.fixture);
    const docs = await ExerciseProgress.find({ userId: req.userId, exerciseId: { $in: counted.map((e) => e.id) } }).lean<ExerciseProgressLean[]>();
    const s = computeSummary(counted.map((e) => ({ id: e.id, type: e.type, skillId: e.skillId, topicIds: e.topicIds, mandatory: e.mandatory })), new Map(docs.map((d) => [d.exerciseId, d])));
    const skillTitle = new Map(snapshot.catalog.skills.map((k) => [k.id, k.title]));
    const topicTitle = new Map(snapshot.catalog.topics.map((t) => [t.id, t.title]));
    const topicSkill = new Map(snapshot.catalog.topics.map((t) => [t.id, t.skillId]));
    res.json({
      summary: {
        overall: s.overall,
        mandatory: s.mandatory,
        byType: s.byType,
        bySkill: s.bySkill.map((x) => ({ ...x, title: skillTitle.get(x.id) ?? x.id })),
        byTopic: s.byTopic.map((x) => ({ ...x, title: topicTitle.get(x.id) ?? x.id, skillId: topicSkill.get(x.id) ?? null })),
        hintUses: s.hintUses,
        retries: s.retries,
        lastActivityAt: s.lastActivityAt,
        firstCompletionDates: s.firstCompletionDates,
      },
      contentVersion: snapshot.contentVersion,
    });
  });

  router.get("/exercises/:id", async (req, res) => {
    const r = resolve(req, res);
    if (r) res.json({ exercise: await detail(req.userId as string, r.snapshot, r.exercise) });
  });

  router.put("/exercises/:id/start", async (req, res) => {
    const r = resolve(req, res);
    if (!r) return;
    await startExercise(req.userId as string, r.exercise.id);
    res.json({ exercise: await detail(req.userId as string, r.snapshot, r.exercise) });
  });

  router.post("/exercises/:id/hints/next", async (req, res) => {
    const r = resolve(req, res);
    if (!r) return;
    const body = hintBody.safeParse(req.body);
    if (!body.success) return invalid(req, res);
    const out = await unlockHint(req.userId as string, r.exercise.id, body.data.level);
    if (!out.ok) return void (await conflict(req, res, out, r.snapshot, r.exercise));
    res.json({ exercise: detailDto(r.snapshot, r.exercise, out.doc, await aiAvailable()) });
  });

  router.post("/exercises/:id/complete", async (req, res) => {
    const r = resolve(req, res);
    if (!r) return;
    if (!completeBody.safeParse(req.body).success) return sendError(req, res, 400, "confirmation_required", "Confirm that you implemented and tested this yourself");
    const out = await completeExercise(req.userId as string, r.exercise.id, r.snapshot.contentVersion);
    if (!out.ok) return void (await conflict(req, res, out, r.snapshot, r.exercise));
    // Phase 4: a completed mandatory exercise may complete the skill. Failure here must never break the exercise response.
    await recomputeSkillCompletion(req.userId as string, r.snapshot, r.exercise.skillId).catch(() => undefined);
    res.json({ exercise: detailDto(r.snapshot, r.exercise, out.doc, await aiAvailable()) });
  });

  router.post("/exercises/:id/retry", async (req, res) => {
    const r = resolve(req, res);
    if (!r) return;
    const out = await retryExercise(req.userId as string, r.exercise.id);
    if (!out.ok) return void (await conflict(req, res, out, r.snapshot, r.exercise));
    res.json({ exercise: detailDto(r.snapshot, r.exercise, out.doc, await aiAvailable()) });
  });

  router.get("/exercises/:id/messages", async (req, res) => {
    const r = resolve(req, res);
    if (!r) return;
    const q = afterQuery.safeParse(req.query);
    if (!q.success) return invalid(req, res);
    res.json({ messages: await listMessages(req.userId as string, r.exercise.id, q.data.after, q.data.limit), ai: { available: await aiAvailable() } });
  });

  router.post("/exercises/:id/messages", messageLimiter, async (req, res) => {
    const r = resolve(req, res);
    if (!r) return;
    const body = messageBody.safeParse(req.body);
    if (!body.success) return invalid(req, res);
    const out = await sendChatMessage({ userId: req.userId as string, snapshot: r.snapshot, exercise: r.exercise, clientMessageId: body.data.clientMessageId, content: body.data.content, config, ai, models });
    if (out.ok) return void res.json({ messages: out.messages });
    if (out.retryAfterSeconds) res.set("Retry-After", String(out.retryAfterSeconds));
    res.status(out.status).json({ error: { code: out.code, message: out.message, requestId: req.requestId, retryAfterSeconds: out.retryAfterSeconds }, messages: out.messages });
  });

  router.delete("/exercises/:id/messages", async (req, res) => {
    const r = resolve(req, res);
    if (!r) return;
    const out = await clearConversation(req.userId as string, r.exercise.id);
    if (!out.ok) return sendError(req, res, 409, "busy", "A reply is being prepared. Try again in a moment.");
    res.json({ deleted: out.deleted });
  });

  return router;
}
