import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

// An empty value (for example "GROQ_API_KEY=" copied from .env.example) means "not set".
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const text = z.preprocess(blank, z.string().min(1).optional());
const whole = (min: number, max: number, def: number) => z.preprocess(blank, z.coerce.number().int().min(min).max(max).default(def));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5100),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  APP_ORIGIN: z.string().min(1),
  CONTENT_DIR: z.string().min(1).optional(),
  CLIENT_DIST_DIR: z.string().min(1).optional(),
  SERVE_CLIENT: z.preprocess(blank, z.enum(["true", "false"]).optional()),
  // AI coach (Groq). All optional: AI is enabled only when the key and the model are both set. Never logged or returned.
  GROQ_API_KEY: text,
  GROQ_MODEL: text,
  GROQ_BASE_URL: z.preprocess(blank, z.string().url().optional()),
  GROQ_TIMEOUT_MS: whole(1000, 60000, 20000),
  AI_DAILY_LIMIT: whole(1, 10000, 60),
  AI_REQUESTS_PER_MINUTE: whole(1, 600, 20),
  AI_CONTEXT_MESSAGES: whole(1, 30, 8),
  AI_MAX_OUTPUT_TOKENS: whole(64, 4000, 700),
});

// The application root (the public repository): server/src/config and server/dist/config both sit three levels below it.
export const APP_ROOT = path.resolve(__dirname, "..", "..", "..");
export const SAMPLE_CONTENT_DIR = path.join(APP_ROOT, "sample-content");

const inside = (child: string, parent: string) => {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

// Where the content release lives. Production must name its (private) content explicitly and can never fall back to, or point at, the sample
// content. In development and tests the real content next to the application (../content) is used when it exists, otherwise the sample.
export function resolveContentDir(a: { nodeEnv: string; contentDir?: string; appRoot?: string }): { dir: string; source: "env" | "workspace" | "sample" } {
  const root = a.appRoot ?? APP_ROOT;
  const sample = path.join(root, "sample-content");
  if (a.contentDir) {
    const dir = path.resolve(root, a.contentDir);
    if (a.nodeEnv === "production" && inside(dir, sample)) throw new Error("Production must use the private content: CONTENT_DIR points at the sample content");
    return { dir, source: "env" };
  }
  if (a.nodeEnv === "production") throw new Error("CONTENT_DIR is required in production (the private content directory; the sample content is never used in production)");
  const workspace = path.resolve(root, "..", "content");
  return fs.existsSync(path.join(workspace, "catalog.json")) ? { dir: workspace, source: "workspace" } : { dir: sample, source: "sample" };
}

export interface AiConfig {
  enabled: boolean;
  apiKey?: string;
  model?: string;
  baseUrl: string;
  timeoutMs: number;
  dailyLimit: number;
  requestsPerMinute: number;
  contextMessages: number;
  maxOutputTokens: number;
}

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  mongodbUri: string;
  accessSecret: string;
  refreshSecret: string;
  allowedOrigins: string[];
  accessMinutes: number;
  refreshDays: number;
  refreshGraceMs: number;
  loginLimit: number;
  contentDir: string; // catalog.json, release-lock.json and lessons/
  contentSource: "env" | "workspace" | "sample";
  clientDir: string | null; // built React app served by Express (production), or null when the dev server serves it
  ai: AiConfig;
}

// Validates the environment once at startup. Throws a readable error naming the bad variables, never their values.
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment: ${names}`);
  }
  const e = parsed.data;
  if (e.JWT_ACCESS_SECRET === e.JWT_REFRESH_SECRET) {
    throw new Error("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ");
  }
  if (e.NODE_ENV === "production" && (e.JWT_ACCESS_SECRET.length < 32 || e.JWT_REFRESH_SECRET.length < 32)) {
    throw new Error("JWT secrets must be at least 32 characters in production");
  }
  const origins = e.APP_ORIGIN.split(",").map((o) => o.trim()).filter(Boolean);
  if (e.NODE_ENV === "production" && (origins.length === 0 || origins.some((o) => !/^https:\/\/[^/\s]+$/.test(o)))) {
    throw new Error("APP_ORIGIN must be one or more https origins without a path in production (for example https://your-service.onrender.com)");
  }
  const content = resolveContentDir({ nodeEnv: e.NODE_ENV, contentDir: e.CONTENT_DIR });
  const serveClient = (e.SERVE_CLIENT ?? (e.NODE_ENV === "production" ? "true" : "false")) === "true";
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    mongodbUri: e.MONGODB_URI,
    accessSecret: e.JWT_ACCESS_SECRET,
    refreshSecret: e.JWT_REFRESH_SECRET,
    allowedOrigins: origins,
    accessMinutes: 15,
    refreshDays: 30,
    refreshGraceMs: 30_000,
    loginLimit: 10,
    ai: {
      enabled: !!e.GROQ_API_KEY, // the model comes from Settings or GROQ_MODEL (initial default)
      apiKey: e.GROQ_API_KEY,
      model: e.GROQ_MODEL,
      baseUrl: (e.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1").replace(/\/+$/, ""),
      timeoutMs: e.GROQ_TIMEOUT_MS,
      dailyLimit: e.AI_DAILY_LIMIT,
      requestsPerMinute: e.AI_REQUESTS_PER_MINUTE,
      contextMessages: e.AI_CONTEXT_MESSAGES,
      maxOutputTokens: e.AI_MAX_OUTPUT_TOKENS,
    },
    contentDir: content.dir,
    contentSource: content.source,
    clientDir: serveClient ? path.resolve(APP_ROOT, e.CLIENT_DIST_DIR ?? path.join("client", "dist")) : null,
  };
}
