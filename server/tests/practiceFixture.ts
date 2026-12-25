import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../src/app";
import type { AppConfig } from "../src/config/env";
import { createCatalogStore } from "../src/content/store";
import { User } from "../src/models/User";
import { AiError, type AiClient, type AiRequest, type AiResponse } from "../src/ai/types";
import { PASSWORD, testConfig } from "./helpers";
import { baseCatalog, makeContentDir } from "./contentFixture";

// Synthetic Practice content (not curriculum): marker strings make leaks easy to detect in any response or outgoing AI payload.
type Any = Record<string, any>;

export const MARK = {
  hint1: "SECRET-HINT-ONE",
  hint2: "SECRET-HINT-TWO",
  hint3: "SECRET-HINT-THREE",
  solution: "SECRET-SOLUTION-BODY",
  solutionLine1: "const total = values.reduce((sum, v) => sum + v, 0);",
  solutionLine2: "return Math.round(total * 100) / 100;",
  solutionLine3: "function addAll(values) { SECRET-SOLUTION-SIGNATURE }",
};
export const SOLUTION_TEXT = `# Reference solution\n\n${MARK.solution}\n\n\`\`\`js\n${MARK.solutionLine3}\n${MARK.solutionLine1}\n${MARK.solutionLine2}\n\`\`\`\n`;
export const ALL_SECRETS = [MARK.hint1, MARK.hint2, MARK.hint3, MARK.solution, "SECRET-SOLUTION-SIGNATURE", MARK.solutionLine1, MARK.solutionLine2];

const exercise = (id: string, type: string, topicIds: string[], extra: Any = {}): Any => ({
  id, skillId: "js", topicIds, type, difficulty: "easy", title: `Exercise ${id}`, prompt: `Requirements for ${id}.`,
  publicTestCases: type === "prediction" ? [] : [{ name: "case", input: "[1,2]", expected: "3" }],
  deliverables: ["answer.js"], estimatedMinutes: 15, mandatory: true, readiness: "published", ...extra,
});
const key = (id: string, solutionPath: string) => ({ exerciseId: id, hints: [`${MARK.hint1} for ${id}`, `${MARK.hint2} for ${id}`, `${MARK.hint3} for ${id}`], solutionPath });

// Three real published exercises (coding, prediction, debugging), one real draft, and one published fixture exercise.
export function practiceCatalog(): Any {
  const c = baseCatalog();
  c.contentVersion = "p-1";
  c.topics[0].exerciseIds = ["ex-c", "ex-x", "ex-y", "ex-d"];
  c.topics[1].exerciseIds = ["ex-f"];
  c.exercises = [
    exercise("ex-c", "coding", ["js.t1"]),
    exercise("ex-x", "prediction", ["js.t1"], { mandatory: false }),
    exercise("ex-y", "debugging", ["js.t1"]),
    exercise("ex-d", "coding", ["js.t1"], { readiness: "draft" }),
    exercise("ex-f", "coding", ["js.fx"], { fixture: true }),
  ];
  c.exerciseKeys = [key("ex-c", "solutions/javascript/ex-c.md"), key("ex-x", "solutions/javascript/ex-x.md"), key("ex-y", "solutions/javascript/ex-y.md"), key("ex-d", "solutions/javascript/ex-d.md"), key("ex-f", "solutions/javascript/ex-f.md")];
  return c;
}

export const practiceFiles = (): Record<string, string> => ({
  "lessons/js/t1.md": "# Real topic\n",
  "lessons/js/fx.md": "# Fixture\n",
  "solutions/javascript/ex-c.md": SOLUTION_TEXT,
  "solutions/javascript/ex-x.md": SOLUTION_TEXT,
  "solutions/javascript/ex-y.md": SOLUTION_TEXT,
  "solutions/javascript/ex-f.md": SOLUTION_TEXT,
});

export const TEST_AI = { enabled: true, apiKey: "test-key-not-real", model: "test-model", baseUrl: "http://ai.test", timeoutMs: 500, dailyLimit: 50, requestsPerMinute: 1000, contextMessages: 4, maxOutputTokens: 100 };

export class FakeAi implements AiClient {
  calls: AiRequest[] = [];
  queue: (AiResponse | Error | ((r: AiRequest) => Promise<AiResponse>))[] = [];
  reply = "Good start. What do you expect the loop to do on the first pass?";
  delayMs = 0;
  async complete(req: AiRequest): Promise<AiResponse> {
    this.calls.push(JSON.parse(JSON.stringify(req)));
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const next = this.queue.shift();
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next(req);
    return next ?? { text: this.reply, promptTokens: 10, completionTokens: 5 };
  }
  failNext(code: "ai_unavailable" | "ai_rate_limited" | "ai_timeout", retryAfter?: number) {
    this.queue.push(new AiError(code, retryAfter));
  }
  get payloads() {
    return this.calls.map((c) => JSON.stringify(c));
  }
}

export interface PracticeEnv {
  app: ReturnType<typeof createApp>;
  ai: FakeAi;
  dir: string;
  cookie: string;
  signIn(email?: string): Promise<string>;
}

export async function setupPractice(opts: { config?: Partial<AppConfig>; ai?: boolean; catalog?: Any; files?: Record<string, string>; fetchImpl?: typeof fetch; clock?: () => Date } = {}): Promise<PracticeEnv> {
  const d = makeContentDir(opts.catalog ?? practiceCatalog(), opts.files ?? practiceFiles());
  const store = createCatalogStore(d.dir, { requireLock: false });
  const loaded = store.reload();
  if (!loaded.ok) throw new Error(`fixture invalid: ${loaded.errors.join("; ")}`);
  const ai = new FakeAi();
  const config = testConfig({ ...(opts.config ?? {}), ai: { ...TEST_AI, ...(opts.config?.ai ?? {}) } } as Partial<AppConfig>);
  const app = createApp(config, { catalog: store, ai: opts.ai === false ? undefined : ai, fetchImpl: opts.fetchImpl, clock: opts.clock });
  const signIn = async (email = "learner@example.test") => {
    const res = await request(app).post("/api/v1/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 200) throw new Error(`login failed for ${email}`);
    return ([] as string[]).concat(res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
  };
  return { app, ai, dir: d.dir, cookie: await signIn(), signIn };
}

export async function createSecondUser(email = "other@example.test") {
  await User.create({ email, passwordHash: await bcrypt.hash(PASSWORD, 4) });
  return email;
}
