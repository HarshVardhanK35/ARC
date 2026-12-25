import { Schema, model, Types } from "mongoose";

// A typed answer to an authored track question and its AI evaluation. The answer is stored before Groq is called; resending the same
// clientSubmissionId retries the evaluation without a second submission. Every submission is kept as history.
const trackSubmissionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    questionId: { type: String, required: true, maxlength: 100 },
    clientSubmissionId: { type: String, required: true, maxlength: 64 },
    attempt: { type: Number, required: true, min: 1 },
    answer: { type: String, required: true, maxlength: 6000 },
    answerHash: { type: String, required: true, maxlength: 64 },
    status: { type: String, enum: ["pending", "evaluated"], default: "pending" },
    evaluation: { type: Schema.Types.Mixed, default: null },
    model: { type: String, maxlength: 120 },
    inflightUntil: { type: Date },
    evaluatedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
trackSubmissionSchema.index({ userId: 1, questionId: 1, clientSubmissionId: 1 }, { unique: true });
trackSubmissionSchema.index({ userId: 1, questionId: 1, attempt: 1 }, { unique: true });

export interface TrackEvaluation {
  score: number; // 0 to 100, computed by the server from the validated dimension scores
  dimensions: Record<string, number | null>; // each 0 to 10, null when not applicable
  summary: string;
  mistakes: string[];
  improvements: string[];
  strengths?: string[]; // Lab evaluations
  gaps?: string[]; // Lab evaluations
}
export interface TrackSubmissionLean {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  questionId: string;
  clientSubmissionId: string;
  attempt: number;
  answer: string;
  answerHash: string;
  status: "pending" | "evaluated";
  evaluation: TrackEvaluation | null;
  inflightUntil?: Date | null;
  createdAt: Date;
  evaluatedAt: Date | null;
}
export const TrackSubmission = model("TrackSubmission", trackSubmissionSchema);
