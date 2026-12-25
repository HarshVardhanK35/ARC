import { Schema, model } from "mongoose";

// One record per attempted Groq coaching request (a call that was actually sent). Measurements only: never prompts, learner text,
// replies or keys. Unavailable provider values are null, never 0. Reasoning tokens are informational: for the models seen so far they
// are already INCLUDED in completionTokens and are never added to it.
const nullableNumber = { type: Number, default: null, min: 0 };
const aiRequestLogSchema = new Schema(
  {
    requestId: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    exerciseId: { type: String, required: true, maxlength: 100 },
    model: { type: String, required: true, maxlength: 120 },
    promptTokens: nullableNumber,
    completionTokens: nullableNumber,
    reasoningTokens: nullableNumber,
    totalTokens: nullableNumber,
    status: { type: String, enum: ["ok", "filtered", "failed", "timeout", "rate_limited", "model_unavailable"], required: true },
    errorCode: { type: String, default: null, maxlength: 40 },
    retry: { type: Boolean, default: false }, // the learner message already existed (a resend of a failed message)
    durationMs: nullableNumber,
    rateLimit: { type: Schema.Types.Mixed, default: null }, // x-ratelimit-* and retry-after response headers, when present
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
aiRequestLogSchema.index({ userId: 1, createdAt: -1 });

export const AiRequestLog = model("AiRequestLog", aiRequestLogSchema);
export interface AiRequestLogLean {
  requestId: string;
  exerciseId: string;
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  status: string;
  errorCode: string | null;
  retry: boolean;
  durationMs: number | null;
  rateLimit: Record<string, string> | null;
  createdAt: Date;
}
