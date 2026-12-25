import { Schema, model, Types } from "mongoose";

// R3: one AI-assisted interview practice session for one completed skill. Learning activity only: no scores, no gates.
const feedbackSchema = new Schema(
  { summary: String, strengths: [String], gaps: [String], suggestions: [String], topicsToRevisit: [String] },
  { _id: false }
);
const interviewSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    skillId: { type: String, required: true, maxlength: 100 },
    skillTitle: { type: String, required: true, maxlength: 200 },
    priority: { type: String, enum: ["P0", "P1", "P2"], required: true },
    startLevel: { type: Number, min: 1, max: 3, required: true },
    maxLevel: { type: Number, min: 1, max: 3, required: true },
    status: { type: String, enum: ["active", "finished"], default: "active" },
    awaiting: { type: String, enum: ["begin", "answer", "closed"], default: "begin" },
    answers: { type: Number, default: 0, min: 0 },
    hintsUsed: { type: Number, default: 0, min: 0 },
    messageSeq: { type: Number, default: 0, min: 0 },
    inflightUntil: { type: Date },
    feedback: { type: feedbackSchema, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
interviewSessionSchema.index({ userId: 1, createdAt: -1 });
// One active interview per learner at a time.
interviewSessionSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { status: "active" } });

export interface InterviewSessionLean {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  skillId: string;
  skillTitle: string;
  priority: "P0" | "P1" | "P2";
  startLevel: number;
  maxLevel: number;
  status: "active" | "finished";
  awaiting: "begin" | "answer" | "closed";
  answers: number;
  hintsUsed: number;
  messageSeq: number;
  inflightUntil?: Date | null;
  feedback: { summary: string; strengths: string[]; gaps: string[]; suggestions: string[]; topicsToRevisit: string[] } | null;
  finishedAt: Date | null;
  createdAt: Date;
}
export const InterviewSession = model("InterviewSession", interviewSessionSchema);
