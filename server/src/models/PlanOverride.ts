import { Schema, model } from "mongoose";

// Manual move of a plan task to another IST date. originalDate is the date the task was first moved from (kept on later moves).
// The plan itself is derived on every read; only these overrides are stored.
const planOverrideSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    taskKey: { type: String, required: true, match: /^(lesson|exercise|assessment):[a-z0-9.-]{1,100}$/ },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    originalDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  },
  { timestamps: true }
);
planOverrideSchema.index({ userId: 1, taskKey: 1 }, { unique: true });

export const PlanOverride = model("PlanOverride", planOverrideSchema);
export interface PlanOverrideLean {
  taskKey: string;
  date: string;
  originalDate: string;
}
