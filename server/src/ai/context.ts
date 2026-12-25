import type { ChatMessage } from "./types";
import { RULES_AFTER_COMPLETION, RULES_BEFORE_COMPLETION, SYSTEM_PROMPT } from "./prompts";

// The ONLY place that decides what is sent to Groq. Before the learner has a completion record the reference solution, locked hints
// and hidden tests are not passed in at all, so they cannot reach the provider whatever the learner types.

export interface ExerciseContextInput {
  title: string;
  type: string;
  difficulty: string;
  prompt: string;
  deliverables: string[];
  publicTestCases: { name: string; input: string; expected: string }[];
  unlockedHints: string[]; // only hints the learner has already unlocked, in level order
  solutionMarkdown: string | null; // only when a completion record exists
  lessonMarkdown?: string | null; // the published lesson for the exercise topic (public to the learner)
}
const LESSON_CHAR_CAP = 5000;

export const MAX_LEARNER_MESSAGE_CHARS = 4000;
const HISTORY_CHAR_BUDGET = 6000;

export const sanitizeLearnerText = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\r\n/g, "\n").trim();

const wrap = (s: string) => `<learner_message>\n${s.replace(/<\/?learner_message>/gi, "")}\n</learner_message>`;

export function buildSystem(ex: ExerciseContextInput): string {
  const completed = ex.solutionMarkdown !== null;
  const parts = [SYSTEM_PROMPT, "", completed ? RULES_AFTER_COMPLETION : RULES_BEFORE_COMPLETION, "", `Exercise: ${ex.title} (${ex.type}, ${ex.difficulty})`, "Requirements:", ex.prompt];
  if (ex.deliverables.length) parts.push("Deliverables:", ...ex.deliverables.map((d) => `- ${d}`));
  if (ex.publicTestCases.length) parts.push("Public test cases (name | input | expected):", ...ex.publicTestCases.map((t) => `- ${t.name} | ${t.input} | ${t.expected}`));
  parts.push(`Hint level the learner has unlocked: ${ex.unlockedHints.length} of 3.`);
  if (ex.lessonMarkdown) parts.push("Lesson the learner has read (the only concepts you may rely on):", ex.lessonMarkdown.slice(0, LESSON_CHAR_CAP));
  if (ex.unlockedHints.length) parts.push("Hints the learner has already unlocked:", ...ex.unlockedHints.map((h, i) => `Level ${i + 1}: ${h}`));
  if (ex.solutionMarkdown !== null) {
    parts.push("The learner has completed this exercise and can already see the reference solution. You may compare and discuss it:", ex.solutionMarkdown);
  } else {
    parts.push("The reference solution is not available to you and must not be reconstructed or revealed.");
  }
  return parts.join("\n");
}

// history: oldest first, only answered exchanges. Keeps the newest messages within both the message count and the character budget.
export function buildChatRequest(ex: ExerciseContextInput, history: ChatMessage[], learnerMessage: string, maxHistoryMessages: number) {
  const kept: ChatMessage[] = [];
  let used = 0;
  for (let i = history.length - 1; i >= 0 && kept.length < maxHistoryMessages; i--) {
    const m = history[i];
    const content = m.role === "user" ? wrap(m.content) : m.content;
    if (used + content.length > HISTORY_CHAR_BUDGET) break;
    used += content.length;
    kept.unshift({ role: m.role, content });
  }
  return { system: buildSystem(ex), messages: [...kept, { role: "user" as const, content: wrap(learnerMessage) }] };
}
