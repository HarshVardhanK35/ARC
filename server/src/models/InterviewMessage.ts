import { Schema, model, Types } from "mongoose";

// Interview transcript. The learner message is stored before the AI is called, so answers survive any failure; a resend with the same
// clientMessageId never duplicates the answer or its reply.
const interviewMessageSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    sessionId: { type: Schema.Types.ObjectId, ref: "InterviewSession", required: true },
    seq: { type: Number, required: true, min: 1 },
    role: { type: String, enum: ["interviewer", "learner"], required: true },
    kind: { type: String, enum: ["begin", "question", "followup", "answer", "hint_request", "hint", "closing"], required: true },
    content: { type: String, required: true, maxlength: 6000 },
    difficulty: { type: Number, min: 1, max: 3 },
    status: { type: String, enum: ["ok", "failed"], required: true },
    clientMessageId: { type: String, maxlength: 64 },
    contentHash: { type: String, maxlength: 64 },
    inReplyTo: { type: Number, min: 1 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
interviewMessageSchema.index({ sessionId: 1, seq: 1 }, { unique: true });
interviewMessageSchema.index({ sessionId: 1, clientMessageId: 1 }, { unique: true, partialFilterExpression: { clientMessageId: { $type: "string" } } });
interviewMessageSchema.index({ sessionId: 1, inReplyTo: 1 }, { unique: true, partialFilterExpression: { inReplyTo: { $type: "number" } } });

export interface InterviewMessageLean {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  sessionId: Types.ObjectId;
  seq: number;
  role: "interviewer" | "learner";
  kind: "begin" | "question" | "followup" | "answer" | "hint_request" | "hint" | "closing";
  content: string;
  difficulty?: number;
  status: "ok" | "failed";
  clientMessageId?: string;
  contentHash?: string;
  inReplyTo?: number;
  createdAt: Date;
}
export const InterviewMessage = model("InterviewMessage", interviewMessageSchema);
