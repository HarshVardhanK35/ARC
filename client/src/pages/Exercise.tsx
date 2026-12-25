import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Disclosure } from "../components/Disclosure";
import { PageHeader } from "../components/PageHeader";
import { Coach } from "../components/practice/Coach";
import { Badge, StatusGlyph, btn, btnPrimary, linkClass } from "../components/practice/bits";
import { fenced, Md } from "../components/practice/Markdown";
import { Icon } from "../components/shell/Icon";
import { useBreakpoint } from "../hooks/useBreakpoint";
import { useFocus } from "../context/FocusContext";
import { stickyBottom, stickyTop } from "../lib/layout";
import { useFetch } from "../hooks/useFetch";
import { errorMessage, isApiFailure } from "../lib/api";
import { difficultyLabel, formatDate, statusLabel, typeLabel } from "../lib/format";
import { completeExercise, getExercise, nextHint, refreshedExercise, retryExercise, startExercise, type ExerciseDetail } from "../lib/practice";
import { LoadingNote } from "./Curriculum";

const card = "rounded-arc-panel border border-arc-border bg-arc-surface";
const H2 = ({ children }: { children: ReactNode }) => <h2 className="mb-2 font-display text-lg font-semibold">{children}</h2>;

function TestsTable({ ex }: { ex: ExerciseDetail }) {
  return (
      <div className="overflow-x-auto rounded-arc-button border border-arc-border" tabIndex={0} role="region" aria-label="Public tests">
        <table className="w-full min-w-[420px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-arc-border-strong text-xs text-arc-text-muted">
              <th className="p-2.5 font-semibold">Name</th>
              <th className="p-2.5 font-semibold">Input</th>
              <th className="p-2.5 font-semibold">Expected</th>
            </tr>
          </thead>
          <tbody>
            {ex.publicTestCases.map((t) => (
              <tr key={t.name} className="border-b border-arc-border last:border-0">
                <td className="p-2.5">{t.name}</td>
                <td className="p-2.5 font-mono text-[13px]">{t.input}</td>
                <td className="p-2.5 font-mono text-[13px]">{t.expected}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
  );
}

function Statement({ ex }: { ex: ExerciseDetail }) {
  return (
    <div className={`${card} space-y-6 p-5 desktop:px-6 desktop:py-[22px]`}>
      <section aria-label="Requirements and constraints">
        <H2>Requirements and constraints</H2>
        <Md source={ex.prompt} title={ex.title} />
      </section>
      <section aria-label="Deliverables">
        <H2>Deliverables</H2>
        <ul className="list-disc space-y-1 pl-5 text-[15px]">
          {ex.deliverables.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      </section>
      {ex.type !== "prediction" && ex.publicTestCases.length > 0 && (
        <section aria-label="Expected outputs and public tests">
          <H2>Expected outputs and public tests</H2>
          <TestsTable ex={ex} />
        </section>
      )}
      {ex.type !== "prediction" && ex.starterCode && (
        <section aria-label="Starter code">
          <H2>Starter code</H2>
          <Md source={fenced(ex.starterCode)} title="Starter code" />
        </section>
      )}
    </div>
  );
}

function Hints({ ex, busy, onNext }: { ex: ExerciseDetail; busy: boolean; onNext: (level: number) => void }) {
  const names = ["Conceptual direction", "Approach or pseudocode", "Partial skeleton"];
  const used = ex.state.hintsUnlocked;
  return (
    <section aria-label="Hints" className={`${card} px-5 pt-[18px] pb-2 desktop:px-6`}>
      <div className="flex items-baseline justify-between gap-3">
        <H2>Hints</H2>
        <span className="text-xs text-arc-text-muted">
          {used} of {ex.hintsTotal} used
        </span>
      </div>
      <ol className="divide-y divide-arc-border" aria-live="polite">
        {names.map((n, i) => {
          const level = i + 1;
          const hint = ex.hints.find((h) => h.level === level);
          return (
            <li key={level} className="py-3">
              <p className="text-sm font-medium">
                {level}. {n}
              </p>
              {hint ? (
                <div className="mt-2 text-[15px]">
                  <Md source={hint.text} title={`Hint ${level}`} />
                </div>
              ) : level === used + 1 ? (
                <button type="button" className={`${btn} mt-2`} disabled={busy} onClick={() => onNext(level)}>
                  <Icon name="bulb" size={15} /> Show hint {level}
                </button>
              ) : (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-arc-text-muted">
                  <Icon name="lock" size={13} /> Locked
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Solution({ ex }: { ex: ExerciseDetail }) {
  return (
    <section aria-label="Reference solution" className={`${card} p-5`}>
      <H2>Reference solution</H2>
      {ex.solution ? (
        <>
          <p className="mb-3 text-xs text-arc-text-muted">Stays available, including after a retry.</p>
          <Md source={ex.solution.markdown} title="Reference solution" />
        </>
      ) : (
        <p className="inline-flex items-start gap-2 text-sm text-arc-text-muted">
          <Icon name="lock" size={15} className="mt-0.5" /> Unlocks after you mark this exercise completed. There is no timer.
        </p>
      )}
    </section>
  );
}

function CompletionBar({ ex, busy, onComplete, onRetry }: { ex: ExerciseDetail; busy: boolean; onComplete: () => void; onRetry: () => void }) {
  const bp = useBreakpoint();
  const { focus } = useFocus();
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [ex.state.status, ex.state.completionCount]);
  const st = ex.state;
  const mobile = bp === "mobile";
  return (
    <div
      className="sticky z-10 mt-4 border-t border-arc-border bg-arc-bar px-4 py-2 tablet:mt-5 tablet:px-5 tablet:py-3 desktop:px-6"
      style={{ ...stickyBottom(bp), paddingBottom: focus && bp === "mobile" ? "max(8px, env(safe-area-inset-bottom))" : undefined }}
      role="region"
      aria-label="Completion"
    >
      {st.status === "completed" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-2 text-sm">
            <Icon name="check" size={16} />
            <span>
              <span className="font-medium">Completed</span> {!mobile && formatDate(st.lastCompletedAt)} · self-attested
            </span>
          </p>
          <button type="button" className={btn} onClick={onRetry} disabled={busy}>
            <Icon name="retry" size={15} /> Practise again
          </button>
        </div>
      ) : (
        <div className={`flex flex-wrap items-center justify-between ${mobile ? "gap-1" : "gap-3"}`}>
          <div className="min-w-0 flex-1 basis-64">
            <label className={`flex min-h-11 items-start gap-3 text-sm ${mobile ? "py-1.5" : "py-2"}`}>
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-[var(--arc-gold)]" />{mobile ? "I implemented and tested this myself." : "I implemented and tested this myself in my own editor"}
            </label>
            <p className="text-xs text-arc-text-muted">
              {mobile ? "Self-attested. ARC does not verify your code." : "Completion is self-attested. ARC does not verify your code."}
              {!mobile && st.completedBefore && ` Completed before · Retries ${st.retryCount} · last completed ${formatDate(st.lastCompletedAt)}.`}
            </p>
          </div>
          <button type="button" className={`${btnPrimary} ${mobile ? "mt-1 w-full" : "flex-none"}`} disabled={!sure || busy} onClick={onComplete}>
            Mark as completed
          </button>
        </div>
      )}
    </div>
  );
}

function Workspace({ ex, setEx, refresh }: { ex: ExerciseDetail; setEx: (e: ExerciseDetail) => void; refresh: () => void }) {
  const bp = useBreakpoint();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const [tab, setTab] = useState<"statement" | "coach" | "solution">("statement");
  const [open, setOpen] = useState<Record<string, boolean>>({ requirements: true });
  const lesson = ex.topics.find((t) => t.lessonAvailable);

  const act = async (what: string, fn: () => Promise<ExerciseDetail>) => {
    setBusy(true);
    setNotice(null);
    try {
      setEx(await fn());
    } catch (e) {
      const fresh = refreshedExercise(e);
      if (fresh) {
        setEx(fresh);
        setNotice({ kind: "info", text: "Updated on another device. The exercise has been refreshed." });
      } else {
        setNotice({ kind: "error", text: `Could not ${what}. ${errorMessage(e)}` });
        if (isApiFailure(e) && e.status === 404) refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const statement = <Statement ex={ex} />;
  const hints = <Hints ex={ex} busy={busy} onNext={(l) => void act("show the hint", () => nextHint(ex.id, l))} />;
  const coach = (
    <section aria-label="Coach" className={`${card} p-5`}>
      <H2>Coach</H2>
      <Coach exerciseId={ex.id} aiAvailable={ex.ai.available} onAuthError={refresh} />
    </section>
  );
  const solution = <Solution ex={ex} />;
  const st = ex.state;

  const header = (
    <>
      <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <Link to="/practice" className={`${linkClass} inline-flex min-h-8 items-center gap-1.5`}>
          <Icon name="arrowL" size={14} /> Practice
        </Link>
        {lesson && (
          <Link to={`/learning/${ex.skill.id}/${lesson.id}`} className={linkClass}>
            Lesson: {lesson.title}
          </Link>
        )}
      </p>
      <PageHeader title={ex.title}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{typeLabel(ex.type)}</Badge>
          <Badge>{difficultyLabel(ex.difficulty)}</Badge>
          <Badge icon="clock">{ex.estimatedMinutes} min</Badge>
          {ex.mandatory && <Badge>Mandatory</Badge>}
          {ex.fixture && <Badge>Fixture</Badge>}
          <span className="inline-flex items-center gap-1.5 text-sm">
            <StatusGlyph status={st.status} size={18} />
            {statusLabel(st.status)}
          </span>
          {st.status === "not_started" && (
            <button type="button" className={btn} disabled={busy} onClick={() => void act("start the exercise", () => startExercise(ex.id))}>
              Start
            </button>
          )}
        </div>
      </PageHeader>
      {bp === "mobile" && st.completedBefore && (
        <p className="mb-3 text-sm text-arc-text-muted" aria-label="Completion history">
          Completed before · Retries {st.retryCount} · Last completed {formatDate(st.lastCompletedAt)}
        </p>
      )}
      {ex.fixture && <p className="mb-4 rounded-arc-button border border-arc-border-strong bg-arc-raised px-3.5 py-3 text-sm text-arc-text-muted">Fixture exercise: it verifies the practice pipeline and is not counted in your practical completion.</p>}
      {notice && (
        <p role={notice.kind === "error" ? "alert" : "status"} className={`mb-4 rounded-arc-button border px-3.5 py-3 text-sm ${notice.kind === "error" ? "border-arc-danger/60" : "border-arc-border-strong bg-arc-raised"}`}>
          {notice.text}
        </p>
      )}
    </>
  );

  const bar = <CompletionBar ex={ex} busy={busy} onComplete={() => void act("mark the exercise completed", () => completeExercise(ex.id))} onRetry={() => void act("start another attempt", () => retryExercise(ex.id))} />;

  if (bp === "desktop") {
    return (
      <>
        {header}
        <div className="grid grid-cols-[1.08fr_1fr] gap-5">
          <div className="min-w-0 space-y-4">
            {statement}
            {hints}
          </div>
          <div className="min-w-0 space-y-4">
            {coach}
            {solution}
          </div>
        </div>
        {bar}
      </>
    );
  }

  if (bp === "tablet") {
    const tabs = [
      ["statement", "Statement"],
      ["coach", "Coach"],
      ["solution", "Solution"],
    ] as const;
    const move = (e: React.KeyboardEvent, i: number) => {
      const n = e.key === "ArrowRight" ? (i + 1) % 3 : e.key === "ArrowLeft" ? (i + 2) % 3 : -1;
      if (n < 0) return;
      e.preventDefault();
      setTab(tabs[n][0]);
      document.getElementById(`tab-${tabs[n][0]}`)?.focus();
    };
    return (
      <>
        {header}
        <div role="tablist" aria-label="Workspace sections" style={stickyTop(bp)} className="sticky z-10 mb-4 grid grid-cols-3 gap-1 rounded-arc-button border border-arc-border-strong bg-arc-bar p-1">
          {tabs.map(([id, label], i) => (
            <button key={id} id={`tab-${id}`} role="tab" type="button" aria-selected={tab === id} aria-controls={`panel-${id}`} tabIndex={tab === id ? 0 : -1} onKeyDown={(e) => move(e, i)} onClick={() => setTab(id)} className={`min-h-11 rounded-arc-control text-sm ${tab === id ? "bg-arc-raised font-semibold text-arc-text ring-1 ring-inset ring-arc-text-muted" : "text-arc-text-nav"}`}>
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="panel-statement" aria-labelledby="tab-statement" hidden={tab !== "statement"} className="space-y-4">
          {statement}
          {hints}
        </div>
        <div role="tabpanel" id="panel-coach" aria-labelledby="tab-coach" hidden={tab !== "coach"}>
          {coach}
        </div>
        <div role="tabpanel" id="panel-solution" aria-labelledby="tab-solution" hidden={tab !== "solution"}>
          {solution}
        </div>
        {bar}
      </>
    );
  }

  const sec = (id: string, title: string, node: ReactNode, meta?: string) => (
    <Disclosure key={id} title={title} meta={meta} open={!!open[id]} onToggle={(v) => setOpen((o) => ({ ...o, [id]: v }))}>
      {node}
    </Disclosure>
  );
  return (
    <>
      {header}
      <div className="space-y-3">
        {sec("requirements", "Requirements", <Md source={ex.prompt} title={ex.title} />)}
        {sec(
          "deliverables",
          "Deliverables",
          <ul className="list-disc space-y-1 pl-5 text-[15px]">
            {ex.deliverables.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
        {ex.type !== "prediction" && ex.publicTestCases.length > 0 && sec("tests", "Public tests", <TestsTable ex={ex} />, `${ex.publicTestCases.length} cases`)}
        {ex.type !== "prediction" && ex.starterCode && sec("starter", "Starter code", <Md source={fenced(ex.starterCode)} title="Starter code" />)}
        {sec("hints", "Hints", hints, `${st.hintsUnlocked} of ${ex.hintsTotal} used`)}
        {sec("coach", "Coach", <Coach exerciseId={ex.id} aiAvailable={ex.ai.available} onAuthError={refresh} />)}
        {sec("solution", "Reference solution", solution)}
      </div>
      {bar}
    </>
  );
}

export default function Exercise() {
  const { exerciseId = "" } = useParams();
  const state = useFetch(() => getExercise(exerciseId), exerciseId, { refreshOnVisible: true });
  const [local, setLocal] = useState<ExerciseDetail | null>(null);
  const data = state.status === "ready" ? state.data : null;
  useEffect(() => setLocal(null), [data]);

  if (state.status === "loading") return <LoadingNote what="exercise" />;
  if (state.status === "error") {
    if (state.httpStatus === 404)
      return (
        <section className="rounded-arc-card border border-dashed border-arc-border-strong bg-arc-surface p-6" aria-label="Not available">
          <h1 className="font-display text-xl font-semibold">This exercise is not available.</h1>
          <Link to="/practice" className={`${btnPrimary} mt-4`}>
            Back to Practice
          </Link>
        </section>
      );
    return (
      <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
        <h1 className="text-base font-medium">Could not load this exercise</h1>
        <p className="mt-2 text-sm text-arc-text-muted">Check your connection and try again.</p>
        <button type="button" onClick={state.retry} className={`${btnPrimary} mt-4`}>
          Retry
        </button>
      </section>
    );
  }
  return <Workspace key={exerciseId} ex={local ?? state.data} setEx={setLocal} refresh={state.refresh} />;
}
