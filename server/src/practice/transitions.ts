import { ExerciseProgress, type ExerciseProgressLean } from "../models/ExerciseProgress";

// Learner-state transitions. Every change is one conditional atomic update, so two devices racing get one winner and a conflict
// that carries the current document. Nothing here ever removes a completion record or the unlocked reference solution.

export type TransitionFailure = "hint_out_of_order" | "already_completed" | "not_completed";
export type TransitionResult = { ok: true; doc: ExerciseProgressLean } | { ok: false; code: TransitionFailure; doc: ExerciseProgressLean | null };

const isDuplicate = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: number }).code === 11000;

export async function getProgress(userId: string, exerciseId: string): Promise<ExerciseProgressLean | null> {
  return ExerciseProgress.findOne({ userId, exerciseId }).lean<ExerciseProgressLean>();
}

// Creates the document on the first action (Not started becomes In progress). Defaults are written here, not by Mongoose,
// so that later $push/$inc updates never conflict with default-setting.
export async function ensureProgress(userId: string, exerciseId: string, now = new Date()): Promise<void> {
  try {
    await ExerciseProgress.updateOne(
      { userId, exerciseId },
      { $setOnInsert: { status: "in_progress", hintsUnlocked: 0, retryCount: 0, messageSeq: 0, startedAt: now, lastActivityAt: now } },
      { upsert: true, setDefaultsOnInsert: false }
    );
  } catch (e) {
    if (!isDuplicate(e)) throw e; // another request created it first
  }
}

export async function startExercise(userId: string, exerciseId: string, now = new Date()): Promise<ExerciseProgressLean> {
  await ensureProgress(userId, exerciseId, now);
  const doc = await ExerciseProgress.findOneAndUpdate({ userId, exerciseId }, { $set: { lastActivityAt: now } }, { new: true }).lean<ExerciseProgressLean>();
  return doc as ExerciseProgressLean;
}

// Unlocks hint `level` only if it is exactly the next one; a repeated or out-of-order request is a conflict.
export async function unlockHint(userId: string, exerciseId: string, level: number, now = new Date()): Promise<TransitionResult> {
  await ensureProgress(userId, exerciseId, now);
  const doc = await ExerciseProgress.findOneAndUpdate(
    { userId, exerciseId, hintsUnlocked: level - 1 },
    { $set: { hintsUnlocked: level, lastActivityAt: now }, $push: { hintUnlockedAt: now } },
    { new: true }
  ).lean<ExerciseProgressLean>();
  return doc ? { ok: true, doc } : { ok: false, code: "hint_out_of_order", doc: await getProgress(userId, exerciseId) };
}

// Records a self-attested completion (from Not started or In progress). Completing twice in a row is a conflict, not a duplicate record.
export async function completeExercise(userId: string, exerciseId: string, contentVersion: string, now = new Date()): Promise<TransitionResult> {
  await ensureProgress(userId, exerciseId, now);
  const doc = await ExerciseProgress.findOneAndUpdate(
    { userId, exerciseId, status: { $ne: "completed" } },
    { $set: { status: "completed", lastActivityAt: now }, $push: { completions: { completedAt: now, contentVersion } } },
    { new: true }
  ).lean<ExerciseProgressLean>();
  return doc ? { ok: true, doc } : { ok: false, code: "already_completed", doc: await getProgress(userId, exerciseId) };
}

// A retry returns the exercise to In progress and counts it; completion records and the unlocked solution stay.
export async function retryExercise(userId: string, exerciseId: string, now = new Date()): Promise<TransitionResult> {
  const doc = await ExerciseProgress.findOneAndUpdate(
    { userId, exerciseId, status: "completed" },
    { $set: { status: "in_progress", lastActivityAt: now }, $inc: { retryCount: 1 } },
    { new: true }
  ).lean<ExerciseProgressLean>();
  return doc ? { ok: true, doc } : { ok: false, code: "not_completed", doc: await getProgress(userId, exerciseId) };
}

export type ExerciseStatus = "not_started" | "in_progress" | "completed";

export interface ExerciseState {
  status: ExerciseStatus;
  hintsUnlocked: number;
  retryCount: number;
  completedBefore: boolean; // at least one completion record exists (this alone unlocks the reference solution)
  completionCount: number;
  lastCompletedAt: string | null;
  startedAt: string | null;
  lastActivityAt: string | null;
}

export const hasCompletion = (doc: ExerciseProgressLean | null | undefined) => (doc?.completions?.length ?? 0) >= 1;

export function toState(doc: ExerciseProgressLean | null | undefined): ExerciseState {
  const completions = doc?.completions ?? [];
  const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
  return {
    status: doc ? doc.status : "not_started",
    hintsUnlocked: doc?.hintsUnlocked ?? 0,
    retryCount: doc?.retryCount ?? 0,
    completedBefore: completions.length >= 1,
    completionCount: completions.length,
    lastCompletedAt: completions.length ? iso(completions[completions.length - 1].completedAt) : null,
    startedAt: iso(doc?.startedAt),
    lastActivityAt: iso(doc?.lastActivityAt),
  };
}
