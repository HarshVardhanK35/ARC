import { Router } from "express";
import type { AppConfig } from "../config/env";
import type { CatalogStore } from "../content/store";
import { curriculumDto, lessonDto } from "../content/project";
import { protect } from "../middleware/protect";
import { sendError } from "../utils/errors";

// Authenticated, read-only content endpoints. Unknown, draft and validated-but-unpublished content is a plain 404.
export function contentRouter(config: AppConfig, store: CatalogStore): Router {
  const router = Router();
  const auth = protect(config);

  router.get("/curriculum", auth, (_req, res) => {
    res.json(curriculumDto(store.snapshot()));
  });

  router.get("/topics/:topicId/lesson", auth, (req, res) => {
    const dto = lessonDto(store.snapshot(), String(req.params.topicId));
    if (!dto) return sendError(req, res, 404, "not_found", "Lesson not found");
    res.json(dto);
  });

  return router;
}
