import { api, type ApiFailure } from "./api";

// Public content shapes returned by GET /curriculum and GET /topics/:id/lesson. Content readiness only; no progress fields exist.
export type Priority = "P0" | "P1" | "P2";
export type Proficiency = "fundamental" | "intermediate" | "advanced";

export interface CurriculumTopic {
  id: string;
  title: string;
  importance: "essential" | "important" | "optional";
  order: number;
  fixture: boolean;
  exerciseCount: number;
  hasExercises: boolean;
  hasKnowledgeCheck: boolean;
}

export interface CurriculumSkill {
  id: string;
  categoryId: string;
  title: string;
  priority: Priority;
  targetProficiency: Proficiency;
  prerequisiteSkillIds: string[];
  order: number;
  outline: string[];
  availability: { status: "outline-only" | "available"; publishedTopics: number };
  topics: CurriculumTopic[];
}

export interface Curriculum {
  schemaVersion: number;
  contentVersion: string;
  categories: { id: string; title: string; order: number }[];
  skills: CurriculumSkill[];
}

export interface LessonLink {
  id: string;
  title: string;
}

export interface Lesson {
  contentVersion: string;
  skill: { id: string; title: string };
  topic: { id: string; title: string; importance: string; fixture: boolean; estimatedLearningMinutes: number | null; exerciseCount: number; hasExercises: boolean; hasKnowledgeCheck: boolean };
  markdown: string;
  navigation: { previous: LessonLink | null; next: LessonLink | null };
}

const unexpected = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export async function getCurriculum(): Promise<Curriculum> {
  const data = await api.get<unknown>("/curriculum");
  if (!isObject(data) || !Array.isArray(data.categories) || !Array.isArray(data.skills)) throw unexpected();
  return data as unknown as Curriculum;
}

export async function getLesson(topicId: string): Promise<Lesson> {
  const data = await api.get<unknown>(`/topics/${encodeURIComponent(topicId)}/lesson`);
  if (!isObject(data) || typeof data.markdown !== "string" || !isObject(data.topic) || !isObject(data.skill)) throw unexpected();
  return data as unknown as Lesson;
}
