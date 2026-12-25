import type { AiConfig } from "../config/env";
import { classifyModel, type ModelInfo } from "./models";

// Read-only verification of the Groq account against the live API: lists the models the key can use, makes one minimal
// completion with the configured model, and prints model ids, token usage and rate-limit headers. Never prints the key,
// prompts or response bodies other than the model list ids and one short test reply length.
export interface CheckResult {
  ok: boolean;
  lines: string[];
}

export async function runAiCheck(cfg: Pick<AiConfig, "apiKey" | "model" | "baseUrl" | "timeoutMs">, fetchImpl: typeof fetch = fetch): Promise<CheckResult> {
  const lines: string[] = [];
  let ok = true;
  const say = (s: string) => lines.push(s);
  if (!cfg.apiKey) return { ok: false, lines: ["GROQ_API_KEY is not set in server/.env"] };
  const headers = { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" };
  const limits = (res: Response) => {
    const out: string[] = [];
    res.headers.forEach((v, k) => {
      if (k.startsWith("x-ratelimit") || k === "retry-after") out.push(`${k}: ${v}`);
    });
    return out;
  };
  const call = async (path: string, init: RequestInit) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      return await fetchImpl(`${cfg.baseUrl}${path}`, { ...init, headers, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  let ids: string[] = [];
  let infos: ModelInfo[] = [];
  try {
    const res = await call("/models", { method: "GET" });
    say(`GET /models -> HTTP ${res.status}`);
    if (!res.ok) ok = false;
    else {
      const data: any = await res.json();
      infos = (Array.isArray(data?.data) ? data.data : []).map(classifyModel).filter((x: ModelInfo | null): x is ModelInfo => !!x).sort((a: ModelInfo, b: ModelInfo) => a.id.localeCompare(b.id));
      ids = infos.map((m) => m.id);
      say(`models available to this key (${ids.length}): ${ids.join(", ") || "none"}`);
      const usable = infos.filter((m) => m.compatible);
      say(`compatible with text coaching (${usable.length}): ${usable.map((m) => `${m.id} [context ${m.contextWindow}, max output ${m.maxOutputTokens ?? "?"}]`).join(", ") || "none"}`);
      for (const m of infos.filter((x) => !x.compatible)) say(`  excluded ${m.id}: ${m.reason}`);
      for (const l of limits(res)) say(`  ${l}`);
    }
  } catch {
    ok = false;
    say("GET /models failed (network error or timeout)");
  }

  // The model under test: GROQ_MODEL if set, otherwise the first compatible model (stated, and nothing is saved). The learner
  // chooses the real model in Settings; this check never changes any setting.
  let model = cfg.model;
  if (!model) {
    model = infos.find((m) => m.compatible)?.id;
    if (!model) {
      say("GROQ_MODEL is not set and no compatible model was found");
      return { ok: false, lines };
    }
    say(`GROQ_MODEL is not set: testing with the first compatible model, ${model}. Choose the real model in Settings.`);
  }
  const chosen = infos.find((m) => m.id === model);
  if (ids.length && !chosen) {
    ok = false;
    say(`WARNING: model "${model}" is not in the list above`);
  } else if (chosen && !chosen.compatible) {
    ok = false;
    say(`WARNING: model "${model}" is not compatible: ${chosen.reason}`);
  }
  try {
    const res = await call("/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply with the single word: ok" }], max_tokens: 256, temperature: 0.3, stream: false }),
    });
    say(`POST /chat/completions (model ${model}) -> HTTP ${res.status}`);
    for (const l of limits(res)) say(`  ${l}`);
    if (!res.ok) ok = false;
    else {
      const data: any = await res.json();
      const text = data?.choices?.[0]?.message?.content;
      say(`  reply received: ${typeof text === "string" ? `${text.length} characters` : "unexpected shape (no choices[0].message.content)"}`);
      if (typeof text !== "string") ok = false;
      if (data?.usage) say(`  usage: prompt ${data.usage.prompt_tokens ?? "?"}, completion ${data.usage.completion_tokens ?? "?"} tokens`);
    }
  } catch {
    ok = false;
    say("POST /chat/completions failed (network error or timeout)");
  }
  say(ok ? "RESULT: the key, model and request shape work. Record the model id, limits and quota in the project docs." : "RESULT: problems found (see above). Nothing was changed.");
  return { ok, lines };
}
