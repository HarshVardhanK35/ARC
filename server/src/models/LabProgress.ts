import { Schema, model, Types } from "mongoose";

// Learner state for one Lab exercise (R6). Independent of curriculum progress: nothing here touches skills, revisions or the plan.
// Checks 1 to 4 are self-attested; check 5 (a successful evaluation of the written explanation) is set by the server only.
const completionSchema = new Schema({ completedAt: { type: Date, required: true }, contentVersion: { type: String, required: true } }, { _id: false });
const labProgressSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    exerciseId: { type: String, required: true, maxlength: 100 },
    status: { type: String, enum: ["in_progress", "completed"], required: true },
    independent: { type: Boolean, default: false },
    testing: { type: Boolean, default: false },
    debugging: { type: Boolean, default: false },
    requirementChange: { type: Boolean, default: false },
    explanationEvaluated: { type: Boolean, default: false }, // check 5, per run (reset by a retry)
    hintsUnlocked: { type: Number, default: 0, min: 0, max: 3 },
    hintUnlockedAt: { type: [Date], default: [] },
    retryCount: { type: Number, default: 0, min: 0 },
    completions: { type: [completionSchema], default: [] }, // append-only history; the first one unlocks the solution for good
    startedAt: { type: Date },
    lastActivityAt: { type: Date },
  },
  { timestamps: true }
);
labProgressSchema.index({ userId: 1, exerciseId: 1 }, { unique: true });

export interface LabProgressLean {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  exerciseId: string;
  status: "in_progress" | "completed";
  independent: boolean;
  testing: boolean;
  debugging: boolean;
  requirementChange: boolean;
  explanationEvaluated: boolean;
  hintsUnlocked: number;
  hintUnlockedAt: Date[];
  retryCount: number;
  completions: { completedAt: Date; contentVersion: string }[];
  startedAt?: Date;
  lastActivityAt?: Date;
}
export const LabProgress = model("LabProgress", labProgressSchema);
