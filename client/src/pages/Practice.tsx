import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { PracticeTabs } from "../components/practice/PracticeTabs";
import { Disclosure } from "../components/Disclosure";
import { Badge, SelectBox, StatusGlyph, btn, btnPrimary, selectClass } from "../components/practice/bits";
import { Icon } from "../components/shell/Icon";
import { useBreakpoint, type Breakpoint } from "../hooks/useBreakpoint";
import { useFetch } from "../hooks/useFetch";
import { difficultyLabel, formatDate, statusLabel, typeLabel } from "../lib/format";
import { getCurriculum, type Curriculum } from "../lib/content";
import { getSummary, listExercises, type ExerciseListItem, type ListFilters, type Summary } from "../lib/practice";
import { ErrorNote, LoadingNote } from "./Curriculum";

const TYPES = ["coding", "debugging", "prediction"];
const STATUSES = ["not_started", "in_progress", "completed"];
const FILTER_KEYS = ["skill", "topic", "type", "status"] as const;

const EMPTY_ROWS: ExerciseListItem[] = [];
const field = "min-h-11 w-full rounded-arc-control border border-arc-border-strong bg-arc-surface px-3 text-sm text-arc-text desktop:min-h-10";

function Breakdown({ s, filters, onPick }: { s: Summary; filters: ListFilters; onPick: (f: ListFilters) => void }) {
  const row = (selected: boolean) =>
    `flex w-full min-h-11 items-center justify-between gap-3 rounded-arc-control px-3 py-2 text-left text-sm hover:bg-arc-hover-strong ${selected ? "bg-arc-raised text-arc-text" : "text-arc-text-nav"}`;
  return (
    <div className="space-y-5">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-arc-text-muted">Practical completion</p>
        <p className="mt-1 font-display text-[34px] leading-none font-semibold desktop:text-[40px]">{s.overall.percent}%</p>
        <p className="mt-1 text-sm">
          {s.overall.completed} of {s.overall.total}
        </p>
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-arc-border-strong"
          role="progressbar"
          aria-label={`${s.overall.completed} of ${s.overall.total} completed`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={s.overall.percent}
        >
          <div className="h-full bg-arc-text" style={{ width: `${s.overall.percent}%` }} />
        </div>
        <p className="mt-2 text-xs text-arc-text-muted">Self-attested. Fixtures excluded.</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {TYPES.map((t) => {
          const r = s.byType.find((x) => x.id === t);
          return (
            <div key={t} className="contents">
              <dt className="text-arc-text-muted">{typeLabel(t)}</dt>
              <dd className="text-right tabular-nums">{r ? `${r.completed}/${r.total}` : "0/0"}</dd>
            </div>
          );
        })}
        <dt className="text-arc-text-muted">Mandatory</dt>
        <dd className="text-right tabular-nums">
          {s.mandatory.completed}/{s.mandatory.total}
        </dd>
        <dt className="text-arc-text-muted">Hint uses</dt>
        <dd className="text-right tabular-nums">{s.hintUses}</dd>
        <dt className="text-arc-text-muted">Retries</dt>
        <dd className="text-right tabular-nums">{s.retries}</dd>
        <dt className="text-arc-text-muted">Last activity</dt>
        <dd className="text-right">{s.lastActivityAt ? formatDate(s.lastActivityAt) : "None yet"}</dd>
      </dl>
      <nav aria-label="By skill and topic">
        <h2 className="mb-2 font-display text-base font-semibold">By skill and topic</h2>
        {s.bySkill.length === 0 ? (
          <p className="text-sm text-arc-text-muted">Nothing to break down yet.</p>
        ) : (
          <ul className="space-y-1">
            {s.bySkill.map((k) => (
              <li key={k.id}>
                <button type="button" aria-pressed={filters.skill === k.id && !filters.topic} onClick={() => onPick({ skill: k.id })} className={row(filters.skill === k.id && !filters.topic)} aria-label={`${k.title}, ${k.completed} of ${k.total} completed`}>
                  <span className="font-medium">{k.title}</span>
                  <span className="tabular-nums text-arc-text-muted">
                    {k.completed}/{k.total}
                  </span>
                </button>
                <ul className="ml-3 space-y-1 border-l border-arc-border pl-2">
                  {s.byTopic
                    .filter((t) => t.skillId === k.id)
                    .map((t) => (
                      <li key={t.id}>
                        <button type="button" aria-pressed={filters.topic === t.id} onClick={() => onPick({ skill: k.id, topic: t.id })} className={row(filters.topic === t.id)} aria-label={`${t.title}, ${t.completed} of ${t.total} completed`}>
                          <span>{t.title}</span>
                          <span className="tabular-nums text-arc-text-muted">
                            {t.completed}/{t.total}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </nav>
    </div>
  );
}

type Opt = { id: string; label: string };
// Option titles come from existing metadata only: the curriculum (every published topic, fixtures included), then the progress
// summary, then the exercises already loaded. The ids stay the values used for filtering and in the URL.
function useOptions(s: Summary | null, cur: Curriculum | null, rows: ExerciseListItem[]) {
  return useMemo(() => {
    const skills = new Map<string, string>();
    const topics = new Map<string, { label: string; skillId: string | null }>();
    for (const k of cur?.skills ?? []) {
      for (const t of k.topics) if (t.exerciseCount > 0) {
        skills.set(k.id, k.title);
        topics.set(t.id, { label: t.title, skillId: k.id });
      }
    }
    for (const k of s?.bySkill ?? []) if (!skills.has(k.id)) skills.set(k.id, k.title);
    for (const t of s?.byTopic ?? []) if (!topics.has(t.id)) topics.set(t.id, { label: t.title, skillId: t.skillId });
    for (const e of rows) {
      if (!skills.has(e.skill.id)) skills.set(e.skill.id, e.skill.title);
      for (const t of e.topics) if (!topics.has(t.id)) topics.set(t.id, { label: t.title, skillId: e.skill.id });
    }
    return {
      skills: [...skills].map(([id, label]): Opt => ({ id, label })),
      topics: [...topics].map(([id, v]) => ({ id, label: v.label, skillId: v.skillId })),
    };
  }, [s, cur, rows]);
}

function Filters({ opts, filters, set }: { opts: ReturnType<typeof useOptions>; filters: ListFilters; set: (f: ListFilters) => void }) {
  const skills = opts.skills;
  const topics = opts.topics.filter((t) => !filters.skill || t.skillId === filters.skill);
  const sel = (label: string, key: (typeof FILTER_KEYS)[number], any: string, options: { id: string; label: string }[]) => (
    <label className="block min-w-0 text-xs text-arc-text-muted">
      {label}
      <SelectBox className="mt-1">
      <select
        className={`${field} ${selectClass} min-w-0 max-w-full truncate`}
        value={filters[key] ?? ""}
        onChange={(e) => set({ ...filters, [key]: e.target.value || undefined, ...(key === "skill" ? { topic: undefined } : {}) })}
      >
        <option value="">{any}</option>
        {filters[key] && !options.some((o) => o.id === filters[key]) && <option value={filters[key]}>{filters[key]}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      </SelectBox>
    </label>
  );
  const active = FILTER_KEYS.some((k) => filters[k]);
  return (
    <form role="search" aria-label="Filter exercises" onSubmit={(e) => e.preventDefault()} className="grid grid-cols-1 gap-3 tablet:grid-cols-2 desktop:grid-cols-[repeat(4,1fr)_auto] desktop:items-end">
      {sel("Skill", "skill", "All skills", skills)}
      {sel("Topic", "topic", "All topics", topics.map((t) => ({ id: t.id, label: t.label })))}
      {sel("Type", "type", "All types", TYPES.map((t) => ({ id: t, label: typeLabel(t) })))}
      {sel("Status", "status", "Any status", STATUSES.map((t) => ({ id: t, label: statusLabel(t) })))}
      <button type="button" className={`${btn} tablet:col-span-2 desktop:col-span-1`} disabled={!active} onClick={() => set({})}>
        <Icon name="close" size={14} /> Clear filters
      </button>
    </form>
  );
}

function Row({ e, bp }: { e: ExerciseListItem; bp: Breakpoint }) {
  const st = e.state;
  const topic = e.topics.map((t) => t.title).join(", ");
  if (bp === "mobile") {
    // Compact card: title row, topic, metadata, badges, footer. No separate status column.
    return (
      <li>
        <Link to={`/practice/${encodeURIComponent(e.id)}`} className="block rounded-arc-card border border-arc-border bg-arc-surface px-3.5 py-3 hover:bg-arc-hover">
          <span className="flex items-start gap-2.5">
            <StatusGlyph status={st.status} size={20} />
            <span className="min-w-0 flex-1 break-words font-display text-[15px] leading-snug font-semibold">{e.title}</span>
          </span>
          <span className="mt-1 block pl-[30px] text-[13px] text-arc-text-nav break-words">{topic}</span>
          <span className="mt-1 block pl-[30px] text-xs text-arc-text-muted">
            {typeLabel(e.type)} · {difficultyLabel(e.difficulty)} · {e.estimatedMinutes} min
          </span>
          {(e.fixture || e.mandatory || (st.completedBefore && st.status !== "completed")) && (
            <span className="mt-1.5 flex flex-wrap gap-1.5 pl-[30px]">
              {e.fixture && <Badge>Fixture</Badge>}
              {e.mandatory && <Badge>Mandatory</Badge>}
              {st.completedBefore && st.status !== "completed" && <Badge>Completed before</Badge>}
            </span>
          )}
          <span className="mt-1.5 block pl-[30px] text-xs text-arc-text-muted">
            <span className="text-arc-text">{statusLabel(st.status)}</span> · Hints {st.hintsUnlocked} of 3 · Retries {st.retryCount}
          </span>
        </Link>
      </li>
    );
  }
  return (
    <li>
      <Link to={`/practice/${encodeURIComponent(e.id)}`} className="flex items-start gap-3 rounded-arc-card border border-arc-border bg-arc-surface px-[18px] py-3.5 hover:bg-arc-hover">
        <StatusGlyph status={st.status} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-display text-[15px] font-semibold desktop:text-base">{e.title}</span>
            {e.fixture && <Badge>Fixture</Badge>}
            {e.mandatory && <Badge>Mandatory</Badge>}
            {st.completedBefore && st.status !== "completed" && <Badge>Completed before</Badge>}
          </span>
          <span className="mt-1 block text-xs text-arc-text-muted">
            {typeLabel(e.type)} · {difficultyLabel(e.difficulty)} · {e.estimatedMinutes} min · {topic}
          </span>
        </span>
        <span className="flex-none text-right text-xs text-arc-text-muted">
          <span className="block text-sm text-arc-text">{statusLabel(st.status)}</span>
          Hints {st.hintsUnlocked} of 3 · Retries {st.retryCount}
        </span>
      </Link>
    </li>
  );
}

export default function Practice() {
  const bp = useBreakpoint();
  const [params, setParams] = useSearchParams();
  const filters: ListFilters = {};
  for (const k of FILTER_KEYS) {
    const v = params.get(k);
    if (v) filters[k] = v;
  }
  const key = JSON.stringify(filters);
  const list = useFetch(() => listExercises(filters), `list:${key}`, { refreshOnVisible: true });
  const sum = useFetch(getSummary, "summary", { refreshOnVisible: true });
  const setFilters = (f: ListFilters) => {
    const next = new URLSearchParams();
    for (const k of FILTER_KEYS) if (f[k]) next.set(k, f[k] as string);
    setParams(next, { replace: false });
  };
  const cur = useFetch(getCurriculum, "curriculum");
  const summary = sum.status === "ready" ? sum.data : null;
  const rows = list.status === "ready" ? list.data : EMPTY_ROWS;
  const opts = useOptions(summary, cur.status === "ready" ? cur.data : null, rows);
  const active = FILTER_KEYS.some((k) => filters[k]);
  const panel = sum.status === "ready" ? <Breakdown s={sum.data} filters={filters} onPick={setFilters} /> : sum.status === "error" ? <ErrorNote message={sum.message} onRetry={sum.retry} /> : <LoadingNote what="progress" />;

  return (
    <>
      <PageHeader title="Practice" subtitle="Exercises you complete in your own editor. ARC does not run or check your code." />
      <PracticeTabs />
      <div className="grid gap-6 tablet:grid-cols-[232px_1fr] desktop:grid-cols-[320px_1fr]">
        <aside aria-label="Progress and breakdown" className="min-w-0">
          {bp === "mobile" ? (
            <div className="space-y-3">
              {summary && (
                <div className="rounded-arc-card border border-arc-border bg-arc-surface p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-arc-text-muted">Practical completion</p>
                  <p className="mt-1 font-display text-[34px] leading-none font-semibold">{summary.overall.percent}%</p>
                  <p className="mt-1 text-sm">
                    {summary.overall.completed} of {summary.overall.total} · <span className="text-arc-text-muted">Self-attested. Fixtures excluded.</span>
                  </p>
                </div>
              )}
              <Disclosure title="Breakdown">{panel}</Disclosure>
              <Disclosure title="Filters" meta={active ? "Active" : undefined} defaultOpen={active}>
                <Filters opts={opts} filters={filters} set={setFilters} />
              </Disclosure>
            </div>
          ) : (
            <div className="rounded-arc-panel border border-arc-border bg-arc-surface p-[14px] desktop:p-5">{panel}</div>
          )}
        </aside>
        <section aria-label="Exercises" className="min-w-0 space-y-4">
          {bp !== "mobile" && <Filters opts={opts} filters={filters} set={setFilters} />}
          {list.status === "loading" && <LoadingNote what="exercises" />}
          {list.status === "error" && (
            <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
              <h2 className="text-base font-medium">Could not load exercises</h2>
              <p className="mt-2 text-sm text-arc-text-muted">{list.message} Your filters are kept.</p>
              <button type="button" onClick={list.retry} className={`${btnPrimary} mt-4`}>
                Retry
              </button>
            </section>
          )}
          {list.status === "ready" &&
            (list.data.length === 0 ? (
              active ? (
                <EmptyState title="No exercises match these filters">
                  <button type="button" onClick={() => setFilters({})} className={btn}>
                    Clear filters
                  </button>
                </EmptyState>
              ) : (
                <EmptyState title="No exercises published yet">Exercises appear here after they have been written, verified and published.</EmptyState>
              )
            ) : (
              <>
                <p className="text-sm text-arc-text-muted" aria-live="polite">
                  {list.data.length} {list.data.length === 1 ? "exercise" : "exercises"}
                  {list.data.some((e) => e.fixture) && `, ${list.data.filter((e) => e.fixture).length} of them ${list.data.filter((e) => e.fixture).length === 1 ? "a fixture" : "fixtures"}`}
                </p>
                <ul className="space-y-2.5">
                  {list.data.map((e) => (
                    <Row key={e.id} e={e} bp={bp} />
                  ))}
                </ul>
              </>
            ))}
        </section>
      </div>
    </>
  );
}
