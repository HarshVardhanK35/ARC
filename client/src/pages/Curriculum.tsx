import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/shell/Icon";
import { useBreakpoint, type Breakpoint } from "../hooks/useBreakpoint";
import { importanceLabel } from "../lib/format";
import { ActivationBlock } from "../components/ActivationBlock";
import { InlineRetry } from "../components/practice/bits";
import { getProgress, type SkillProgress } from "../lib/progress";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { useFetch } from "../hooks/useFetch";
import { getCurriculum, type Curriculum as CurriculumData, type CurriculumSkill } from "../lib/content";

const subtitle = (count: number | null) => `${count === null ? "Skills" : `${count} skills`} with priority, proficiency and prerequisites.`;

export function LoadingNote({ what }: { what: string }) {
  return (
    <p role="status" className="text-sm text-arc-text-muted">
      Loading {what}…
    </p>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
      <h2 className="text-base font-medium">Could not load this content</h2>
      <p className="mt-2 text-sm text-arc-text-muted">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 rounded-arc-button bg-arc-gold px-4 py-2 text-sm font-medium text-arc-ground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-arc-focus-ring"
      >
        Retry
      </button>
    </section>
  );
}

const label = (p: string) => p.charAt(0).toUpperCase() + p.slice(1);
const linkClass = "text-arc-text underline decoration-arc-text-muted underline-offset-2 hover:text-arc-gold";
const badge = "inline-flex h-[22px] items-center rounded-arc-control border border-arc-border-strong px-2 text-xs text-arc-text-nav";
const TEMPLATES = {
  desktop: "36px minmax(0,1.5fr) 44px 108px minmax(0,1.3fr) 150px 16px",
  tablet: "28px minmax(0,1fr) 40px 96px 150px 16px",
  mobile: "26px minmax(0,1fr) 16px",
} as const;
const TARGET_HELP = "Intended learning depth for this skill, not proficiency you have achieved.";

function TargetHeading() {
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <span className="relative inline-flex items-center gap-1">
      Target depth
      <button
        type="button"
        aria-label="About target depth"
        aria-describedby={id}
        onClick={() => setShow((v) => !v)}
        onMouseEnter={() => setShow(true)}
        onMouseLeave={() => setShow(false)}
        onFocus={() => setShow(true)}
        onBlur={() => setShow(false)}
        onKeyDown={(e) => e.key === "Escape" && setShow(false)}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-arc-text-muted hover:text-arc-text"
      >
        <Icon name="info" size={13} />
      </button>
      <span id={id} role="tooltip" hidden={!show} className="absolute top-full left-0 z-20 mt-1 w-56 rounded-arc-control border border-arc-border-strong bg-arc-raised p-2 text-xs font-normal text-arc-text-nav">
        {TARGET_HELP}
      </span>
    </span>
  );
}

function SkillRow({ skill, names, bp, progress, onChanged }: { skill: CurriculumSkill; names: Map<string, string>; bp: Breakpoint; progress?: SkillProgress; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  const titleId = useId();
  const available = skill.availability.status === "available";
  const num = String(skill.order).padStart(2, "0");
  const prereq = (
    <span className="pointer-events-auto relative z-10 text-sm text-arc-text-muted">
      {bp === "desktop" ? "" : "Prerequisites: "}
      {skill.prerequisiteSkillIds.length === 0
        ? "none"
        : skill.prerequisiteSkillIds.map((id, i) => (
            <span key={id}>
              {i > 0 && ", "}
              <a href={`#skill-${id}`} className={linkClass}>
                {names.get(id) ?? id}
              </a>
            </span>
          ))}
    </span>
  );
  const avail = (
    <span className="text-sm">
      <span className={available ? "text-arc-text" : "text-arc-text-muted"}>{available ? `Lessons available · ${skill.availability.publishedTopics}` : "Outline only"}</span>
      {!available && <span className="block text-xs text-arc-text-muted">content not published</span>}
    </span>
  );
  const prio = <span className={`${badge} ${skill.priority === "P0" ? "font-bold" : "font-semibold"} font-mono`}>{skill.priority}</span>;
  const target = <span className="text-sm text-arc-text-nav">{label(skill.targetProficiency)}</span>;
  const name = (
    <span className="min-w-0">
      <h3 id={titleId} className="font-display text-[14.5px] font-semibold text-arc-text tablet:text-[15px]">
        {skill.title}
      </h3>
      {bp !== "desktop" && <span className="mt-1 block">{prereq}</span>}
      {bp === "mobile" && (
        <span className="mt-1.5 flex flex-wrap items-center gap-2">
          {prio}
          {target}
          {avail}
        </span>
      )}
    </span>
  );
  return (
    <li id={`skill-${skill.id}`} className={`scroll-mt-4 border-t border-arc-border first:border-t-0 ${open ? "bg-arc-raised" : ""}`}>
      <div className="pointer-events-none relative grid min-h-[52px] items-center gap-x-3.5 px-4 py-3" style={{ gridTemplateColumns: TEMPLATES[bp] }}>
        <button type="button" aria-expanded={open} aria-controls={regionId} aria-labelledby={titleId} onClick={() => setOpen((v) => !v)} className="pointer-events-auto absolute inset-0 z-0 h-full w-full cursor-pointer rounded-none bg-transparent" />
        <span className="text-xs tabular-nums text-arc-text-muted" aria-label={`Sequence ${skill.order}`}>
          {num}
        </span>
        {name}
        {bp !== "mobile" && prio}
        {bp !== "mobile" && target}
        {bp === "desktop" && prereq}
        {bp !== "mobile" && avail}
        <Icon name="chevR" size={14} className={`text-arc-text-muted transition-transform duration-[120ms] ${open ? "rotate-90" : ""}`} />
      </div>
      <div id={regionId} hidden={!open} className="grid gap-6 px-4 pb-4 tablet:grid-cols-2 tablet:pl-[62px] tablet:gap-9">
        {progress && (
          <div className="tablet:col-span-2">
            <ActivationBlock skill={progress} onChanged={onChanged} />
          </div>
        )}
        <div>
          <h4 className="mb-2 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">Published lessons</h4>
          {skill.topics.length === 0 ? (
            <p className="text-sm text-arc-text-muted">None published.</p>
          ) : (
            <ul className="space-y-2 text-sm" aria-label={`Published lessons for ${skill.title}`}>
              {skill.topics.map((t) => (
                <li key={t.id}>
                  <Link to={`/learning/${skill.id}/${t.id}`} className={linkClass}>
                    {t.title}
                  </Link>
                  <span className="ml-2 text-xs text-arc-text-muted">{importanceLabel(t.importance)}</span>
                  {t.fixture && <span className="ml-2 text-xs text-arc-text-muted">Fixture — not syllabus content</span>}
                  {t.exerciseCount > 0 && (
                    <Link to={`/practice?topic=${encodeURIComponent(t.id)}`} className={`${linkClass} mt-1 flex min-h-8 items-center text-xs`}>
                      Practice this topic ({t.exerciseCount})
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        {skill.outline.length > 0 && (
          <div>
            <h4 className="mb-2 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">Proposed coverage (not a syllabus)</h4>
            <ul className="list-disc space-y-1 pl-5 text-sm text-arc-text-muted">
              {skill.outline.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </li>
  );
}

function Catalog({ data }: { data: CurriculumData }) {
  const bp = useBreakpoint();
  const prog = useFetch(getProgress, "progress", { refreshOnVisible: true });
  const progress = new Map((prog.status === "ready" ? prog.data.skills : []).map((k) => [k.id, k]));
  if (data.skills.length === 0) {
    return <EmptyState title="No skills in the catalog">The curriculum catalog has no skills yet.</EmptyState>;
  }
  const names = new Map(data.skills.map((s) => [s.id, s.title]));
  const count = (p: string) => data.skills.filter((s) => s.priority === p).length;
  const available = data.skills.filter((s) => s.availability.status === "available").length;
  const categories = [...data.categories].sort((a, b) => a.order - b.order).filter((c) => data.skills.some((s) => s.categoryId === c.id));

  return (
    <>
      <p className="mb-4 text-sm text-arc-text-muted" aria-label="Catalog summary">
        {data.skills.length} skills · {count("P0")} P0 · {count("P1")} P1 · {count("P2")} P2 · {available} with published lessons · catalog {data.contentVersion}
      </p>
      {prog.status === "error" && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-arc-text-muted">
          <span>Could not load your skill progress.</span>
          <InlineRetry onClick={prog.retry} />
        </div>
      )}
      <nav aria-label="Jump to category" className="mb-6 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-arc-text-muted">Jump to</span>
        {categories.map((c) => (
          <a key={c.id} href={`#cat-${c.id}`} className="inline-flex min-h-8 items-center rounded-arc-control border border-arc-border-strong px-2.5 text-arc-text-nav hover:bg-arc-hover-strong hover:text-arc-text">
            {c.title}
          </a>
        ))}
      </nav>
      <div className="overflow-hidden rounded-arc-panel border border-arc-border bg-arc-surface">
        {bp !== "mobile" && (
          <div className="grid gap-x-3.5 border-b border-arc-border-strong px-4 py-2.5 text-xs font-semibold text-arc-text-muted" style={{ gridTemplateColumns: TEMPLATES[bp] }} aria-hidden={false}>
            <span>#</span>
            <span>Skill</span>
            <span>Prio</span>
            <TargetHeading />
            {bp === "desktop" && <span>Prerequisites</span>}
            <span>Availability</span>
            <span />
          </div>
        )}
        {categories.map((cat) => {
          const skills = data.skills.filter((s) => s.categoryId === cat.id).sort((a, b) => a.order - b.order);
          return (
            <section key={cat.id} aria-labelledby={`cat-${cat.id}`} className="scroll-mt-4">
              <h2 id={`cat-${cat.id}`} className="scroll-mt-4 border-b border-arc-border bg-arc-bar px-4 py-2.5 font-display text-[15px] font-semibold text-arc-text">
                {cat.title} <span className="text-sm font-normal text-arc-text-muted">({skills.length})</span>
              </h2>
              <ul>
                {skills.map((s) => (
                  <SkillRow key={s.id} skill={s} names={names} bp={bp} progress={progress.get(s.id)} onChanged={prog.refresh} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

export default function Curriculum() {
  const state = useFetch(getCurriculum, "curriculum");
  return (
    <>
      <PageHeader title="Curriculum" subtitle={subtitle(state.status === "ready" ? state.data.skills.length : null)} />
      {state.status === "loading" && <LoadingNote what="curriculum" />}
      {state.status === "error" && <ErrorNote message={state.message} onRetry={state.retry} />}
      {state.status === "ready" && <Catalog data={state.data} />}
    </>
  );
}
