import { Schema, model, Types } from "mongoose";

// Private, exercise-specific conversation with the AI coach. Cleared per exercise without touching progress.
const exerciseMessageSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    exerciseId: { type: String, required: true, maxlength: 100 },
    seq: { type: Number, required: true, min: 1 },
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true, maxlength: 12000 },
    status: { type: String, enum: ["ok", "failed", "filtered"], required: true },
    clientMessageId: { type: String, maxlength: 64 }, // user messages: idempotency key
    contentHash: { type: String, maxlength: 64 }, // user messages
    inReplyTo: { type: Number, min: 1 }, // assistant messages: seq of the learner message answered
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

exerciseMessageSchema.index({ userId: 1, exerciseId: 1, seq: 1 }, { unique: true });
exerciseMessageSchema.index({ userId: 1, exerciseId: 1, clientMessageId: 1 }, { unique: true, partialFilterExpression: { clientMessageId: { $type: "string" } } });
exerciseMessageSchema.index({ userId: 1, exerciseId: 1, inReplyTo: 1 }, { unique: true, partialFilterExpression: { inReplyTo: { $type: "number" } } });

export interface ExerciseMessageLean {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  exerciseId: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  status: "ok" | "failed" | "filtered";
  clientMessageId?: string;
  contentHash?: string;
  inReplyTo?: number;
  createdAt: Date;
}

export const ExerciseMessage = model("ExerciseMessage", exerciseMessageSchema);
