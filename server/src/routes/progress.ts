import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { AppConfig } from "../config/env";
import type { CatalogStore } from "../content/store";
import type { Snapshot } from "../content/loader";
import { protect } from "../middleware/protect";
import { Revision, type RevisionLean } from "../models/Revision";
import { istDate } from "../progress/ist";
import { ProgressError, activateSkill, activationFor, assessmentGate, completeAssessment, completeLesson, evaluateSkill, lessonGate, loadLearner, overall, prerequisiteWarnings, undoAssessment, undoLesson, type Learner, type SkillEval } from "../progress/service";
import { sendError } from "../utils/errors";

// Phase 4 Batch 1 API: skill progress, activation, lesson and external assessment completion (with confirmed undo).
// Every query is filtered by the authenticated user; nothing the client sends can name another learner.
const confirmBody = z.object({ confirmed: z.literal(true) }).strict();
const listQuery = z.object({ skill: z.string().max(100).optional(), topic: z.string().max(100).optional(), status: z.enum(["not_started", "completed"]).optional() }).strict();

type Skill = Snapshot["catalog"]["skills"][number];

function skillSummary(s: Snapshot, skill: Skill, L: Learner, ev: SkillEval = evaluateSkill(s, skill, L)) {
  const act = activationFor(ev, skill, L, s);
  return {
    id: skill.id,
    title: skill.title,
    status: ev.status,
    percent: ev.percent,
    done: ev.done,
    total: ev.total,
    topicsPublished: ev.topicsPublished,
    topicsTotal: ev.topicsTotal,
    syllabusApproved: ev.syllabusApproved,
    contentReady: ev.contentReady,
    completedAt: ev.doc?.completedAt ? new Date(ev.doc.completedAt).toISOString() : null,
    priority: ev.priority,
    dual: ev.dual,
    // Full Syllabus milestone (P1/P2). The fields above describe the gating milestone (Job Readiness; for P0 the whole syllabus).
    full: { percent: ev.full.percent, done: ev.full.done, total: ev.full.total, contentReady: ev.full.contentReady, topicsPublished: ev.full.topicsPublished, topicsTotal: ev.full.topicsTotal, completedAt: ev.dual && ev.full.completedAt ? new Date(ev.full.completedAt).toISOString() : null, pendingUpdates: ev.dual ? ev.full.pending.length : 0 },
    activation: act.allowed ? { allowed: true } : { allowed: false, reason: act.reason, detail: act.detail ?? null },
    pendingUpdates: ev.pending.length,
    prerequisiteWarnings: prerequisiteWarnings(s, skill, L),
  };
}

export function progressRouter(config: AppConfig, store: CatalogStore): Router {
  const router = Router();
  router.use(["/progress", "/assessments", "/topics"], protect(config));

  const guard = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof ProgressError) return void res.status(e.status).json({ error: { code: e.code, message: e.message, requestId: req.requestId }, detail: e.extra ?? null });
      throw e;
    }
  };
  const uid = (req: Request) => req.userId as string;

  router.get("/progress", guard(async (req, res) => {
    const s = store.snapshot();
    const L = await loadLearner(uid(req), s);
    const skills = [...s.catalog.skills].sort((a, b) => a.order - b.order).map((k) => skillSummary(s, k, L));
    res.json({ today: istDate(), activeSkillId: skills.find((k) => k.status === "active")?.id ?? null, skills, overall: overall(s, L), contentVersion: s.contentVersion });
  }));

  // Lesson states for the Learning index: one call instead of one per topic.
  router.get("/progress/topics", guard(async (req, res) => {
    const s = store.snapshot();
    const L = await loadLearner(uid(req), s);
    const topics: { id: string; skillId: string; state: string; tag: string | null; milestone: string }[] = [];
    for (const k of s.catalog.skills) {
      const ev = evaluateSkill(s, k, L);
      for (const t of ev.req.lessons.filter((x) => x.readiness === "published")) {
        const p = ev.pending.find((x) => x.kind === "lesson" && x.id === t.id);
        topics.push({ id: t.id, skillId: k.id, state: L.topics.get(t.id)?.state ?? "not_started", tag: p ? (p.reopened ? "reopened" : "content_update") : null, milestone: !ev.dual ? "core" : ev.jrLessonIds.has(t.id) ? "jr" : "extended" });
      }
    }
    res.json({ topics });
  }));

  const detail = async (userId: string, s: Snapshot, skillId: string) => {
    const skill = s.catalog.skills.find((k) => k.id === skillId);
    if (!skill) throw new ProgressError(404, "not_found", "Skill not found");
    const L = await loadLearner(userId, s);
    const ev = evaluateSkill(s, skill, L);
    const tag = (kind: string, id: string) => {
      const p = ev.pending.find((x) => x.kind === kind && x.id === id);
      return p ? (p.reopened ? "reopened" : "content_update") : null;
    };
    return {
      skill: skillSummary(s, skill, L, ev),
      topics: [...ev.req.lessons].sort((a, b) => a.order - b.order).map((t) => ({ id: t.id, title: t.title, order: t.order, published: t.readiness === "published", state: L.topics.get(t.id)?.state ?? "not_started", tag: tag("lesson", t.id), milestone: !ev.dual ? "core" : ev.jrLessonIds.has(t.id) ? "jr" : "extended" })),
      exercises: ev.req.exercises.map((e) => ({ id: e.id, title: e.title, published: e.readiness === "published", done: L.exercisesDone.has(e.id), tag: tag("exercise", e.id) })),
      assessments: ev.req.assessments.map((a) => ({ id: a.id, title: a.title, published: a.readiness === "published", done: L.assessments.get(a.id)?.state === "completed", tag: tag("assessment", a.id) })),
      updates: ev.pending,
    };
  };
  router.get("/progress/skills/:skillId", guard(async (req, res) => {
    res.json(await detail(uid(req), store.snapshot(), String(req.params.skillId)));
  }));
  router.get("/progress/skills/:skillId/updates", guard(async (req, res) => {
    res.json({ updates: (await detail(uid(req), store.snapshot(), String(req.params.skillId))).updates });
  }));
  router.put("/progress/skills/:skillId/activate", guard(async (req, res) => {
    const s = store.snapshot();
    await activateSkill(uid(req), s, String(req.params.skillId));
    res.json(await detail(uid(req), s, String(req.params.skillId)));
  }));

  // ----- lessons -----
  router.get("/topics/:topicId/progress", guard(async (req, res) => {
    const s = store.snapshot();
    const topic = s.catalog.topics.find((t) => t.id === req.params.topicId && t.readiness === "published");
    if (!topic) throw new ProgressError(404, "not_found", "Lesson not found");
    const skill = s.catalog.skills.find((k) => k.id === topic.skillId) as Skill;
    if (topic.fixture) return void res.json({ topicId: topic.id, fixture: true, skill: { id: skill.id, title: skill.title } });
    const L = await loadLearner(uid(req), s);
    const ev = evaluateSkill(s, skill, L);
    const doc = L.topics.get(topic.id);
    const state = doc?.state ?? "not_started";
    const jr = !ev.dual || ev.jrLessonIds.has(topic.id);
    const canComplete = state !== "completed" && lessonGate("complete", L.skills.get(skill.id), topic.id, doc, jr);
    const canUndo = state === "completed" && lessonGate("undo", L.skills.get(skill.id), topic.id, doc, jr);
    const rows = await Revision.find({ userId: uid(req), topicId: topic.id }).lean<RevisionLean[]>();
    const pendingRows = rows.filter((r) => !r.completedAt && !r.suspended);
    const p = ev.pending.find((x) => x.kind === "lesson" && x.id === topic.id);
    res.json({
      topicId: topic.id,
      fixture: false,
      skill: { id: skill.id, title: skill.title, status: ev.status },
      state,
      completedAt: state === "completed" && doc ? new Date(doc.completedAt).toISOString() : null,
      completionLocalDate: doc?.completionLocalDate ?? null,
      canComplete,
      canUndo,
      reason: !canComplete && state !== "completed" ? "skill_not_active" : null,
      milestone: !ev.dual ? "core" : jr ? "jr" : "extended",
      tag: p ? (p.reopened ? "reopened" : "content_update") : null,
      revisions: { scheduled: rows.length, suspended: rows.some((r) => r.suspended), next: pendingRows.map((r) => r.dueDate).sort()[0] ?? null },
      prerequisiteWarnings: prerequisiteWarnings(s, skill, L),
      today: istDate(),
    });
  }));
  router.put("/topics/:topicId/lesson-completion", guard(async (req, res) => {
    if (!confirmBody.safeParse(req.body).success) return void sendError(req, res, 400, "confirmation_required", "Confirm that you completed this lesson");
    await completeLesson(uid(req), store.snapshot(), String(req.params.topicId));
    res.json({ ok: true });
  }));
  router.delete("/topics/:topicId/lesson-completion", guard(async (req, res) => {
    if (!confirmBody.safeParse(req.body).success) return void sendError(req, res, 400, "confirmation_required", "Confirm that you want to mark this lesson as not completed");
    await undoLesson(uid(req), store.snapshot(), String(req.params.topicId));
    res.json({ ok: true });
  }));

  // ----- external assessments -----
  router.get("/assessments", guard(async (req, res) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) return void sendError(req, res, 400, "invalid_input", "Invalid input");
    const s = store.snapshot();
    const L = await loadLearner(uid(req), s);
    const skillsById = new Map(s.catalog.skills.map((k) => [k.id, k]));
    const topicsById = new Map(s.catalog.topics.map((t) => [t.id, t]));
    const evs = new Map<string, SkillEval>();
    const items = s.catalog.externalAssessments
      .filter((a) => a.readiness === "published" && !a.fixture)
      .filter((a) => (!q.data.skill || a.skillId === q.data.skill) && (!q.data.topic || a.topicIds.includes(q.data.topic)))
      .map((a) => {
        const skill = skillsById.get(a.skillId) as Skill;
        const ev = evs.get(a.skillId) ?? evs.set(a.skillId, evaluateSkill(s, skill, L)).get(a.skillId)!;
        const doc = L.assessments.get(a.id);
        const completed = doc?.state === "completed";
        const jr = !ev.dual || ev.jrAssessmentIds.has(a.id);
        const canComplete = !completed && assessmentGate("complete", a, L.skills.get(a.skillId), doc, jr);
        const canUndo = completed && assessmentGate("undo", a, L.skills.get(a.skillId), doc, jr);
        const p = ev.pending.find((x) => x.kind === "assessment" && x.id === a.id);
        const topics = a.topicIds.map((t) => topicsById.get(t)).filter((t): t is NonNullable<typeof t> => !!t).sort((x, y) => x.order - y.order);
        return {
          id: a.id,
          title: a.title,
          provider: a.provider,
          url: a.url,
          host: new URL(a.url).hostname,
          required: a.required,
          scope: a.topicIds.length ? "topic" : "skill",
          skill: { id: skill.id, title: skill.title, order: skill.order },
          topics: topics.map((t) => ({ id: t.id, title: t.title })),
          topicOrder: topics[0]?.order ?? Number.MAX_SAFE_INTEGER, // skill-level assessments sort after every topic of their skill
          state: completed ? "completed" : "not_started",
          completedAt: completed && doc ? new Date(doc.completedAt).toISOString() : null,
          canComplete,
          canUndo,
          milestone: !ev.dual ? "core" : jr ? "jr" : "extended",
          reasonDisabled: !canComplete && !completed ? "skill_not_active" : null,
          pendingUpdate: !!p && !p.reopened,
          reopened: !!p && p.reopened,
        };
      })
      .filter((a) => !q.data.status || a.state === q.data.status)
      .sort((a, b) => a.skill.order - b.skill.order || a.topicOrder - b.topicOrder || a.title.localeCompare(b.title))
      .map(({ topicOrder, ...rest }) => (void topicOrder, rest));
    res.json({ assessments: items, contentVersion: s.contentVersion });
  }));
  router.put("/assessments/:id/completion", guard(async (req, res) => {
    if (!confirmBody.safeParse(req.body).success) return void sendError(req, res, 400, "confirmation_required", "Confirm that you completed this assessment");
    await completeAssessment(uid(req), store.snapshot(), String(req.params.id));
    res.json({ ok: true });
  }));
  router.delete("/assessments/:id/completion", guard(async (req, res) => {
    if (!confirmBody.safeParse(req.body).success) return void sendError(req, res, 400, "confirmation_required", "Confirm that you want to mark this assessment as not completed");
    await undoAssessment(uid(req), store.snapshot(), String(req.params.id));
    res.json({ ok: true });
  }));

  return router;
}
