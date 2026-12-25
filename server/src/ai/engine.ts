import crypto from "node:crypto";
import type { AppConfig } from "../config/env";
import { AiUsage } from "../models/AiUsage";
import { User } from "../models/User";
import { dayKey, recordRequest, reserveDailyRequest } from "../practice/chat";
import type { ModelService } from "./models";
import { AiError, type AiClient, type ChatMessage } from "./types";

// Shared AI call for the interview and track-evaluation features. Reuses the configured model selection, the daily cap and the per-request
// usage log of the exercise coach. The caller stores the learner's text BEFORE calling this, so any failure leaves the text safe and a
// resend retries. One request per call: no automatic retries, no background calls.
export type AiCall =
  | { ok: true; text: string; model: string }
  | { ok: false; status: number; code: string; message: string; retryAfterSeconds?: number };

export async function callAi(a: {
  userId: string;
  scope: string; // usage-log label, for example "interview:<id>" or "track:<questionId>"
  config: AppConfig;
  ai?: AiClient;
  models: ModelService;
  now: Date;
  retry: boolean;
  system: string;
  messages: ChatMessage[];
  maxTokens?: number;
  what: string; // user-facing noun, for example "The interviewer"
}): Promise<AiCall> {
  const { config, ai, models, now } = a;
  if (!ai || !config.ai.enabled) return { ok: false, status: 503, code: "ai_unavailable", message: `${a.what} is not available right now. Your text is saved; try again later.` };
  const model = (await models.selected()).id;
  if (!model) return { ok: false, status: 503, code: "ai_no_model", message: "No AI model is selected. Choose one in Settings. Your text is saved." };
  const owner = await User.findById(a.userId).select("timezone").lean<{ timezone?: string }>();
  const day = dayKey(now, owner?.timezone ?? "UTC");
  if (!(await reserveDailyRequest(a.userId, day, config.ai.dailyLimit))) return { ok: false, status: 429, code: "ai_limit_reached", message: "The daily AI limit has been reached. Your text is saved; everything else still works." };

  const logBase = { requestId: crypto.randomUUID(), userId: a.userId, exerciseId: a.scope.slice(0, 100), model, retry: a.retry };
  const startedAt = Date.now();
  try {
    const out = await ai.complete({ model, system: a.system, messages: a.messages, maxTokens: a.maxTokens ?? config.ai.maxOutputTokens, timeoutMs: config.ai.timeoutMs });
    await recordRequest({ ...logBase, status: "ok", durationMs: Date.now() - startedAt, usage: out, rateLimit: out.rateLimit });
    await AiUsage.updateOne({ userId: a.userId, day }, { $inc: { promptTokens: out.promptTokens ?? 0, completionTokens: out.completionTokens ?? 0 } });
    return { ok: true, text: out.text, model };
  } catch (e) {
    const code = e instanceof AiError ? e.code : "ai_unavailable";
    await recordRequest({ ...logBase, status: code === "ai_timeout" ? "timeout" : code === "ai_rate_limited" ? "rate_limited" : code === "ai_model_unavailable" ? "model_unavailable" : "failed", errorCode: code, durationMs: Date.now() - startedAt, rateLimit: e instanceof AiError ? e.rateLimit : undefined });
    const status = code === "ai_rate_limited" ? 429 : code === "ai_timeout" ? 504 : 503;
    const message = code === "ai_model_unavailable" ? "The selected AI model is not available. Your text is saved. Choose another model in Settings and resend." : code === "ai_rate_limited" ? "The AI service is busy. Your text is saved; try again shortly." : code === "ai_timeout" ? "The AI took too long to answer. Your text is saved; try again." : `${a.what} is not available right now. Your text is saved; try again later.`;
    return { ok: false, status, code, message, retryAfterSeconds: e instanceof AiError ? e.retryAfterSeconds : undefined };
  }
}

// Structured replies: the first JSON object in the text, parsed and validated by the caller's schema. Anything else is rejected.
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}
