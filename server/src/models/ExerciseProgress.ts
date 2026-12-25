import { Schema, model, Types } from "mongoose";

// One document per user and exercise, created on the first action (no document = Not started).
// Completion records are append-only history: nothing ever removes one, and the reference solution is unlocked by their existence.
const completionSchema = new Schema({ completedAt: { type: Date, required: true }, contentVersion: { type: String, required: true } }, { _id: false });

const exerciseProgressSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    exerciseId: { type: String, required: true, maxlength: 100 },
    status: { type: String, enum: ["in_progress", "completed"], required: true },
    hintsUnlocked: { type: Number, min: 0, max: 3 },
    hintUnlockedAt: { type: [Date], default: undefined },
    retryCount: { type: Number, min: 0 },
    completions: { type: [completionSchema], default: undefined },
    startedAt: { type: Date },
    lastActivityAt: { type: Date },
    messageSeq: { type: Number, min: 0 },
    inflightUntil: { type: Date }, // per-exercise lock while a Groq request is running
  },
  { timestamps: true }
);

exerciseProgressSchema.index({ userId: 1, exerciseId: 1 }, { unique: true });
exerciseProgressSchema.index({ userId: 1, lastActivityAt: -1 });

export interface ExerciseProgressLean {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  exerciseId: string;
  status: "in_progress" | "completed";
  hintsUnlocked?: number;
  hintUnlockedAt?: Date[];
  retryCount?: number;
  completions?: { completedAt: Date; contentVersion: string }[];
  startedAt?: Date;
  lastActivityAt?: Date;
  messageSeq?: number;
  inflightUntil?: Date | null;
}

export const ExerciseProgress = model("ExerciseProgress", exerciseProgressSchema);
