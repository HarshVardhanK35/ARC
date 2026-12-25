import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AppConfig } from "../config/env";
import type { CatalogStore } from "../content/store";
import { protect } from "../middleware/protect";
import { buildDashboard } from "../progress/dashboard";
import { buildPlan, moveTask, resetTask } from "../progress/plan";
import { completeRevision, revisionDetail, revisionList, revisionSummary, rescheduleRevision } from "../progress/revisions";
import { ProgressError } from "../progress/service";
import { sendError } from "../utils/errors";

// Phase 4 Batch 2: revisions and the daily plan. Every query is filtered by the authenticated user. "today" is computed on the server
// in fixed IST; clients only send explicit calendar dates.
const confirmBody = z.object({ confirmed: z.literal(true) }).strict();
const dateBody = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict();
const listQuery = z.object({ upcoming: z.enum(["all"]).optional(), skill: z.string().max(100).optional() }).strict();

export function scheduleRouter(config: AppConfig, store: CatalogStore, clock: () => Date = () => new Date()): Router {
  const router = Router();
  router.use(["/revisions", "/plan", "/dashboard"], protect(config));
  const uid = (req: Request) => req.userId as string;
  const guard = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof ProgressError) return void res.status(e.status).json({ error: { code: e.code, message: e.message, requestId: req.requestId }, detail: e.extra ?? null });
      throw e;
    }
  };

  router.get("/revisions/summary", guard(async (req, res) => void res.json(await revisionSummary(uid(req), store.snapshot(), clock()))));
  router.get("/revisions", guard(async (req, res) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) return void sendError(req, res, 400, "invalid_input", "Invalid input");
    res.json(await revisionList(uid(req), store.snapshot(), clock(), { all: q.data.upcoming === "all", skill: q.data.skill }));
  }));
  router.get("/revisions/:id", guard(async (req, res) => void res.json({ revision: await revisionDetail(uid(req), store.snapshot(), String(req.params.id), clock()) })));
  router.post("/revisions/:id/complete", guard(async (req, res) => {
    if (!confirmBody.safeParse(req.body).success) return void sendError(req, res, 400, "confirmation_required", "Confirm that you completed this revision");
    await completeRevision(uid(req), String(req.params.id), clock());
    res.json({ revision: await revisionDetail(uid(req), store.snapshot(), String(req.params.id), clock()) });
  }));
  router.post("/revisions/:id/reschedule", guard(async (req, res) => {
    const b = dateBody.safeParse(req.body);
    if (!b.success) return void sendError(req, res, 400, "invalid_input", "Invalid date");
    await rescheduleRevision(uid(req), String(req.params.id), b.data.date, clock());
    res.json({ revision: await revisionDetail(uid(req), store.snapshot(), String(req.params.id), clock()) });
  }));

  router.get("/dashboard", guard(async (req, res) => void res.json(await buildDashboard(uid(req), store.snapshot(), clock()))));
  router.get("/plan", guard(async (req, res) => void res.json(await buildPlan(uid(req), store.snapshot(), clock()))));
  router.put("/plan/tasks/:key/reschedule", guard(async (req, res) => {
    const b = dateBody.safeParse(req.body);
    if (!b.success) return void sendError(req, res, 400, "invalid_input", "Invalid date");
    await moveTask(uid(req), store.snapshot(), String(req.params.key), b.data.date, clock());
    res.json(await buildPlan(uid(req), store.snapshot(), clock()));
  }));
  router.delete("/plan/tasks/:key/reschedule", guard(async (req, res) => {
    await resetTask(uid(req), String(req.params.key));
    res.json(await buildPlan(uid(req), store.snapshot(), clock()));
  }));
  return router;
}
