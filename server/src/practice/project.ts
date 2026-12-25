import type { Snapshot } from "../content/loader";
import type { ExerciseProgressLean } from "../models/ExerciseProgress";
import type { ExerciseMessageLean } from "../models/ExerciseMessage";
import { hasCompletion, toState } from "./transitions";

// Public projections for Practice, built field by field. Locked hints, hidden tests and the reference solution are only ever added
// here under the rules: hint level n only when hintsUnlocked >= n; the solution only when a completion record exists.

export type CatalogExercise = Snapshot["catalog"]["exercises"][number];

export const publishedExercises = (s: Snapshot) => s.catalog.exercises.filter((e) => e.readiness === "published");
export const findPublished = (s: Snapshot, id: string) => s.catalog.exercises.find((e) => e.id === id && e.readiness === "published");

function placement(s: Snapshot, e: CatalogExercise) {
  const skill = s.catalog.skills.find((k) => k.id === e.skillId);
  const topics = e.topicIds.map((tid) => s.catalog.topics.find((t) => t.id === tid)).filter((t): t is NonNullable<typeof t> => !!t);
  return {
    skill: { id: e.skillId, title: skill?.title ?? e.skillId },
    topics: topics.map((t) => ({ id: t.id, title: t.title, order: t.order, lessonAvailable: t.readiness === "published" })),
  };
}

export function listItem(s: Snapshot, e: CatalogExercise, doc: ExerciseProgressLean | null) {
  const st = toState(doc);
  return {
    id: e.id,
    title: e.title,
    type: e.type,
    difficulty: e.difficulty,
    estimatedMinutes: e.estimatedMinutes,
    mandatory: e.mandatory,
    fixture: e.fixture,
    ...placement(s, e),
    state: { status: st.status, hintsUnlocked: st.hintsUnlocked, retryCount: st.retryCount, completedBefore: st.completedBefore, lastCompletedAt: st.lastCompletedAt, lastActivityAt: st.lastActivityAt },
  };
}

export function detailDto(s: Snapshot, e: CatalogExercise, doc: ExerciseProgressLean | null, aiAvailable: boolean) {
  const priv = s.privateExercises.get(e.id);
  const state = toState(doc);
  const hints = (priv?.hints ?? []).slice(0, state.hintsUnlocked).map((text, i) => ({ level: i + 1, text }));
  const solution = hasCompletion(doc) && priv ? { markdown: priv.solution.text } : null;
  return {
    id: e.id,
    title: e.title,
    type: e.type,
    difficulty: e.difficulty,
    prompt: e.prompt,
    starterCode: e.starterCode ?? null,
    publicTestCases: e.publicTestCases.map((t) => ({ name: t.name, input: t.input, expected: t.expected })),
    deliverables: [...e.deliverables],
    estimatedMinutes: e.estimatedMinutes,
    mandatory: e.mandatory,
    fixture: e.fixture,
    ...placement(s, e),
    state,
    hints,
    hintsTotal: 3,
    solution,
    solutionUnlocked: solution !== null,
    ai: { available: aiAvailable },
    contentVersion: s.contentVersion,
  };
}

export const messageDto = (m: ExerciseMessageLean) => ({
  seq: m.seq,
  role: m.role,
  content: m.content,
  status: m.status,
  ...(m.role === "user" ? { clientMessageId: m.clientMessageId } : { inReplyTo: m.inReplyTo }),
  createdAt: new Date(m.createdAt).toISOString(),
});
