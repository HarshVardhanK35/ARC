import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createGroqClient } from "../src/ai/groq";
import { classifyModel } from "../src/ai/models";
import { AiError } from "../src/ai/types";
import { AppSetting } from "../src/models/AppSetting";
import { ExerciseMessage } from "../src/models/ExerciseMessage";
import { resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs } from "./contentFixture";
import { setupPractice, type PracticeEnv } from "./practiceFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

const KEY = "test-key-not-real";
const meta = (id: string, over: Record<string, unknown> = {}) => ({ id, name: id.toUpperCase(), owned_by: "Acme", active: true, context_window: 131072, max_completion_tokens: 8192, input_modalities: ["text"], output_modalities: ["text"], ...over });
const CATALOG = [
  meta("chat-big"),
  meta("chat-small"),
  meta("chat-multimodal", { input_modalities: ["text", "image"] }),
  meta("speech-1", { output_modalities: ["speech"] }),
  meta("whisper-1", { input_modalities: ["audio"], output_modalities: ["transcription"] }),
  meta("tiny-ctx", { context_window: 512 }),
  meta("some-guard-2", { context_window: 8192 }),
  meta("retired", { active: false }),
  meta("no-meta", { input_modalities: undefined, output_modalities: undefined }),
];

let modelCalls: string[];
let modelsResponse: () => Response;
const fetchImpl = (async (url: string, init?: RequestInit) => {
  modelCalls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
  return modelsResponse();
}) as unknown as typeof fetch;
const okModels = () => new Response(JSON.stringify({ data: CATALOG }), { status: 200, headers: { "Content-Type": "application/json" } });

let env: PracticeEnv;
beforeEach(async () => {
  modelCalls = [];
  modelsResponse = okModels;
  env = await setupPractice({ fetchImpl, config: { ai: { model: undefined } as any } });
});

const settings = (cookie = env.cookie) => request(env.app).get("/api/v1/settings/ai").set("Cookie", cookie);
const choose = (model: unknown, extra: Record<string, unknown> = {}) => request(env.app).put("/api/v1/settings/ai/model").set("Cookie", env.cookie).send({ model, ...extra });
const send = (text = "How do I start?", id = "msg-00001") => request(env.app).post("/api/v1/practice/exercises/ex-c/messages").set("Cookie", env.cookie).send({ clientMessageId: id, content: text });

describe("compatibility from provider metadata", () => {
  it("keeps only active text-in/text-out models with a usable context window, and says why others are excluded", () => {
    const by = Object.fromEntries(CATALOG.map((m) => [m.id, classifyModel(m)!]));
    expect(["chat-big", "chat-small", "chat-multimodal"].every((id) => by[id].compatible)).toBe(true);
    expect(by["speech-1"]).toMatchObject({ compatible: false, reason: expect.stringContaining("not text") });
    expect(by["whisper-1"]).toMatchObject({ compatible: false, reason: "does not accept text" });
    expect(by["tiny-ctx"].reason).toContain("below 8192");
    expect(by["some-guard-2"].reason).toContain("safety classifier");
    expect(by["retired"].reason).toBe("not active");
    expect(by["no-meta"].reason).toContain("does not state input and output types");
    expect(classifyModel(null)).toBeNull();
    expect(classifyModel({ name: "no id" })).toBeNull();
  });
});

describe("settings API", () => {
  it("requires sign-in", async () => {
    expect((await request(env.app).get("/api/v1/settings/ai")).status).toBe(401);
    expect((await request(env.app).put("/api/v1/settings/ai/model").send({ model: "chat-big" })).status).toBe(401);
  });

  it("lists compatible models and exclusions, reports no selection, and never contains the key", async () => {
    const r = await settings();
    expect(r.status).toBe(200);
    expect(r.body.models.map((m: any) => m.id)).toEqual(["chat-big", "chat-multimodal", "chat-small"]);
    expect(r.body.models[0]).toMatchObject({ name: "CHAT-BIG", contextWindow: 131072, maxOutputTokens: 8192 });
    expect(r.body.excluded.map((m: any) => m.id)).toContain("whisper-1");
    expect(r.body).toMatchObject({ keyConfigured: true, selectedModel: null, selectedStatus: "none", discoveryError: null });
    expect(r.text).not.toContain(KEY);
  });

  it("caches discovery briefly and refreshes on request", async () => {
    await settings();
    await settings();
    expect(modelCalls).toHaveLength(1);
    await request(env.app).get("/api/v1/settings/ai?refresh=1").set("Cookie", env.cookie);
    expect(modelCalls).toHaveLength(2);
  });

  it("selects a compatible model, persists it, and survives a restart (new app, same database)", async () => {
    const r = await choose("chat-small");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ selectedModel: "chat-small", source: "setting" });
    expect(await AppSetting.countDocuments({ key: "ai.model" })).toBe(1);
    const again = await setupPractice({ fetchImpl, config: { ai: { model: undefined } as any } });
    const s = await request(again.app).get("/api/v1/settings/ai").set("Cookie", again.cookie);
    expect(s.body).toMatchObject({ selectedModel: "chat-small", source: "setting", selectedStatus: "ok" });
    await choose("chat-big");
    expect(await AppSetting.countDocuments({ key: "ai.model" })).toBe(1);
  });

  it("rejects unlisted, incompatible and malformed choices and keeps the previous selection", async () => {
    await choose("chat-big");
    const unknown = await choose("does-not-exist");
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe("invalid_model");
    const audio = await choose("whisper-1");
    expect(audio.status).toBe(400);
    expect(audio.body.error.code).toBe("model_incompatible");
    expect(audio.body.error.message).toContain("does not accept text");
    expect((await choose("")).status).toBe(400);
    expect((await choose(5 as any)).status).toBe(400);
    expect((await choose("chat-small", { key: "x" })).status).toBe(400);
    expect((await settings()).body.selectedModel).toBe("chat-big");
  });

  it("reports a discovery failure without changing the selection or inventing a list", async () => {
    await choose("chat-big");
    modelsResponse = () => new Response("nope", { status: 500 });
    const r = await request(env.app).get("/api/v1/settings/ai?refresh=1").set("Cookie", env.cookie);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ models: [], selectedModel: "chat-big", selectedStatus: "unknown", discoveryError: expect.stringContaining("Could not load") });
    const put = await choose("chat-small");
    expect(put.status).toBe(503);
    expect(put.body.error.code).toBe("models_unavailable");
    expect((await AppSetting.findOne({ key: "ai.model" }).lean())?.value).toBe("chat-big");
  });

  it("flags a stored model that is no longer listed or no longer compatible", async () => {
    await AppSetting.create({ key: "ai.model", value: "gone-model" });
    expect((await settings()).body.selectedStatus).toBe("not_listed");
    await AppSetting.updateOne({ key: "ai.model" }, { value: "speech-1" });
    expect((await request(env.app).get("/api/v1/settings/ai?refresh=1").set("Cookie", env.cookie)).body.selectedStatus).toBe("incompatible");
  });

  it("without a key, says so and offers nothing", async () => {
    const noKey = await setupPractice({ fetchImpl, config: { ai: { apiKey: undefined, enabled: false, model: undefined } as any } });
    const r = await request(noKey.app).get("/api/v1/settings/ai").set("Cookie", noKey.cookie);
    expect(r.body).toMatchObject({ keyConfigured: false, models: [], selectedStatus: "no_key" });
    expect((await request(noKey.app).put("/api/v1/settings/ai/model").set("Cookie", noKey.cookie).send({ model: "chat-big" })).status).toBe(503);
  });
});

describe("the chat uses the selected model and never switches silently", () => {
  it("is unavailable until a model is selected; the message is not stored", async () => {
    const detail = await request(env.app).get("/api/v1/practice/exercises/ex-c").set("Cookie", env.cookie);
    expect(detail.body.exercise.ai.available).toBe(false);
    const r = await send();
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("ai_no_model");
    expect(env.ai.calls).toHaveLength(0);
    expect(await ExerciseMessage.countDocuments()).toBe(0);
  });

  it("sends the stored selection, and a later change applies to the next message", async () => {
    await choose("chat-small");
    expect((await request(env.app).get("/api/v1/practice/exercises/ex-c").set("Cookie", env.cookie)).body.exercise.ai.available).toBe(true);
    expect((await send("first", "msg-0000a")).status).toBe(200);
    await choose("chat-big");
    expect((await send("second", "msg-0000b")).status).toBe(200);
    expect(env.ai.calls.map((c) => c.model)).toEqual(["chat-small", "chat-big"]);
  });

  it("uses GROQ_MODEL as the initial default, and a stored choice overrides it", async () => {
    const withDefault = await setupPractice({ fetchImpl, config: { ai: { model: "env-default" } as any } });
    const post = (e: PracticeEnv, id: string) => request(e.app).post("/api/v1/practice/exercises/ex-c/messages").set("Cookie", e.cookie).send({ clientMessageId: id, content: "hi there" });
    expect((await post(withDefault, "msg-0000d1")).status).toBe(200);
    expect(withDefault.ai.calls[0].model).toBe("env-default");
    await AppSetting.create({ key: "ai.model", value: "chosen" });
    await post(withDefault, "msg-0000d2");
    expect(withDefault.ai.calls[1].model).toBe("chosen");
  });

  it("an unavailable selected model keeps the message, reports it, makes ONE call and does not fall back", async () => {
    await choose("chat-big");
    env.ai.queue.push(new AiError("ai_model_unavailable"));
    const r = await send("will it fall back?");
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("ai_model_unavailable");
    expect(r.body.error.message).toContain("Choose another model in Settings");
    expect(r.body.messages.some((m: any) => m.status === "failed" && m.content === "will it fall back?")).toBe(true);
    expect(env.ai.calls).toHaveLength(1);
    expect((await AppSetting.findOne({ key: "ai.model" }).lean())?.value).toBe("chat-big");
    expect(JSON.stringify(r.body)).not.toContain(KEY);
    // after choosing another model, resending the SAME message id retries it without duplicates
    await choose("chat-small");
    const retry = await send("will it fall back?");
    expect(retry.status).toBe(200);
    expect(env.ai.calls.map((c) => c.model)).toEqual(["chat-big", "chat-small"]);
    expect(await ExerciseMessage.countDocuments({ role: "user" })).toBe(1);
  });

  it("practice works without any model: hints and completion are unaffected", async () => {
    const h = await request(env.app).post("/api/v1/practice/exercises/ex-c/hints/next").set("Cookie", env.cookie).send({ level: 1 });
    expect(h.status).toBe(200);
    const c = await request(env.app).post("/api/v1/practice/exercises/ex-c/complete").set("Cookie", env.cookie).send({ confirmed: true });
    expect(c.status).toBe(200);
  });
});

describe("Groq client: model errors and the per-request model", () => {
  const client = (res: () => Response, seen?: { body?: any }) =>
    createGroqClient({ apiKey: KEY, model: "fallback", baseUrl: "http://g.test/v1", fetchImpl: (async (_u: string, init: RequestInit) => ((seen && (seen.body = JSON.parse(init.body as string))), res())) as unknown as typeof fetch });
  const req = { system: "s", messages: [{ role: "user" as const, content: "hi" }], maxTokens: 10, timeoutMs: 500 };
  const err = (status: number, code?: string) => () => new Response(JSON.stringify({ error: { code, message: `secret ${KEY}` } }), { status });

  it("sends the request model, falling back to the client option only when none is given", async () => {
    const seen: { body?: any } = {};
    const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: "r" } }] }), { status: 200 });
    await client(ok, seen).complete({ ...req, model: "per-request" });
    expect(seen.body.model).toBe("per-request");
    await client(ok, seen).complete(req);
    expect(seen.body.model).toBe("fallback");
  });

  it.each([[404, "model_not_found"], [404, undefined], [400, "model_decommissioned"], [403, "model_permission_blocked_project"]])("maps %s %s to ai_model_unavailable", async (status, code) => {
    await expect(client(err(status, code)).complete(req)).rejects.toMatchObject({ code: "ai_model_unavailable" });
  });

  it("keeps bad keys, server errors and rate limits as before, and never surfaces provider text", async () => {
    await expect(client(err(401, "invalid_api_key")).complete(req)).rejects.toMatchObject({ code: "ai_unavailable" });
    await expect(client(err(500, "internal")).complete(req)).rejects.toMatchObject({ code: "ai_unavailable" });
    const rl = await client(() => new Response("{}", { status: 429, headers: { "retry-after": "9" } })).complete(req).catch((e) => e);
    expect(rl).toMatchObject({ code: "ai_rate_limited", retryAfterSeconds: 9 });
    const e = await client(err(404, "model_not_found")).complete(req).catch((x) => x);
    expect(String(e.message) + JSON.stringify(e)).not.toContain(KEY);
  });
});

describe("startup and logging", () => {
  it("does not log the key while discovering or selecting", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await settings();
    await choose("chat-big");
    await choose("whisper-1");
    const all = [...spy.mock.calls, ...warn.mock.calls, ...errSpy.mock.calls].flat().join(" ");
    expect(all).not.toContain(KEY);
    spy.mockRestore();
    warn.mockRestore();
    errSpy.mockRestore();
  });
});
