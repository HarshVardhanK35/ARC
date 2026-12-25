import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { AppConfig } from "../config/env";
import type { CatalogStore } from "../content/store";
import type { AiClient } from "../ai/types";
import type { ModelService } from "../ai/models";
import { protect } from "../middleware/protect";
import { createSession, eligibility, finishInterview, interviewStep, listSessions, sessionDetail, type StepResult } from "../interviews/service";
import { ProgressError } from "../progress/service";
import { sendError } from "../utils/errors";

const createBody = z.object({ skillId: z.string().regex(/^[a-z0-9]+(?:[-.][a-z0-9]+)*$/).max(80), level: z.number().int().min(1).max(3) }).strict();
const stepBody = z.object({
  action: z.enum(["begin", "answer", "hint"]),
  clientMessageId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  content: z.string().max(4000).optional(),
}).strict();

// R3 interview practice. Every query is filtered by the authenticated user; nothing here changes curriculum progress.
export function interviewsRouter(config: AppConfig, store: CatalogStore, models: ModelService, ai?: AiClient): Router {
  const router = Router();
  router.use(protect(config));
  const uid = (req: Request) => req.userId as string;
  const limiter = rateLimit({
    windowMs: 60_000, limit: config.ai.requestsPerMinute, keyGenerator: (req) => (req as Request).userId ?? "anonymous", standardHeaders: true, legacyHeaders: false,
    handler: (req, res) => sendError(req, res, 429, "rate_limited", "Too many requests. Wait a moment and try again."),
  });
  const guard = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof ProgressError) return void res.status(e.status).json({ error: { code: e.code, message: e.message, requestId: req.requestId }, detail: e.extra ?? null });
      throw e;
    }
  };
  const aiAvailable = async () => !!ai && config.ai.enabled && !!(await models.selected()).id;
  const send = (req: Request, res: Response, r: StepResult) => {
    if (r.ok) return void res.json({ session: r.session, messages: r.messages });
    res.status(r.status).json({ error: { code: r.code, message: r.message, retryAfterSeconds: r.retryAfterSeconds, requestId: req.requestId }, session: r.session, messages: r.messages });
  };
  const ctx = (req: Request) => ({ userId: uid(req), snapshot: store.snapshot(), config, ai, models, now: new Date() });

  router.get("/eligibility", guard(async (req, res) => void res.json({ ...(await eligibility(uid(req), store.snapshot())), aiAvailable: await aiAvailable() })));
  router.get("/", guard(async (req, res) => void res.json({ sessions: await listSessions(uid(req)) })));
  router.post("/", guard(async (req, res) => {
    const b = createBody.safeParse(req.body);
    if (!b.success) return void sendError(req, res, 400, "invalid_input", "Invalid input");
    res.status(201).json({ session: await createSession(uid(req), store.snapshot(), b.data.skillId, b.data.level) });
  }));
  router.get("/:id", guard(async (req, res) => void res.json({ ...(await sessionDetail(uid(req), String(req.params.id))), aiAvailable: await aiAvailable() })));
  router.post("/:id/messages", limiter, guard(async (req, res) => {
    const b = stepBody.safeParse(req.body);
    if (!b.success) return void sendError(req, res, 400, "invalid_input", "Invalid input");
    send(req, res, await interviewStep(ctx(req), String(req.params.id), b.data));
  }));
  router.post("/:id/finish", limiter, guard(async (req, res) => send(req, res, await finishInterview(ctx(req), String(req.params.id)))));
  return router;
}
