import { extractRevision, type RevisionContent } from "./revision";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { validateCatalog } from "./validate";
import type { Catalog } from "./schema";

// Catalog loader / importer. Validates a whole release (catalog.json + published lesson files) and checks it against the
// durable release lock before anything is served. It never mutates the previous snapshot: callers swap only on success.

export const CATALOG_FILE = "catalog.json";
export const LOCK_FILE = "release-lock.json";
const MAX_CATALOG_BYTES = 5 * 1024 * 1024;
export const MAX_LESSON_BYTES = 256 * 1024;

export interface LessonText {
  text: string;
  sha256: string;
}

export interface Snapshot {
  catalog: Catalog;
  contentVersion: string;
  digest: string;
  lessons: Map<string, LessonText>; // topicId -> lesson, published topics only
  revisionContent: Map<string, RevisionContent>; // topicId -> parsed Revision section (published real topics that have a valid one)
  // Private, server-side only: hints, hidden tests and the reference solution of published exercises. Never in any projection.
  privateExercises: Map<string, PrivateExercise>;
  // Private, server-side only: Lab hints, evaluation reference and criteria, and the complete reference solution of published Lab exercises.
  privateLab: Map<string, PrivateLab>;
  trackLessons: Map<string, LessonText>; // unitId -> learning Markdown, published units only
  // Private, server-side only: hidden reference answers of published track questions. Revealed only after a successful evaluation.
  privateTrack: Map<string, PrivateTrackQuestion>;
  locked: boolean; // this contentVersion is recorded in the release lock with the same digest
}

export interface PrivateExercise {
  hints: string[];
  solution: LessonText;
  hiddenTestCases: { name: string; input: string; expected: string }[];
}

export interface PrivateLab {
  hints: string[];
  solution: LessonText;
  reference: LessonText;
  criteria: string[];
}

export interface PrivateTrackQuestion {
  reference: LessonText;
  keyPoints: string[];
  ownershipNote: string | null;
}

export interface ReleaseLock {
  lockVersion: 1;
  // "<type>:<id>" -> parent, for every id ever locked. Append-only: nothing is removed.
  ids: Record<string, { parentId: string | null }>;
  releases: { contentVersion: string; digest: string }[];
}

export interface LoadOptions {
  requireLock?: boolean; // default true
}

export interface LoadResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  snapshot?: Snapshot;
}

const sha256 = (data: string | Buffer) => crypto.createHash("sha256").update(data).digest("hex");

// Stable stringify: object keys sorted, so the digest does not depend on key order.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// Every id in a catalog with its parent, keyed "<type>:<id>".
export function catalogIds(c: Catalog): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const x of c.categories) m.set(`category:${x.id}`, null);
  for (const x of c.skills) m.set(`skill:${x.id}`, x.categoryId);
  for (const x of c.modules) m.set(`module:${x.id}`, x.skillId);
  for (const x of c.topics) m.set(`topic:${x.id}`, x.skillId);
  for (const x of c.subtopics) m.set(`subtopic:${x.id}`, x.topicId);
  for (const x of c.exercises) m.set(`exercise:${x.id}`, x.skillId);
  for (const x of c.questions) m.set(`question:${x.id}`, null);
  for (const x of c.blueprints) m.set(`blueprint:${x.id}`, null);
  for (const x of c.rubrics) m.set(`rubric:${x.id}`, null);
  for (const x of c.externalAssessments) m.set(`assessment:${x.id}`, x.skillId);
  for (const x of c.learningTracks) m.set(`track:${x.id}`, null);
  for (const x of c.trackUnits) m.set(`trackunit:${x.id}`, x.trackId);
  for (const x of c.trackQuestions) m.set(`trackquestion:${x.id}`, x.trackId);
  for (const x of c.labExercises) m.set(`lab:${x.id}`, null);
  return m;
}

// Release digest: registry + published topics + published lesson bytes. Draft/validated edits do not change it.
export function releaseDigest(c: Catalog, lessons: Map<string, LessonText>, privateExercises: Map<string, PrivateExercise> = new Map(), trackLessons: Map<string, LessonText> = new Map(), privateTrack: Map<string, PrivateTrackQuestion> = new Map(), privateLab: Map<string, PrivateLab> = new Map()): string {
  const published = c.topics.filter((t) => t.readiness === "published");
  const exercises = c.exercises.filter((e) => e.readiness === "published");
  const base: Record<string, unknown> = {
    categories: c.categories,
    skills: c.skills,
    modules: c.modules,
    topics: published,
    lessons: published.map((t) => [t.id, lessons.get(t.id)?.sha256 ?? null]),
  };
  // Included only when exercises are published, so releases without exercises keep their recorded digest.
  if (exercises.length) {
    base.exercises = exercises.map((e) => {
      const p = privateExercises.get(e.id);
      return { exercise: e, hints: p?.hints ?? null, hidden: p?.hiddenTestCases ?? null, solutionSha: p?.solution.sha256 ?? null };
    });
  }
  // Included only when assessments are published, so earlier releases keep their recorded digest.
  const assessments = c.externalAssessments.filter((a) => a.readiness === "published");
  if (assessments.length) base.assessments = assessments;
  // Included only when track content is published, so earlier releases keep their recorded digest.
  const pubTracks = c.learningTracks.filter((t) => t.readiness === "published");
  if (pubTracks.length) {
    base.tracks = {
      tracks: pubTracks,
      units: c.trackUnits.filter((u) => u.readiness === "published").map((u) => [u, trackLessons.get(u.id)?.sha256 ?? null]),
      questions: c.trackQuestions.filter((q) => q.readiness === "published").map((q) => [q, privateTrack.get(q.id)?.reference.sha256 ?? null, privateTrack.get(q.id)?.keyPoints ?? null, privateTrack.get(q.id)?.ownershipNote ?? null]),
    };
  }
  // Included only when Lab exercises are published, so earlier releases keep their recorded digest.
  const labs = c.labExercises.filter((l) => l.readiness === "published");
  if (labs.length) base.lab = labs.map((l) => { const p = privateLab.get(l.id); return { exercise: l, hints: p?.hints ?? null, criteria: p?.criteria ?? null, solutionSha: p?.solution.sha256 ?? null, referenceSha: p?.reference.sha256 ?? null }; });
  return sha256(canonical(base));
}

function readLock(dir: string): { lock: ReleaseLock | null; error?: string } {
  const file = path.join(dir, LOCK_FILE);
  if (!fs.existsSync(file)) return { lock: null };
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ReleaseLock>;
    const ok =
      raw.lockVersion === 1 &&
      !!raw.ids && typeof raw.ids === "object" && !Array.isArray(raw.ids) &&
      Object.values(raw.ids).every((v) => v && typeof v === "object" && (v.parentId === null || typeof v.parentId === "string")) &&
      Array.isArray(raw.releases) &&
      raw.releases.every((r) => r && typeof r.contentVersion === "string" && typeof r.digest === "string");
    if (!ok) return { lock: null, error: `${LOCK_FILE} is corrupt (unexpected structure)` };
    return { lock: raw as ReleaseLock };
  } catch {
    return { lock: null, error: `${LOCK_FILE} is corrupt (not valid JSON)` };
  }
}

// Reads one lesson safely: relative lessons/*.md path, resolved inside the content root, no symlinks, size-capped, UTF-8.
function readLesson(root: string, realRoot: string, rel: string, prefix: "lessons/" | "solutions/" | "references/" = "lessons/"): { lesson?: LessonText; error?: string } {
  const kind = prefix === "lessons/" ? "lesson" : prefix === "solutions/" ? "solution" : "reference answer";
  if (!rel.startsWith(prefix) || !rel.endsWith(".md")) return { error: `${kind} path must be ${prefix}**/*.md, got "${rel}"` };
  const full = path.resolve(root, rel);
  if (full !== root && !full.startsWith(root + path.sep)) return { error: `${kind} path escapes the content directory: ${rel}` };
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(full);
  } catch {
    return { error: `${kind} file not found: ${rel}` };
  }
  if (stat.isSymbolicLink()) return { error: `${kind} file is a symbolic link: ${rel}` };
  if (!stat.isFile()) return { error: `${kind} path is not a file: ${rel}` };
  if (stat.size > MAX_LESSON_BYTES) return { error: `${kind} file exceeds ${MAX_LESSON_BYTES} bytes: ${rel}` };
  const real = fs.realpathSync(full);
  if (!real.startsWith(realRoot + path.sep)) return { error: `${kind} file resolves outside the content directory: ${rel}` };
  const bytes = fs.readFileSync(full);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { error: `${kind} file is not valid UTF-8: ${rel}` };
  }
  if (text.includes("\0")) return { error: `${kind} file contains NUL bytes: ${rel}` };
  return { lesson: { text, sha256: sha256(bytes) } };
}

// Validates a complete release from a content directory. Collects every problem; never throws for bad content.
export function loadRelease(dir: string, options: LoadOptions = {}): LoadResult {
  const requireLock = options.requireLock ?? true;
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (): LoadResult => ({ ok: false, errors, warnings });

  const root = path.resolve(dir);
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    errors.push("content directory not found");
    return fail();
  }

  const catalogFile = path.join(root, CATALOG_FILE);
  let json: unknown;
  try {
    const stat = fs.statSync(catalogFile);
    if (stat.size > MAX_CATALOG_BYTES) {
      errors.push(`${CATALOG_FILE} exceeds ${MAX_CATALOG_BYTES} bytes`);
      return fail();
    }
    json = JSON.parse(fs.readFileSync(catalogFile, "utf8"));
  } catch {
    errors.push(`${CATALOG_FILE} is missing or is not valid JSON`);
    return fail();
  }

  const validated = validateCatalog(json);
  if (!validated.ok || !validated.catalog) {
    errors.push(...validated.errors);
    return fail();
  }
  const catalog = validated.catalog;

  // Every validated/published topic needs its lesson file; only published lessons are kept for serving.
  const lessons = new Map<string, LessonText>();
  const revisionContent = new Map<string, RevisionContent>();
  for (const t of catalog.topics) {
    if (t.readiness === "draft") continue;
    const r = readLesson(root, realRoot, t.lessonPath);
    if (r.error) errors.push(`topic ${t.id}: ${r.error}`);
    else if (t.readiness === "published" && r.lesson) {
      lessons.set(t.id, r.lesson);
      if (!t.fixture) {
        // A malformed Revision section is an error. A missing one is a WARNING (the session then shows a notice): the lesson contract still
        // requires it, and this can become an error once real lessons exist.
        const x = extractRevision(r.lesson.text);
        if (x.ok) revisionContent.set(t.id, x.content);
        else if (x.missing) warnings.push(`topic ${t.id}: lesson has no Revision section (revision sessions will show a notice)`);
        else errors.push(`topic ${t.id}: Revision section: ${x.error}`);
      }
    }
  }

  // Validated/published exercises need their reference solution file; only published ones are kept (privately) for serving.
  const privateExercises = new Map<string, PrivateExercise>();
  for (const e of catalog.exercises) {
    if (e.readiness === "draft") continue;
    const key = catalog.exerciseKeys.find((k) => k.exerciseId === e.id);
    if (!key) continue; // reported by the validator
    const r = readLesson(root, realRoot, key.solutionPath, "solutions/");
    if (r.error) errors.push(`exercise ${e.id}: ${r.error}`);
    else if (e.readiness === "published" && r.lesson) privateExercises.set(e.id, { hints: key.hints, solution: r.lesson, hiddenTestCases: key.hiddenTestCases });
  }
  // Track units: learning Markdown of validated/published units; published ones are served. Questions: hidden reference answers (private).
  const trackLessons = new Map<string, LessonText>();
  for (const u of catalog.trackUnits) {
    if (u.readiness === "draft") continue;
    const r = readLesson(root, realRoot, u.lessonPath);
    if (r.error) errors.push(`track unit ${u.id}: ${r.error}`);
    else if (u.readiness === "published" && r.lesson) trackLessons.set(u.id, r.lesson);
  }
  const privateTrack = new Map<string, PrivateTrackQuestion>();
  for (const q of catalog.trackQuestions) {
    if (q.readiness === "draft") continue;
    const key = catalog.trackQuestionKeys.find((k) => k.questionId === q.id);
    if (!key) continue; // reported by the validator
    const r = readLesson(root, realRoot, key.referencePath, "references/");
    if (r.error) errors.push(`track question ${q.id}: ${r.error}`);
    else if (q.readiness === "published" && r.lesson) privateTrack.set(q.id, { reference: r.lesson, keyPoints: key.keyPoints, ownershipNote: key.ownershipNote ?? null });
  }
  // Lab exercises: validated/published ones need their reference solution and evaluation reference files; only published ones are kept (privately).
  const privateLab = new Map<string, PrivateLab>();
  for (const l of catalog.labExercises) {
    if (l.readiness === "draft") continue;
    const key = catalog.labExerciseKeys.find((k) => k.exerciseId === l.id);
    if (!key) continue; // reported by the validator
    const sol = readLesson(root, realRoot, key.solutionPath, "solutions/");
    const ref = readLesson(root, realRoot, key.evaluationReferencePath, "references/");
    if (sol.error) errors.push(`lab exercise ${l.id}: ${sol.error}`);
    if (ref.error) errors.push(`lab exercise ${l.id}: ${ref.error}`);
    if (l.readiness === "published" && sol.lesson && ref.lesson) privateLab.set(l.id, { hints: key.hints, solution: sol.lesson, reference: ref.lesson, criteria: key.criteria });
  }
  if (errors.length) return fail();

  const digest = releaseDigest(catalog, lessons, privateExercises, trackLessons, privateTrack, privateLab);

  // Durable release compatibility against the lock file (not against any in-memory state).
  const { lock, error: lockError } = readLock(root);
  if (lockError) {
    errors.push(lockError);
    return fail();
  }
  let locked = false;
  if (!lock) {
    if (requireLock) {
      errors.push(`${LOCK_FILE} is missing; run "npm run content:lock" to record the first release`);
      return fail();
    }
  } else {
    const current = catalogIds(catalog);
    for (const [key, v] of Object.entries(lock.ids)) {
      if (!current.has(key)) errors.push(`released id ${key} is missing from the catalog (ids are permanent)`);
      else if (current.get(key) !== v.parentId) errors.push(`released id ${key} changed parent from ${v.parentId ?? "none"} to ${current.get(key) ?? "none"}`);
    }
    const same = lock.releases.find((r) => r.contentVersion === catalog.contentVersion);
    if (same && same.digest !== digest) {
      errors.push(`contentVersion ${catalog.contentVersion} is already released with different published content; use a new contentVersion`);
    }
    locked = !!same && same.digest === digest;
    if (!same) warnings.push(`contentVersion ${catalog.contentVersion} is not in ${LOCK_FILE}; run "npm run content:lock" to record it`);
  }
  if (errors.length) return fail();

  return { ok: true, errors, warnings, snapshot: { catalog, contentVersion: catalog.contentVersion, digest, lessons, revisionContent, privateExercises, trackLessons, privateTrack, privateLab, locked } };
}

// Records a validated release in the lock: appends new ids and the release; removes nothing. Explicit developer action only.
export function writeLock(dir: string): LoadResult {
  const result = loadRelease(dir, { requireLock: false });
  if (!result.ok || !result.snapshot) return result;
  const root = path.resolve(dir);
  const { lock } = readLock(root);
  const next: ReleaseLock = lock ?? { lockVersion: 1, ids: {}, releases: [] };
  for (const [key, parentId] of catalogIds(result.snapshot.catalog)) next.ids[key] ??= { parentId };
  const { contentVersion, digest } = result.snapshot;
  if (!next.releases.some((r) => r.contentVersion === contentVersion)) next.releases.push({ contentVersion, digest });
  const sorted: ReleaseLock = { lockVersion: 1, ids: Object.fromEntries(Object.keys(next.ids).sort().map((k) => [k, next.ids[k]])), releases: next.releases };
  const tmp = path.join(root, `${LOCK_FILE}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(sorted, null, 2) + "\n");
  fs.renameSync(tmp, path.join(root, LOCK_FILE));
  return { ...result, snapshot: { ...result.snapshot, locked: true } };
}
