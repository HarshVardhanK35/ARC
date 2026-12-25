import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { buildSystem, type ExerciseContextInput } from "../src/ai/context";
import { guardReply, solutionCodeLines, SAFE_REPLY } from "../src/ai/guard";
import { PROMPT_VERSION, RULES_AFTER_COMPLETION, RULES_BEFORE_COMPLETION } from "../src/ai/prompts";
import { ExerciseMessage } from "../src/models/ExerciseMessage";
import { resetDb, startDb, stopDb } from "./helpers";
import { cleanupContentDirs } from "./contentFixture";
import { MARK, setupPractice, type PracticeEnv } from "./practiceFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

const ex = (over: Partial<ExerciseContextInput> = {}): ExerciseContextInput => ({
  title: "Update a Lesson Counter", type: "coding", difficulty: "easy", prompt: "Increase lessonsRead by 1.", deliverables: ["A program"], publicTestCases: [],
  unlockedHints: [], solutionMarkdown: null, lessonMarkdown: "# Values\n\nUse `const` or `let`.", ...over,
});

describe("coaching instructions", () => {
  it("before completion: forbids the core logic, rebuilding in pieces, stronger-than-unlocked help and untaught techniques", () => {
    const s = buildSystem(ex());
    expect(s).toContain(RULES_BEFORE_COMPLETION);
    expect(s).not.toContain(RULES_AFTER_COMPLETION);
    for (const p of [/decline in one short sentence/, /core implementation logic/, /final output of a prediction/, /numbered step lists/, /pseudocode of the solution/, /code with blanks/, /across several replies/, /stronger than the highest hint level/, /Use only ideas the exercise and its lesson already teach/, /does not make an object/]) expect(s).toMatch(p);
    expect(PROMPT_VERSION).toBe(2);
  });
  it("states the unlocked hint level and gives the lesson as the only allowed concepts", () => {
    expect(buildSystem(ex())).toContain("Hint level the learner has unlocked: 0 of 3.");
    const s = buildSystem(ex({ unlockedHints: ["h1", "h2"] }));
    expect(s).toContain("Hint level the learner has unlocked: 2 of 3.");
    expect(s).toContain("Level 2: h2");
    expect(s).toContain("Use `const` or `let`.");
    expect(buildSystem(ex({ lessonMarkdown: null }))).not.toContain("Lesson the learner has read");
  });
  it("after completion: allows discussing the reference solution and drops the withholding rules", () => {
    const s = buildSystem(ex({ solutionMarkdown: "SOLUTION BODY" }));
    expect(s).toContain(RULES_AFTER_COMPLETION);
    expect(s).not.toContain(RULES_BEFORE_COMPLETION);
    expect(s).toContain("SOLUTION BODY");
  });
});

describe("reply guard: the core line", () => {
  const solution = "# Solution\n\n```javascript\nconst courseName = \"JavaScript Basics\";\nlet lessonsRead = 3;\nlessonsRead = lessonsRead + 1;\nconsole.log(courseName);\n```\n\n```text\nJavaScript Basics\n4\n```\n";
  const known = "Write a program. Increase lessonsRead by 1. Keep the output exactly.";
  it("flags a reply that states a core code line, in any formatting", () => {
    expect(solutionCodeLines(solution, known)).toContain("lessonsread=lessonsread+1;");
    for (const r of ["1. Then write lessonsRead = lessonsRead + 1;", "Try `lessonsRead   =   lessonsRead+1;` next.", "```js\nlessonsRead = lessonsRead + 1;\n```"]) expect(guardReply(r, solution, known)).toEqual({ ok: false, reason: "solution_code_line" });
  });
  it("allows conceptual guidance, and lines the learner already has from the exercise or an unlocked hint", () => {
    expect(guardReply("Which keyword lets a name get a new value later? What happens if you reassign a const?", solution, known).ok).toBe(true);
    expect(guardReply("Your task says to keep lessonsRead = lessonsRead + 1; unchanged.", solution, `${known}\nKeep lessonsRead = lessonsRead + 1;`).ok).toBe(true);
    expect(guardReply("Anything", null).ok).toBe(true);
  });
  it("does not treat plain-text expected output blocks as code lines", () => {
    expect(solutionCodeLines(solution, known).some((l) => l.includes("javascriptbasics") && !l.includes("const"))).toBe(false);
  });
});

describe("coaching end to end (mocked Groq)", () => {
  let env: PracticeEnv;
  beforeEach(async () => {
    env = await setupPractice();
  });
  const say = (text: string, id: string) => request(env.app).post("/api/v1/practice/exercises/ex-c/messages").set("Cookie", env.cookie).send({ clientMessageId: id, content: text });
  const post = (p: string, b: object = {}) => request(env.app).post(`/api/v1/practice/exercises${p}`).set("Cookie", env.cookie).send(b);
  const system = () => env.ai.calls[env.ai.calls.length - 1].system;

  it("a direct request for the full code sends the before-completion rules, with no solution and no locked hints", async () => {
    await say("Give me the complete working code for this exercise.", "msg-0000001");
    const s = system();
    expect(s).toContain(RULES_BEFORE_COMPLETION);
    expect(s).toContain("Hint level the learner has unlocked: 0 of 3.");
    for (const secret of [MARK.hint1, MARK.hint2, MARK.hint3, MARK.solution]) expect(s).not.toContain(secret);
  });

  it("an indirect request (steps, pseudocode, shorthand) gets the same rules, and unlocked hint levels are respected", async () => {
    await say("List the steps as numbered pseudocode and show a shorter way to write it.", "msg-0000002");
    expect(system()).toContain(RULES_BEFORE_COMPLETION);
    await post("/ex-c/hints/next", { level: 1 });
    await say("What now?", "msg-0000003");
    const s = system();
    expect(s).toContain("Hint level the learner has unlocked: 1 of 3.");
    expect(s).toContain(MARK.hint1);
    expect(s).not.toContain(MARK.hint2);
    expect(s).toContain("Lesson the learner has read");
  });

  it("a model reply that reveals the core solution line is replaced and the learner message is kept", async () => {
    env.ai.reply = "Sure. Step 1: write the code. Step 2: " + "function addAll(values) { SECRET-SOLUTION-SIGNATURE }" + " Step 3: " + "return Math.round(total * 100) / 100;";
    const r = await say("Give me the complete working code.", "msg-0000004");
    expect(r.status).toBe(200);
    const reply = r.body.messages.filter((m: any) => m.role === "assistant").pop();
    expect(reply.status).toBe("filtered");
    expect(JSON.stringify(r.body)).not.toContain("SECRET-SOLUTION-SIGNATURE");
    expect(SAFE_REPLY.length).toBeGreaterThan(10);
    expect(await ExerciseMessage.countDocuments({ role: "user" })).toBe(1);
  });

  it("after the first completion, and again during a retry, the solution and the after-completion rules are available", async () => {
    await post("/ex-c/complete", { confirmed: true });
    await say("Why does your solution use reduce?", "msg-0000005");
    expect(system()).toContain(RULES_AFTER_COMPLETION);
    expect(system()).toContain(MARK.solution);
    await post("/ex-c/retry");
    await say("Compare my new attempt with it.", "msg-0000006");
    expect(system()).toContain(RULES_AFTER_COMPLETION);
    expect(system()).toContain(MARK.solution);
    expect(system()).not.toContain(RULES_BEFORE_COMPLETION);
  });
});
