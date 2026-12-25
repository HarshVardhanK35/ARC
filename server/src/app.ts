import fs from "node:fs";
import path from "node:path";
import express, { NextFunction, Request, Response } from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import type { AppConfig } from "./config/env";
import { requestId } from "./middleware/requestId";
import { originCheck } from "./middleware/originCheck";
import { healthRouter } from "./routes/health";
import { authRouter } from "./routes/auth";
import { contentRouter } from "./routes/content";
import { practiceRouter } from "./routes/practice";
import type { AiClient } from "./ai/types";
import { createModelService } from "./ai/models";
import { settingsRouter } from "./routes/settings";
import { progressRouter } from "./routes/progress";
import { scheduleRouter } from "./routes/schedule";
import { interviewsRouter } from "./routes/interviews";
import { tracksRouter } from "./routes/tracks";
import { labRouter } from "./routes/lab";
import type { CatalogStore } from "./content/store";
import { sendError } from "./utils/errors";

export interface AppDeps {
  catalog?: CatalogStore; // loaded content catalog; content and practice endpoints are mounted only when provided
  ai?: AiClient; // Groq client; absent = the AI coach answers 503 and everything else works
  fetchImpl?: typeof fetch; // model discovery only (tests)
  clock?: () => Date; // revisions and the plan (tests)
  clientDir?: string | null; // built React app: when set, Express serves it (static assets and the SPA fallback) next to the API
}

export function createApp(config: AppConfig, deps: AppDeps = {}) {
  const app = express();
  app.disable("x-powered-by");
  if (config.nodeEnv === "production") app.set("trust proxy", 1);

  app.use(requestId);
  // upgrade-insecure-requests only in production (HTTPS); locally the app is served over plain http.
  const prod = config.nodeEnv === "production";
  app.use(helmet(prod ? {} : { contentSecurityPolicy: { useDefaults: true, directives: { "upgrade-insecure-requests": null } } }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  const models = createModelService(config, deps.fetchImpl);
  const api = express.Router();
  api.use(originCheck(config.allowedOrigins));
  api.use("/health", healthRouter);
  api.use("/auth", authRouter(config));
  if (deps.catalog) {
    api.use("/", contentRouter(config, deps.catalog));
    api.use("/", progressRouter(config, deps.catalog));
    api.use("/", scheduleRouter(config, deps.catalog, deps.clock));
    api.use("/practice", practiceRouter(config, deps.catalog, models, deps.ai));
    api.use("/interviews", interviewsRouter(config, deps.catalog, models, deps.ai));
    api.use("/tracks", tracksRouter(config, deps.catalog, models, deps.ai));
    api.use("/lab", labRouter(config, deps.catalog, models, deps.ai));
  }
  api.use("/settings", settingsRouter(config, models));
  api.use((req, res) => sendError(req, res, 404, "not_found", "Not found"));
  app.use("/api/v1", api);

  // The production frontend. Only the client build directory is served, never the content or any other folder. Unknown /api paths are not
  // intercepted (they fall through to the JSON 404 below); a missing file with an extension is a plain 404, not the SPA shell.
  const clientDir = deps.clientDir ?? config.clientDir;
  if (clientDir) {
    const index = path.join(clientDir, "index.html");
    if (!fs.existsSync(index)) throw new Error("The client build is missing (client/dist/index.html): run the client build before starting the server");
    app.use(
      express.static(clientDir, {
        index: false,
        dotfiles: "ignore",
        maxAge: "1y",
        immutable: true,
        setHeaders: (res, file) => {
          if (file.endsWith(".html")) res.setHeader("Cache-Control", "no-cache");
        },
      })
    );
    app.get(/^\/(?!api(\/|$)).*/, (req, res, next) => {
      if (path.extname(req.path)) return next();
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(index);
    });
  }

  app.use((req, res) => sendError(req, res, 404, "not_found", "Not found"));

  // Last stop: log where it happened, never the body, query or error message (submissions may contain private text).
  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    const known = error as { type?: string; name?: string; stack?: string; status?: unknown; statusCode?: unknown };
    // Client errors raised by Express or its middleware (a malformed URL encoding is a 400 URIError, a bad JSON body or an oversize body likewise) keep their
    // 4xx status. Anything without a client-error status, including every genuine failure of our own code, stays a 500.
    const raised = Number(known.status ?? known.statusCode);
    const clientStatus = Number.isInteger(raised) && raised >= 400 && raised < 500 ? raised : null;
    const status = known.type === "entity.parse.failed" ? 400 : known.type === "entity.too.large" ? 413 : clientStatus ?? 500;
    console.log(
      JSON.stringify({
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        status,
        name: known.name ?? "Error",
        where: (known.stack ?? "").split("\n").slice(1, 4).map((l) => l.trim()),
      })
    );
    if (res.headersSent) return next(error);
    sendError(req, res, status, status === 500 ? "server_error" : "invalid_request", status === 500 ? "Something went wrong" : "Invalid request");
  });

  return app;
}
