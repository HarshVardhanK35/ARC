import { Schema, model } from "mongoose";

// Manual lesson completion with undo. The row is kept after an undo (state "undone") so history and the ORIGINAL IST completion date
// survive; revisions are keyed to completionLocalDate and are never recomputed from timestamps.
const topicProgressSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    topicId: { type: String, required: true, maxlength: 100 },
    skillId: { type: String, required: true, maxlength: 100 },
    state: { type: String, enum: ["completed", "undone"], required: true },
    completionLocalDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    completedAt: { type: Date, required: true },
    undoneAt: { type: Date, default: null },
    completions: [new Schema({ at: Date, localDate: String }, { _id: false })],
  },
  { timestamps: true }
);
topicProgressSchema.index({ userId: 1, topicId: 1 }, { unique: true });

export const TopicProgress = model("TopicProgress", topicProgressSchema);
export interface TopicProgressLean {
  topicId: string;
  skillId: string;
  state: "completed" | "undone";
  completionLocalDate: string;
  completedAt: Date;
  undoneAt: Date | null;
}
