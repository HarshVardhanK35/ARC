import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { AppConfig } from "../config/env";
import type { CatalogStore } from "../content/store";
import type { AiClient } from "../ai/types";
import type { ModelService } from "../ai/models";
import { protect } from "../middleware/protect";
import { CATEGORIES, completeLab, labDetail, listLab, nextHint, retryLab, setCheck, submitExplanation } from "../lab/service";
import { ProgressError } from "../progress/service";
import { sendError } from "../utils/errors";

const ID = /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/;
const listQuery = z.object({ category: z.enum(CATEGORIES).optional(), skill: z.string().regex(ID).max(80).optional(), status: z.enum(["not_started", "in_progress", "completed"]).optional() }).strict();
const checkBody = z.object({ check: z.enum(["independent", "testing", "debugging", "requirementChange"]), value: z.boolean() }).strict();
const hintBody = z.object({ level: z.number().int().min(1).max(3) }).strict();
const confirmBody = z.object({ confirmed: z.literal(true) }).strict();
const submitBody = z.object({ clientSubmissionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/), explanation: z.string().min(1).max(6000) }).strict();

// R6 Lab. Every query is filtered by the authenticated user; only published exercises exist for the learner; state changes are atomic
// conditional updates. No endpoint here touches curriculum progress, revisions or the plan.
export function labRouter(config: AppConfig, store: CatalogStore, models: ModelService, ai?: AiClient): Router {
  const router = Router();
  router.use(protect(config));
  const uid = (req: Request) => req.userId as string;
  const limiter = rateLimit({
    windowMs: 60_000, limit: config.ai.requestsPerMinute, keyGenerator: (req) => (req as Request).userId ?? "anonymous", standardHeaders: true, legacyHeaders: false,
    handler: (req, res) => sendError(req, res, 429, "rate_limited", "Too many requests. Wait a moment and try again."),
  });
  const aiAvailable = async () => !!ai && config.ai.enabled && !!(await models.selected()).id;
  const idOf = (req: Request) => {
    const p = z.string().regex(ID).max(100).safeParse(req.params.id);
    if (!p.success) throw new ProgressError(404, "not_found", "Exercise not found");
    return p.data;
  };
  // Conflicts return the refreshed exercise so the client can show the current state.
  const guard = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (!(e instanceof ProgressError)) throw e;
      const exercise = e.status === 409 ? await labDetail(uid(req), store.snapshot(), idOf(req), await aiAvailable()).catch(() => undefined) : undefined;
      res.status(e.status).json({ error: { code: e.code, message: e.message, requestId: req.requestId }, detail: e.extra ?? null, exercise });
    }
  };
  const detail = async (req: Request) => ({ exercise: await labDetail(uid(req), store.snapshot(), idOf(req), await aiAvailable()) });

  router.get("/exercises", guard(async (req, res) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) return void sendError(req, res, 400, "invalid_input", "Invalid input");
    res.json(await listLab(uid(req), store.snapshot(), q.data, await aiAvailable()));
  }));
  router.get("/exercises/:id", guard(async (req, res) => void res.json(await detail(req))));
  router.put("/exercises/:id/checks", guard(async (req, res) => {
    const b = checkBody.safeParse(req.body);
    if (!b.success) return void sendError(req, res, 400, "invalid_input", "Invalid input");
    await setCheck(uid(req), store.snapshot(), idOf(req), b.data.check, b.data.value, new Date());
    res.json(await detail(req));
  }));
  router.post("/exercises/:id/hints/next", guard(async (req, res) => {
    const b = hintBody.safeParse(req.body);
    if (!b.success) return void sendError(req, res, 400, "invalid_input", "Invalid input");
    await nextHint(uid(req), store.snapshot(), idOf(req), b.data.level, new Date());
    res.json(await detail(req));
  }));
  router.post("/exercises/:id/complete", guard(async (req, res) => {
    if (!confirmBody.safeParse(req.body).success) return void sendError(req, res, 400, "confirmation_required", "Confirm that all five checks are true");
    await completeLab(uid(req), store.snapshot(), idOf(req), new Date());
    res.json(await detail(req));
  }));
  router.post("/exercises/:id/retry", guard(async (req, res) => {
    await retryLab(uid(req), store.snapshot(), idOf(req), new Date());
    res.json(await detail(req));
  }));
  router.post("/exercises/:id/submissions", limiter, guard(async (req, res) => {
    const b = submitBody.safeParse(req.body);
    if (!b.success) return void sendError(req, res, 400, "invalid_input", "Invalid input");
    const r = await submitExplanation({ userId: uid(req), snapshot: store.snapshot(), config, ai, models, now: new Date() }, idOf(req), b.data.clientSubmissionId, b.data.explanation);
    const exercise = (await detail(req)).exercise;
    if (r.ok) return void res.json({ submission: r.submission, exercise });
    res.status(r.status).json({ error: { code: r.code, message: r.message, retryAfterSeconds: r.retryAfterSeconds, requestId: req.requestId }, submission: r.submission, exercise });
  }));
  return router;
}
