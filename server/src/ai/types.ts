// Provider-neutral AI contract used by the practice chat. The only implementation is the Groq client; tests inject fakes.
export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiRequest {
  model?: string; // resolved per request from Settings; the client option is only a fallback
  system: string;
  messages: ChatMessage[];
  maxTokens: number;
  timeoutMs: number;
}

export interface AiResponse {
  text: string;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number; // informational; already inside completionTokens when the provider reports it
  totalTokens?: number;
  rateLimit?: Record<string, string>; // x-ratelimit-* and retry-after response headers
}

export interface AiClient {
  complete(request: AiRequest): Promise<AiResponse>;
}

export type AiErrorCode = "ai_unavailable" | "ai_rate_limited" | "ai_timeout" | "ai_model_unavailable";

// Carries only a typed code (never provider response bodies, prompts or the key).
export class AiError extends Error {
  constructor(public readonly code: AiErrorCode, public readonly retryAfterSeconds?: number, public readonly rateLimit?: Record<string, string>) {
    super(code);
  }
}
