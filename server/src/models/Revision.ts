import { Schema, model } from "mongoose";

// Batch 1 foundation: the six revision cycles created when a lesson is completed (same day, +1, +3, +7, +14, +30 IST days).
// Dates are IST date strings. Undoing the lesson suspends pending rows (kept, hidden later); completing again restores them with
// their stored dates. The unique index {userId, topicId, cycle} makes duplicate cycles impossible. Completing and rescheduling
// revisions is Batch 2.
const revisionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    topicId: { type: String, required: true, maxlength: 100 },
    cycle: { type: Number, required: true, min: 0, max: 5 },
    dueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    originalDueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    completedAt: { type: Date, default: null },
    suspended: { type: Boolean, default: false },
    suspendedAt: { type: Date, default: null },
    reschedules: { type: [new Schema({ from: String, to: String, at: Date }, { _id: false })], default: [] },
  },
  { timestamps: true }
);
revisionSchema.index({ userId: 1, topicId: 1, cycle: 1 }, { unique: true });
revisionSchema.index({ userId: 1, dueDate: 1 });

export const Revision = model("Revision", revisionSchema);
export interface RevisionLean {
  topicId: string;
  cycle: number;
  dueDate: string;
  originalDueDate: string;
  completedAt: Date | null;
  suspended: boolean;
}
