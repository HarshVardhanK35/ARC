import type { Snapshot } from "./loader";
import { realTopics } from "./validate";

// Public projections: built field by field, so private keys, solutions, file paths and hashes can never reach the client.
// Content readiness only; there are no progress or completion fields here.

// Published exercises linked to a topic (fixture exercises count for their fixture topic). hasExercises is derived from this.
export const exerciseCount = (c: Snapshot["catalog"], topicId: string) => c.exercises.filter((e) => e.readiness === "published" && e.topicIds.includes(topicId)).length;

export function curriculumDto(s: Snapshot) {
  const c = s.catalog;
  const published = c.topics.filter((t) => t.readiness === "published");
  const realPublished = new Set(realTopics({ topics: published }).map((t) => t.id));
  return {
    schemaVersion: c.schemaVersion,
    contentVersion: s.contentVersion,
    categories: [...c.categories].sort((a, b) => a.order - b.order).map((x) => ({ id: x.id, title: x.title, order: x.order })),
    skills: [...c.skills]
      .sort((a, b) => a.order - b.order)
      .map((k) => {
        const own = published.filter((t) => t.skillId === k.id).sort((a, b) => a.order - b.order);
        const real = own.filter((t) => realPublished.has(t.id));
        return {
          id: k.id,
          categoryId: k.categoryId,
          title: k.title,
          priority: k.priority,
          targetProficiency: k.targetProficiency,
          prerequisiteSkillIds: k.prerequisiteSkillIds,
          order: k.order,
          outline: k.outline,
          // Fixtures never count toward availability: a skill with only a fixture lesson is still "outline-only".
          availability: { status: real.length ? ("available" as const) : ("outline-only" as const), publishedTopics: real.length },
          topics: own.map((t) => ({ id: t.id, title: t.title, importance: t.importance, order: t.order, fixture: t.fixture, hasExercises: exerciseCount(c, t.id) > 0, exerciseCount: exerciseCount(c, t.id), hasKnowledgeCheck: !!t.assessmentBlueprintId })),
        };
      }),
  };
}

export function lessonDto(s: Snapshot, topicId: string) {
  const topic = s.catalog.topics.find((t) => t.id === topicId && t.readiness === "published");
  const lesson = topic && s.lessons.get(topic.id);
  if (!topic || !lesson) return null;
  const skill = s.catalog.skills.find((k) => k.id === topic.skillId);
  if (!skill) return null;
  // Fixtures navigate only among fixtures and real topics only among real topics.
  const siblings = s.catalog.topics.filter((t) => t.skillId === topic.skillId && t.readiness === "published" && t.fixture === topic.fixture).sort((a, b) => a.order - b.order);
  const at = siblings.findIndex((t) => t.id === topic.id);
  const nav = (t?: (typeof siblings)[number]) => (t ? { id: t.id, title: t.title } : null);
  return {
    contentVersion: s.contentVersion,
    skill: { id: skill.id, title: skill.title },
    topic: { id: topic.id, title: topic.title, importance: topic.importance, fixture: topic.fixture, estimatedLearningMinutes: topic.estimatedLearningMinutes ?? null, hasExercises: exerciseCount(s.catalog, topic.id) > 0, exerciseCount: exerciseCount(s.catalog, topic.id), hasKnowledgeCheck: !!topic.assessmentBlueprintId },
    markdown: lesson.text,
    navigation: { previous: nav(siblings[at - 1]), next: nav(siblings[at + 1]) },
  };
}
