import { Schema, model } from "mongoose";

// Daily Groq usage per user (day in the user's timezone) for the configurable daily cap.
const aiUsageSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    requests: { type: Number, default: 0 },
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
  },
  { timestamps: true }
);

aiUsageSchema.index({ userId: 1, day: 1 }, { unique: true });

export const AiUsage = model("AiUsage", aiUsageSchema);
