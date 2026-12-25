import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../config/env";
import { ModelError, type ModelService } from "../ai/models";
import { protect } from "../middleware/protect";
import { sendError } from "../utils/errors";

// AI model settings for the single learner. Responses never contain the API key (only whether one is configured).
export function settingsRouter(config: AppConfig, models: ModelService): Router {
  const router = Router();
  router.use(protect(config));

  router.get("/ai", async (req, res) => {
    const sel = await models.selected();
    const base = { keyConfigured: !!config.ai.apiKey, selectedModel: sel.id, source: sel.source, defaultModel: config.ai.model ?? null };
    if (!config.ai.apiKey) return void res.json({ ...base, models: [], excluded: [], selectedStatus: "no_key", discoveryError: null });
    try {
      const all = await models.discover(req.query.refresh === "1");
      const usable = all.filter((m) => m.compatible);
      const found = sel.id ? all.find((m) => m.id === sel.id) : undefined;
      const selectedStatus = !sel.id ? "none" : !found ? "not_listed" : found.compatible ? "ok" : "incompatible";
      res.json({ ...base, models: usable, excluded: all.filter((m) => !m.compatible).map((m) => ({ id: m.id, reason: m.reason })), selectedStatus, discoveryError: null });
    } catch (e) {
      res.json({ ...base, models: [], excluded: [], selectedStatus: "unknown", discoveryError: e instanceof ModelError ? e.message : "Could not load the model list." });
    }
  });

  router.put("/ai/model", async (req, res) => {
    const body = z.object({ model: z.string().min(1).max(120) }).strict().safeParse(req.body);
    if (!body.success) return sendError(req, res, 400, "invalid_input", "Invalid input");
    try {
      const m = await models.select(body.data.model);
      res.json({ selectedModel: m.id, source: "setting" });
    } catch (e) {
      if (e instanceof ModelError) return sendError(req, res, e.status, e.code, e.message);
      throw e;
    }
  });
  return router;
}
