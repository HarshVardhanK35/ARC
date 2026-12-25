import { AiError, type AiClient, type AiRequest, type AiResponse } from "./types";

export interface GroqOptions {
  apiKey: string;
  model?: string;
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

// Only rate-limit headers are kept (names and values are provider metadata, never secrets).
const rateHeaders = (res: Response): Record<string, string> | undefined => {
  const out: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    if (k.startsWith("x-ratelimit") || k === "retry-after") out[k] = v.slice(0, 80);
  });
  return Object.keys(out).length ? out : undefined;
};

const parseRetryAfter = (v: string | null): number | undefined => {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.ceil(n), 3600) : undefined;
};

// Server-side client for Groq's OpenAI-compatible chat completions endpoint. Request and response shape, model id and limits are
// checked against the live account with `npm run ai:check`; nothing here assumes availability. No automatic retries.
export function createGroqClient({ apiKey, model, baseUrl, fetchImpl = fetch }: GroqOptions): AiClient {
  return {
    async complete(req: AiRequest): Promise<AiResponse> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), req.timeoutMs);
      let res: Response;
      try {
        res = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: req.model ?? model,
            messages: [{ role: "system", content: req.system }, ...req.messages],
            max_tokens: req.maxTokens,
            temperature: 0.3,
            stream: false,
          }),
          signal: controller.signal,
        });
      } catch (e) {
        clearTimeout(timer);
        if ((e as { name?: string })?.name === "AbortError") throw new AiError("ai_timeout");
        throw new AiError("ai_unavailable");
      }
      try {
        if (res.status === 429) throw new AiError("ai_rate_limited", parseRetryAfter(res.headers.get("retry-after")), rateHeaders(res));
        if (!res.ok) {
          // Only the provider's error CODE is read (never surfaced) to tell "this model is gone or not allowed" from other failures.
          let code: unknown;
          try {
            code = ((await res.json()) as any)?.error?.code;
          } catch {
            code = undefined;
          }
          if (res.status === 404 || (typeof code === "string" && /^model_/.test(code))) throw new AiError("ai_model_unavailable", undefined, rateHeaders(res));
          throw new AiError("ai_unavailable", undefined, rateHeaders(res)); // includes 401/403 (bad key) and 5xx; the body is never surfaced
        }
        let data: any;
        try {
          data = await res.json();
        } catch (e) {
          if ((e as { name?: string })?.name === "AbortError") throw new AiError("ai_timeout");
          throw new AiError("ai_unavailable");
        }
        const text = data?.choices?.[0]?.message?.content;
        if (typeof text !== "string" || text.trim() === "") throw new AiError("ai_unavailable");
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : undefined);
        return {
          text,
          promptTokens: num(data?.usage?.prompt_tokens),
          completionTokens: num(data?.usage?.completion_tokens),
          reasoningTokens: num(data?.usage?.completion_tokens_details?.reasoning_tokens ?? data?.usage?.reasoning_tokens),
          totalTokens: num(data?.usage?.total_tokens),
          rateLimit: rateHeaders(res),
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
