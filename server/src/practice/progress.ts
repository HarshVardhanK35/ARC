import type { ExerciseProgressLean } from "../models/ExerciseProgress";

// Practical completion aggregation. Pure and deterministic. The universe is the published, NON-fixture exercises; fixtures,
// unpublished exercises and unknown ids never count. An exercise counts as completed when it has at least one completion
// record (a later retry does not lower the figure). No scores, ratings or mastery.

export interface CountedExercise {
  id: string;
  type: string;
  skillId: string;
  topicIds: string[];
  mandatory: boolean;
}

export interface Rollup {
  total: number;
  completed: number;
  percent: number;
}

const rollup = (total: number, completed: number): Rollup => ({ total, completed, percent: total === 0 ? 0 : Math.floor((100 * completed) / total) });

export function computeSummary(exercises: CountedExercise[], progress: Map<string, ExerciseProgressLean>) {
  const done = (e: CountedExercise) => (progress.get(e.id)?.completions?.length ?? 0) >= 1;
  const group = (keys: (e: CountedExercise) => string[]) => {
    const m = new Map<string, { total: number; completed: number }>();
    for (const e of exercises) for (const k of keys(e)) {
      const g = m.get(k) ?? { total: 0, completed: 0 };
      g.total += 1;
      if (done(e)) g.completed += 1;
      m.set(k, g);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, g]) => ({ id, ...rollup(g.total, g.completed) }));
  };
  const completed = exercises.filter(done).length;
  const mandatory = exercises.filter((e) => e.mandatory);
  let hintUses = 0, retries = 0, last = 0;
  const completionDates: Record<string, string | null> = {};
  for (const e of exercises) {
    const p = progress.get(e.id);
    hintUses += p?.hintsUnlocked ?? 0;
    retries += p?.retryCount ?? 0;
    if (p?.lastActivityAt) last = Math.max(last, new Date(p.lastActivityAt).getTime());
    const c = p?.completions;
    completionDates[e.id] = c?.length ? new Date(c[0].completedAt).toISOString() : null;
  }
  return {
    overall: rollup(exercises.length, completed),
    mandatory: rollup(mandatory.length, mandatory.filter(done).length),
    byType: group((e) => [e.type]),
    bySkill: group((e) => [e.skillId]),
    byTopic: group((e) => e.topicIds),
    hintUses,
    retries,
    lastActivityAt: last ? new Date(last).toISOString() : null,
    firstCompletionDates: completionDates,
  };
}
