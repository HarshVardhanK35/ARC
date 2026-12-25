import { Schema, model, Types } from "mongoose";

// Self-attested "I studied this" for a learning-track unit (R4 and R5). Unlocks written-answer evaluation; never a score or a gate elsewhere.
const trackUnitCompletionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    unitId: { type: String, required: true, maxlength: 100 },
    state: { type: String, enum: ["completed", "undone"], required: true },
    completedAt: { type: Date, required: true },
    undoneAt: { type: Date },
  },
  { timestamps: true }
);
trackUnitCompletionSchema.index({ userId: 1, unitId: 1 }, { unique: true });

export interface TrackUnitCompletionLean {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  unitId: string;
  state: "completed" | "undone";
  completedAt: Date;
  undoneAt?: Date;
}
export const TrackUnitCompletion = model("TrackUnitCompletion", trackUnitCompletionSchema);
