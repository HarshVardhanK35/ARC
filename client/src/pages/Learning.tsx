import { lazy, Suspense } from "react";
import { Link, useParams } from "react-router-dom";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { Icon } from "../components/shell/Icon";
import { StatusGlyph } from "../components/practice/bits";
import { useBreakpoint } from "../hooks/useBreakpoint";
import { useFetch } from "../hooks/useFetch";
import { getCurriculum, getLesson, type CurriculumSkill, type Lesson, type LessonLink } from "../lib/content";
import { formatDay, importanceLabel } from "../lib/format";
import { LessonCompletionBar } from "../components/LessonCompletionBar";
import { PrerequisiteNote } from "../components/ActivationBlock";
import { MilestoneTag, Tag } from "../components/practice/bits";
import { getLessonProgress, getProgress, getTopicStates } from "../lib/progress";
import { stickyBottom } from "../lib/layout";
import { ErrorNote, LoadingNote } from "./Curriculum";

// The Markdown renderer, highlighter and their CSS load only when a lesson is opened.
const MarkdownView = lazy(() => import("../components/lesson/MarkdownView"));

const linkClass = "text-arc-text underline decoration-arc-text-muted underline-offset-2 hover:text-arc-gold";
// Mobile chips scroll sideways in one row (no wrapping); the side list wraps long skill names inside its 200/240 px column.
const chipBase = "inline-flex min-h-11 items-center rounded-arc-control border border-arc-border-strong px-3 text-sm text-arc-text-nav hover:bg-arc-hover-strong hover:text-arc-text desktop:min-h-9";
const chipRow = `${chipBase} flex-none whitespace-nowrap`;
const chipSide = `${chipBase} w-full min-w-0 py-2 text-left break-words`;
const exerciseText = (n: number) => (n > 0 ? `${n} ${n === 1 ? "exercise" : "exercises"}` : "No exercises");

function SkillSection({ s, states, warnings }: { s: CurriculumSkill; states: Map<string, { state: string; tag: string | null; milestone?: string }>; warnings: { id: string; title: string }[] }) {
  return (
    <section id={`learn-${s.id}`} aria-label={s.title} className="scroll-mt-4">
      <h2 className="mb-3 font-display text-lg font-semibold">{s.title}</h2>
      {warnings.length > 0 && (
        <div className="mb-3">
          <PrerequisiteNote warnings={warnings} />
        </div>
      )}
      <ul className="grid gap-3 tablet:grid-cols-2 desktop:grid-cols-3">
        {s.topics.map((t) => (
          <li key={t.id} className="min-h-[128px] rounded-arc-card border border-arc-border bg-arc-surface hover:bg-arc-hover">
            <Link to={`/learning/${s.id}/${t.id}`} className="flex h-full min-h-[128px] flex-col justify-between gap-3 p-[18px_20px]">
              <span className="flex items-start gap-2">
                {!t.fixture && <StatusGlyph status={states.get(t.id)?.state === "completed" ? "completed" : "not_started"} size={18} />}
                <span className="font-display text-base font-semibold text-arc-text">{t.title}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-arc-text-muted">
                <span>{exerciseText(t.exerciseCount)}</span>
                <span>· {importanceLabel(t.importance)}</span>
                {t.fixture && <span>Fixture — not syllabus content</span>}
                {states.get(t.id)?.state === "completed" && <span>· Completed</span>}
                <MilestoneTag milestone={states.get(t.id)?.milestone} />
                {states.get(t.id)?.tag === "reopened" && <Tag dashed icon="reopen">Reopened</Tag>}
                {states.get(t.id)?.tag === "content_update" && <Tag dashed icon="plus">Content update</Tag>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LessonIndex() {
  const bp = useBreakpoint();
  const state = useFetch(getCurriculum, "curriculum");
  const states = useFetch(getTopicStates, "topic-states", { refreshOnVisible: true });
  const prog = useFetch(getProgress, "progress", { refreshOnVisible: true });
  const topicStates = states.status === "ready" ? states.data : new Map<string, { state: string; tag: string | null; milestone?: string }>();
  const warningsBySkill = new Map((prog.status === "ready" ? prog.data.skills : []).map((k) => [k.id, k.prerequisiteWarnings]));
  return (
    <>
      <PageHeader title="Learning" subtitle="Lessons you can read now.">
        {state.status === "ready" && (
          <Link to="/curriculum" className={`${linkClass} text-sm`}>
            Browse all {state.data.skills.length} skills in Curriculum
          </Link>
        )}
      </PageHeader>
      {state.status === "loading" && <LoadingNote what="lessons" />}
      {state.status === "error" && <ErrorNote message={state.message} onRetry={state.retry} />}
      {state.status === "ready" &&
        (() => {
          const skills = state.data.skills.filter((s) => s.topics.length > 0).sort((a, b) => a.order - b.order);
          if (skills.length === 0) {
            return (
              <EmptyState title="No lessons published yet">
                Skills are registered as outlines. A lesson appears here only after it has been written, verified and published.
              </EmptyState>
            );
          }
          const list = (
            <nav aria-label="Skills with lessons" className={bp === "mobile" ? "-mx-5 mb-5 flex gap-2 overflow-x-auto px-5 pb-1" : "sticky top-4 flex min-w-0 flex-col gap-1 self-start"}>
              {bp !== "mobile" && <p className="mb-1 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">Skills with lessons</p>}
              {skills.map((s) => (
                <a key={s.id} href={`#learn-${s.id}`} className={bp === "mobile" ? chipRow : chipSide}>
                  {s.title}
                </a>
              ))}
            </nav>
          );
          const body = (
            <div className="min-w-0 space-y-8">
              {skills.map((s) => (
                <SkillSection key={s.id} s={s} states={topicStates} warnings={warningsBySkill.get(s.id) ?? []} />
              ))}
            </div>
          );
          return bp === "mobile" ? (
            <>
              {list}
              {body}
            </>
          ) : (
            <div className={`grid items-start gap-8 ${bp === "desktop" ? "grid-cols-[240px_1fr]" : "grid-cols-[200px_1fr]"}`}>
              {list}
              {body}
            </div>
          );
        })()}
    </>
  );
}

const NotAvailable = ({ children }: { children?: string }) => (
  <>
    <PageHeader title="Learning" subtitle="Lessons you can read now." />
    <EmptyState title="Lesson not available">
      {children ?? "This lesson does not exist or has not been published."}{" "}
      <Link to="/curriculum" className={linkClass}>
        Back to the curriculum
      </Link>
    </EmptyState>
  </>
);

function Step({ label, to, link, align }: { label: string; to: string; link: LessonLink | null; align: "left" | "right" }) {
  return link ? (
    <Link to={`/learning/${to}/${link.id}`} className={`${linkClass} flex min-h-11 flex-col justify-center ${align === "right" ? "items-end text-right" : ""}`}>
      <span className="text-xs text-arc-text-muted">{align === "left" ? "← " : ""}{label}{align === "right" ? " →" : ""}</span>
      {link.title}
    </Link>
  ) : (
    <span />
  );
}

function LessonFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
      <h2 className="text-base font-medium">Could not load this lesson</h2>
      <p className="mt-2 text-sm text-arc-text-muted">Unable to load the lesson. Check your connection and try again.</p>
      <button type="button" onClick={onRetry} className="mt-4 inline-flex min-h-11 items-center rounded-arc-button bg-arc-gold px-4 text-sm font-semibold text-arc-ground hover:opacity-90">
        Retry
      </button>
    </section>
  );
}

function LessonView({ skillId, topicId }: { skillId: string; topicId: string }) {
  const bp = useBreakpoint();
  const state = useFetch(() => getLesson(topicId), topicId);
  const lpState = useFetch(() => getLessonProgress(topicId), `lp:${topicId}`, { refreshOnVisible: true });
  const lp = lpState.status === "ready" ? lpState.data : null;
  if (state.status === "loading") {
    return (
      <>
        <PageHeader title="Learning" subtitle="Lessons you can read now." />
        <LoadingNote what="lesson" />
      </>
    );
  }
  if (state.status === "error") {
    if (state.httpStatus === 404) return <NotAvailable />;
    return (
      <>
        <PageHeader title="Learning" subtitle="Lessons you can read now." />
        <LessonFailure onRetry={state.retry} />
      </>
    );
  }
  const lesson: Lesson = state.data;
  if (lesson.skill.id !== skillId) return <NotAvailable />;
  const n = lesson.topic.exerciseCount ?? 0;
  const mins = lesson.topic.estimatedLearningMinutes;

  const facts = (
    <section aria-label="Lesson details" className="rounded-arc-card border border-arc-border bg-arc-surface p-4">
      <h2 className="mb-2 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">This lesson</h2>
      <dl className="space-y-2 text-sm">
        <div>
          <dt className="text-xs text-arc-text-muted">Skill</dt>
          <dd>{lesson.skill.title}</dd>
        </div>
        {mins != null && (
          <div>
            <dt className="text-xs text-arc-text-muted">Estimated time</dt>
            <dd>{mins} minutes</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-arc-text-muted">Importance</dt>
          <dd>{importanceLabel(lesson.topic.importance)}</dd>
        </div>
      </dl>
    </section>
  );
  const practice =
    n > 0 ? (
      <section aria-label="Practice" className="rounded-arc-card border border-arc-border bg-arc-surface p-4">
        <p className="mb-3 text-sm text-arc-text-muted">Read the lesson first if it is new to you. Exercises are never blocked.</p>
        <Link to={`/practice?topic=${encodeURIComponent(lesson.topic.id)}`} className="inline-flex min-h-11 items-center gap-2 rounded-arc-button bg-arc-gold px-4 text-sm font-semibold text-arc-ground hover:opacity-90">
          Practice this topic ({n})
        </Link>
      </section>
    ) : null;

  const revisionLine = lp && !lp.fixture && lp.revisions && lp.revisions.scheduled > 0 && (
    <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-arc-text-muted">
      <Icon name="cal" size={14} />
      {lp.revisions.suspended ? "Revisions: suspended" : `Revisions: ${lp.revisions.scheduled} scheduled${lp.revisions.next ? `, next ${formatDay(lp.revisions.next)}` : ""}`}
      <MilestoneTag milestone={lp.milestone} />
      {lp.tag === "reopened" && <Tag dashed icon="reopen">Reopened</Tag>}
      {lp.tag === "content_update" && <Tag dashed icon="plus">Content update</Tag>}
    </p>
  );
  const tagLine = lp && !lp.fixture && !revisionLine && (lp.tag || lp.milestone === "extended" || lp.milestone === "jr") && (
    <p className="mb-4 flex flex-wrap items-center gap-2"><MilestoneTag milestone={lp.milestone} />{lp.tag === null ? null : lp.tag === "reopened" ? <Tag dashed icon="reopen">Reopened</Tag> : <Tag dashed icon="plus">Content update</Tag>}</p>
  );
  const prereq = lp?.prerequisiteWarnings && lp.prerequisiteWarnings.length > 0 && (
    <div className="mb-4 max-w-[720px]">
      <PrerequisiteNote warnings={lp.prerequisiteWarnings} />
    </div>
  );
  const bar = lp && !lp.fixture ? <LessonCompletionBar lp={lp} onChanged={lpState.refresh} sticky={bp === "desktop"} /> : null;
  const article = (
    <article aria-label={lesson.topic.title} className="min-w-0">
      <Suspense fallback={<LoadingNote what="lesson" />}>
        <MarkdownView source={lesson.markdown} pageTitle={lesson.topic.title} />
      </Suspense>
    </article>
  );
  const fixture = lesson.topic.fixture && (
    <p className="mb-6 max-w-[72ch] rounded-arc-card border border-arc-border-strong bg-arc-surface p-3 text-sm text-arc-text-muted">
      Fixture lesson — it verifies the content pipeline and is not part of the {lesson.skill.title} syllabus.
    </p>
  );

  if (bp === "desktop") {
    return (
      <>
        <PageHeader title={lesson.topic.title} subtitle={lesson.skill.title} />
        {fixture}
        {prereq}
        {revisionLine}
        {tagLine}
        <div className="grid grid-cols-[minmax(0,720px)_280px] justify-center gap-16">
          {article}
          <aside className="sticky top-5 flex flex-col gap-3 self-start">
            <Link to="/curriculum" className={`${linkClass} inline-flex min-h-8 items-center gap-1.5 text-sm`}>
              <Icon name="arrowL" size={14} /> Back to curriculum
            </Link>
            {facts}
            {practice}
            <nav aria-label="Lesson navigation" className="flex flex-col gap-1 border-t border-arc-border pt-3 text-sm">
              <Step label="Previous" to={lesson.skill.id} link={lesson.navigation.previous} align="left" />
              <Step label="Next" to={lesson.skill.id} link={lesson.navigation.next} align="left" />
            </nav>
          </aside>
        </div>
        {bar}
      </>
    );
  }
  return (
    <>
      <PageHeader title={lesson.topic.title} subtitle={lesson.skill.title} />
      {fixture}
      {prereq}
      {revisionLine}
      {tagLine}
      <div className="max-w-[720px] space-y-6">
        {facts}
        {article}
      </div>
      <div className="sticky z-10 mt-8 max-w-[720px] bg-arc-bar" style={stickyBottom(bp)}>
      {bar}
      <nav aria-label="Lesson navigation" className="grid items-center gap-2 border-t border-arc-border bg-arc-bar px-3 py-2" style={{ gridTemplateColumns: bp === "tablet" ? "1fr 1.3fr 1fr" : "48px 1fr 48px" }}>
        {lesson.navigation.previous ? (
          <Link to={`/learning/${lesson.skill.id}/${lesson.navigation.previous.id}`} aria-label={`Previous: ${lesson.navigation.previous.title}`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-arc-button border border-arc-border-strong bg-arc-raised text-sm">
            <Icon name="arrowL" size={16} />
            {bp === "tablet" && "Previous"}
          </Link>
        ) : (
          <span />
        )}
        {n > 0 ? (
          <Link to={`/practice?topic=${encodeURIComponent(lesson.topic.id)}`} className="inline-flex min-h-11 items-center justify-center rounded-arc-button bg-arc-gold px-3 text-sm font-semibold text-arc-ground">
            Practice this topic ({n})
          </Link>
        ) : (
          <span />
        )}
        {lesson.navigation.next ? (
          <Link to={`/learning/${lesson.skill.id}/${lesson.navigation.next.id}`} aria-label={`Next: ${lesson.navigation.next.title}`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-arc-button border border-arc-border-strong bg-arc-raised text-sm">
            {bp === "tablet" && "Next"}
            <Icon name="arrowR" size={16} />
          </Link>
        ) : (
          <span />
        )}
      </nav>
      </div>
    </>
  );
}

export default function Learning() {
  const { skillId, topicId, subtopicId } = useParams();
  if (!skillId || !topicId) return <LessonIndex />;
  if (subtopicId) return <NotAvailable>Subtopic lessons are not available yet.</NotAvailable>;
  return <LessonView key={topicId} skillId={skillId} topicId={topicId} />;
}
