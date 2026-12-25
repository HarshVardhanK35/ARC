import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createGroqClient } from "../src/ai/groq";
import { AiError } from "../src/ai/types";
import { formatReport, summarizeByModel } from "../src/ai/usageReport";
import { AiRequestLog, type AiRequestLogLean } from "../src/models/AiRequestLog";
import { AiUsage } from "../src/models/AiUsage";
import { AppSetting } from "../src/models/AppSetting";
import { ExerciseMessage } from "../src/models/ExerciseMessage";
import { resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs } from "./contentFixture";
import { MARK, setupPractice, TEST_AI, type PracticeEnv } from "./practiceFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

let env: PracticeEnv;
beforeEach(async () => {
  env = await setupPractice();
});
const say = (text: string, id: string, e = env) => request(e.app).post("/api/v1/practice/exercises/ex-c/messages").set("Cookie", e.cookie).send({ clientMessageId: id, content: text });
const logs = () => AiRequestLog.find().sort({ createdAt: 1 }).lean<AiRequestLogLean[]>();

describe("per-request usage records", () => {
  it("stores the provider's complete usage, model, outcome, duration and rate-limit headers; reasoning is not added to completion", async () => {
    env.ai.queue.push({ text: "Good question. What do you expect to happen?", promptTokens: 1400, completionTokens: 320, reasoningTokens: 250, totalTokens: 1720, rateLimit: { "x-ratelimit-remaining-tokens": "6280", "x-ratelimit-limit-requests": "100" } });
    expect((await say("How do I start?", "msg-00000001")).status).toBe(200);
    const [l, ...rest] = await logs();
    expect(rest).toHaveLength(0);
    expect(l).toMatchObject({ model: "test-model", exerciseId: "ex-c", status: "ok", retry: false, errorCode: null, promptTokens: 1400, completionTokens: 320, reasoningTokens: 250, totalTokens: 1720, rateLimit: { "x-ratelimit-remaining-tokens": "6280", "x-ratelimit-limit-requests": "100" } });
    expect(typeof l.requestId).toBe("string");
    expect(l.durationMs).toBeGreaterThanOrEqual(0);
    expect(l.createdAt).toBeInstanceOf(Date);
    const usage = await AiUsage.findOne().lean<any>();
    expect(usage).toMatchObject({ requests: 1, promptTokens: 1400, completionTokens: 320 }); // daily aggregation unchanged
  });

  it("stores unavailable measurements as null, never zero", async () => {
    env.ai.queue.push({ text: "Think about it." }); // no usage at all
    await say("hi there", "msg-00000001");
    env.ai.queue.push({ text: "And now?", promptTokens: 50, completionTokens: 10 }); // partial: no reasoning, no total
    await say("another one", "msg-00000002");
    const [a, b] = await logs();
    expect([a.promptTokens, a.completionTokens, a.reasoningTokens, a.totalTokens]).toEqual([null, null, null, null]);
    expect(b).toMatchObject({ promptTokens: 50, completionTokens: 10, reasoningTokens: null, totalTokens: null });
    expect(await AiUsage.findOne().lean<any>()).toMatchObject({ promptTokens: 50, completionTokens: 10 }); // existing sums treat missing as 0
  });

  it("records a filtered reply with its measured tokens", async () => {
    env.ai.queue.push({ text: `Sure: ${MARK.solutionLine1}`, promptTokens: 900, completionTokens: 40, totalTokens: 940 });
    const r = await say("full code please", "msg-00000001");
    expect(r.body.messages.pop().status).toBe("filtered");
    expect(await logs()).toMatchObject([{ status: "filtered", promptTokens: 900, completionTokens: 40, totalTokens: 940 }]);
  });

  it("distinguishes timeout, rate limit, unavailable model and other failures, with null tokens", async () => {
    env.ai.queue.push(new AiError("ai_timeout"), new AiError("ai_rate_limited", 7, { "retry-after": "7", "x-ratelimit-remaining-requests": "0" }), new AiError("ai_model_unavailable"), new AiError("ai_unavailable"));
    for (let i = 1; i <= 4; i++) await say(`message ${i}`, `msg-0000000${i}`);
    const rows = await logs();
    expect(rows.map((r) => [r.status, r.errorCode])).toEqual([["timeout", "ai_timeout"], ["rate_limited", "ai_rate_limited"], ["model_unavailable", "ai_model_unavailable"], ["failed", "ai_unavailable"]]);
    expect(rows.every((r) => r.promptTokens === null && r.completionTokens === null && r.totalTokens === null)).toBe(true);
    expect(rows[1].rateLimit).toEqual({ "retry-after": "7", "x-ratelimit-remaining-requests": "0" });
    expect(rows.every((r) => typeof r.durationMs === "number")).toBe(true);
  });

  it("marks a resend of a failed message as a retry, and returns a stored reply without a new record", async () => {
    env.ai.failNext("ai_timeout");
    await say("same message", "msg-00000001");
    expect((await say("same message", "msg-00000001")).status).toBe(200); // retry: succeeds
    expect((await say("same message", "msg-00000001")).status).toBe(200); // already answered: no Groq call
    expect(env.ai.calls).toHaveLength(2);
    const rows = await logs();
    expect(rows.map((r) => [r.status, r.retry])).toEqual([["timeout", false], ["ok", true]]);
    expect(await ExerciseMessage.countDocuments({ role: "user" })).toBe(1);
    expect(await AiUsage.findOne().lean<any>()).toMatchObject({ requests: 2 });
  });

  it("attributes each request to the model selected at the time", async () => {
    await say("one", "msg-00000001");
    await AppSetting.create({ key: "ai.model", value: "chosen-model" });
    await say("two", "msg-00000002");
    expect((await logs()).map((r) => r.model)).toEqual(["test-model", "chosen-model"]);
    expect(env.ai.calls.map((c) => c.model)).toEqual(["test-model", "chosen-model"]);
  });

  it("writes no record when no Groq call was made (daily cap, no model, busy, invalid)", async () => {
    const small = await setupPractice({ config: { ai: { dailyLimit: 1 } as any } });
    expect((await say("first", "msg-00000001", small)).status).toBe(200);
    expect((await say("second", "msg-00000002", small)).status).toBe(429);
    const none = await setupPractice({ config: { ai: { model: undefined } as any } });
    expect((await say("hello", "msg-00000003", none)).body.error.code).toBe("ai_no_model");
    expect((await say("", "msg-00000004")).status).toBe(400);
    expect(await AiRequestLog.countDocuments()).toBe(1);
    expect(TEST_AI.dailyLimit).toBeGreaterThan(1);
  });

  it("never stores prompts, learner text, replies or keys", async () => {
    env.ai.queue.push({ text: "REPLY-TEXT-MARKER", promptTokens: 10, completionTokens: 5 });
    await say("LEARNER-TEXT-MARKER", "msg-00000001");
    const raw = JSON.stringify(await AiRequestLog.find().lean());
    for (const secret of ["LEARNER-TEXT-MARKER", "REPLY-TEXT-MARKER", TEST_AI.apiKey, MARK.hint1, MARK.solution, "learner_message"]) expect(raw).not.toContain(secret);
  });

  it("a failure to write the record does not interrupt coaching or repeat the Groq call", async () => {
    const spy = vi.spyOn(AiRequestLog, "create").mockRejectedValue(new Error("db down"));
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await say("hello coach", "msg-00000001");
    expect(r.status).toBe(200);
    expect(env.ai.calls).toHaveLength(1);
    expect(log.mock.calls.flat().join(" ")).toContain("ai_usage_record_failed");
    expect(log.mock.calls.flat().join(" ")).not.toContain("hello coach");
    spy.mockRestore();
    log.mockRestore();
  });
});

describe("Groq client usage metadata", () => {
  const client = (body: unknown, headers: Record<string, string> = {}, status = 200) =>
    createGroqClient({ apiKey: "k", baseUrl: "http://g.test", fetchImpl: (async () => new Response(JSON.stringify(body), { status, headers })) as unknown as typeof fetch });
  const req = { system: "s", messages: [{ role: "user" as const, content: "hi" }], maxTokens: 10, timeoutMs: 500, model: "m" };

  it("reads prompt, completion, reasoning and total tokens and keeps only rate-limit headers", async () => {
    const out = await client({ choices: [{ message: { content: "r" } }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, completion_tokens_details: { reasoning_tokens: 12 } } }, { "x-ratelimit-remaining-tokens": "7000", "set-cookie": "no=1", "content-type": "application/json" }).complete(req);
    expect(out).toMatchObject({ promptTokens: 10, completionTokens: 20, reasoningTokens: 12, totalTokens: 30, rateLimit: { "x-ratelimit-remaining-tokens": "7000" } });
    expect(JSON.stringify(out.rateLimit)).not.toContain("cookie");
  });
  it("leaves absent values undefined and rejects invalid ones", async () => {
    const out = await client({ choices: [{ message: { content: "r" } }], usage: { prompt_tokens: 10, completion_tokens: -3 } }).complete(req);
    expect(out).toMatchObject({ promptTokens: 10, completionTokens: undefined, reasoningTokens: undefined, totalTokens: undefined, rateLimit: undefined });
  });
  it("attaches rate-limit headers to provider errors", async () => {
    const e = await client({}, { "retry-after": "5", "x-ratelimit-remaining-requests": "0" }, 429).complete(req).catch((x) => x);
    expect(e).toMatchObject({ code: "ai_rate_limited", retryAfterSeconds: 5, rateLimit: { "retry-after": "5", "x-ratelimit-remaining-requests": "0" } });
  });
});

describe("usage report", () => {
  const row = (over: Partial<AiRequestLogLean>): AiRequestLogLean => ({ requestId: "r", exerciseId: "e", model: "m-a", promptTokens: null, completionTokens: null, reasoningTokens: null, totalTokens: null, status: "ok", errorCode: null, retry: false, durationMs: 100, rateLimit: null, createdAt: new Date("2026-12-23T10:00:00Z"), ...over });
  const rows = [
    row({ promptTokens: 1000, completionTokens: 200, reasoningTokens: 150, totalTokens: 1200 }),
    row({ promptTokens: 2000, completionTokens: 400, totalTokens: 2400, createdAt: new Date("2026-12-23T11:00:00Z") }),
    row({ status: "timeout", errorCode: "ai_timeout", retry: true }),
    row({ model: "m-b", status: "filtered", promptTokens: 500, completionTokens: 50, totalTokens: 550 }),
  ];
  it("averages and sums only measured values and counts the unavailable ones", () => {
    const [a, b] = summarizeByModel(rows);
    expect(a).toMatchObject({ model: "m-a", requests: 3, retries: 1, byStatus: { ok: 2, timeout: 1 } });
    expect(a.stats.promptTokens).toEqual({ measured: 2, unavailable: 1, sum: 3000, avg: 1500 });
    expect(a.stats.reasoningTokens).toEqual({ measured: 1, unavailable: 2, sum: 150, avg: 150 });
    expect(b.stats.reasoningTokens).toEqual({ measured: 0, unavailable: 1, sum: null, avg: null });
    expect(b.byStatus).toEqual({ filtered: 1 });
  });
  it("prints n/a for unavailable values and notes that reasoning is inside completion", () => {
    const text = formatReport(rows, 10).join("\n");
    expect(text).toContain("n/a");
    expect(text).toContain("already included in completion tokens");
    expect(text).toContain("Recent requests (4 of 4)");
    expect(text).toMatch(/reasoning tokens\s+measured 1, unavailable 2, sum 150, avg 150/);
    expect(formatReport(rows, 2).join("\n")).toContain("Recent requests (2 of 4)");
  });
});
