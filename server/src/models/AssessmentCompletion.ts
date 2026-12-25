import { Schema, model } from "mongoose";

// Self-attested completion of an external assessment (ARC never verifies or grades it). Undo keeps the history.
const assessmentCompletionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    assessmentId: { type: String, required: true, maxlength: 100 },
    skillId: { type: String, required: true, maxlength: 100 },
    state: { type: String, enum: ["completed", "undone"], required: true },
    completedAt: { type: Date, required: true },
    undoneAt: { type: Date, default: null },
    completions: [new Schema({ at: Date }, { _id: false })],
  },
  { timestamps: true }
);
assessmentCompletionSchema.index({ userId: 1, assessmentId: 1 }, { unique: true });

export const AssessmentCompletion = model("AssessmentCompletion", assessmentCompletionSchema);
export interface AssessmentCompletionLean {
  assessmentId: string;
  skillId: string;
  state: "completed" | "undone";
  completedAt: Date;
}
