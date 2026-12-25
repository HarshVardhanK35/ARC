import request from "supertest";
import { createCatalogStore } from "../src/content/store";
import { User } from "../src/models/User";
import { EMAIL } from "./helpers";
import { setupPractice, type PracticeEnv } from "./practiceFixture";

// Shared builders for the priority-model (P0 versus P1/P2) tests. Synthetic content only.
export type Any = Record<string, any>;
export const skill = (id: string, order: number, over: Any = {}): Any => ({ id, categoryId: "lang", title: id.toUpperCase(), priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order, estimatedLearningMinutes: 60, estimatedPracticeMinutes: 60, estimatedAssessmentMinutes: 30, outline: [], ...over });
export const topic = (id: string, skillId: string, order: number, over: Any = {}): Any => ({ id, skillId, title: `Topic ${id}`, importance: "essential", prerequisiteTopicIds: [], order, estimatedLearningMinutes: 20, estimatedPracticeMinutes: 10, lessonPath: `lessons/${skillId}/${id}.md`, exerciseIds: [], readiness: "published", ...over });
export const assessment = (id: string, skillId: string, topicIds: string[], over: Any = {}): Any => ({ id, skillId, topicIds, title: `Assessment ${id}`, provider: "Example Org", url: `https://example.com/${id}`, required: true, readiness: "published", fixture: false, ...over });
export const exercise = (id: string, skillId: string, topicIds: string[], over: Any = {}): Any => ({ id, skillId, topicIds, type: "coding", difficulty: "easy", title: `Exercise ${id}`, prompt: "Do it.", publicTestCases: [{ name: "c", input: "1", expected: "2" }], deliverables: ["x.js"], estimatedMinutes: 10, mandatory: true, readiness: "published", fixture: false, ...over });

export interface Ctx { env: PracticeEnv; userId: string; snapshot: () => ReturnType<ReturnType<typeof createCatalogStore>["snapshot"]> }
export async function setupCatalog(catalog: Any, files: Record<string, string>, clock?: () => Date): Promise<Ctx> {
  const env = await setupPractice({ catalog, files, clock });
  const store = createCatalogStore(env.dir, { requireLock: false });
  const r = store.reload();
  if (!r.ok) throw new Error(r.errors.join("; "));
  const user = (await User.findOne({ email: EMAIL }).lean()) as Any;
  return { env, userId: String(user._id), snapshot: () => store.snapshot() };
}
export const call = (c: Ctx, method: "get" | "put" | "post" | "delete", path: string, body?: Any, cookie = c.env.cookie) => {
  const r = (request(c.env.app) as Any)[method](`/api/v1${path}`).set("Cookie", cookie);
  return method === "get" ? r : r.send(body ?? {});
};
export const C = { confirmed: true };
export const activate = (c: Ctx, id: string) => call(c, "put", `/progress/skills/${id}/activate`, {});
export const lesson = (c: Ctx, id: string, m: "put" | "delete" = "put") => call(c, m, `/topics/${id}/lesson-completion`, C);
export const assess = (c: Ctx, id: string, m: "put" | "delete" = "put") => call(c, m, `/assessments/${id}/completion`, C);
export const doExercise = (c: Ctx, id: string) => call(c, "post", `/practice/exercises/${id}/complete`, C);
export const skillOf = async (c: Ctx, id: string): Promise<Any> => (await call(c, "get", "/progress")).body.skills.find((k: Any) => k.id === id);
