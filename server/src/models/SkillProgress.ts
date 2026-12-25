import { Schema, model } from "mongoose";

// One document per learner and skill once the skill has been activated (absent = not started). The partial unique index on
// {userId} for status "active" makes "only one active skill" an atomic guarantee. Completion is never revoked; the snapshot records
// the stable ids of the required items at that moment so later content releases show up as separate pending updates.
const skillProgressSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    skillId: { type: String, required: true, maxlength: 100 },
    status: { type: String, enum: ["active", "completed"], required: true },
    activatedAt: { type: Date, required: true },
    completedAt: { type: Date, default: null },
    // completedAt/completionSnapshot belong to the Job Readiness milestone (for P0 skills that is the whole syllabus).
    completionSnapshot: {
      type: new Schema({ contentVersion: String, lessonTopicIds: [String], exerciseIds: [String], assessmentIds: [String] }, { _id: false }),
      default: null,
    },
    // P1/P2 only: the Full Syllabus milestone, reached after (or together with) Job Readiness. Never revoked.
    fullCompletedAt: { type: Date, default: null },
    fullSnapshot: {
      type: new Schema({ contentVersion: String, lessonTopicIds: [String], exerciseIds: [String], assessmentIds: [String] }, { _id: false }),
      default: null,
    },
  },
  { timestamps: true }
);
skillProgressSchema.index({ userId: 1, skillId: 1 }, { unique: true });
skillProgressSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { status: "active" } });

export const SkillProgress = model("SkillProgress", skillProgressSchema);
export interface SkillProgressLean {
  userId: unknown;
  skillId: string;
  status: "active" | "completed";
  activatedAt: Date;
  completedAt: Date | null;
  completionSnapshot: { contentVersion: string; lessonTopicIds: string[]; exerciseIds: string[]; assessmentIds: string[] } | null;
  fullCompletedAt?: Date | null;
  fullSnapshot?: { contentVersion: string; lessonTopicIds: string[]; exerciseIds: string[]; assessmentIds: string[] } | null;
}
