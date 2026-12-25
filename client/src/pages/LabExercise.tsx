import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Disclosure } from "../components/Disclosure";
import { PageHeader } from "../components/PageHeader";
import { InlineRetry, StatusGlyph, Tag, btn, btnPrimary } from "../components/practice/bits";
import { Md } from "../components/practice/Markdown";
import { Icon } from "../components/shell/Icon";
import { useFetch } from "../hooks/useFetch";
import { errorMessage, isApiFailure } from "../lib/api";
import { formatDateIst, withSavedNote } from "../lib/format";
import { newId } from "../lib/interviews";
import { DIMENSION_LABEL, SKILL_STATUS, completeLab, getLabExercise, retryLab, setLabCheck, submitLabExplanation, unlockLabHint, type CheckKey, type LabExercise as Ex, type LabSubmission } from "../lib/lab";
import { LoadingNote } from "./Curriculum";

const KIND = { positive: "Positive", negative: "Negative", edge: "Edge case" } as const;
const SELF: Exclude<CheckKey, "explanation">[] = ["independent", "testing", "debugging", "requirementChange"];
const panel = "rounded-arc-card border border-arc-border bg-arc-surface p-4 max-[767px]:p-3.5";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mb-6">
      <h2 className="mb-2 font-display text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Feedback({ s }: { s: LabSubmission }) {
  const ev = s.evaluation;
  return (
    <li className={panel}>
      <p className="text-xs text-arc-text-muted">Explanation {s.attempt} · {formatDateIst(s.createdAt)} · {s.status === "evaluated" ? "Evaluated" : "Saved, not evaluated yet"}</p>
      <p className="mt-2 text-sm break-words whitespace-pre-wrap">{s.explanation}</p>
      {ev && (
        <div className="mt-4 border-t border-arc-border pt-4">
          <p className="font-display text-xl font-bold">Score {ev.score} <span className="text-sm font-normal text-arc-text-muted">of 100 · diagnostic feedback, not a pass mark</span></p>
          <p className="mt-2 text-sm">{ev.summary}</p>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm tablet:grid-cols-2">
            {Object.entries(ev.dimensions).map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-arc-border py-1"><dt className="text-arc-text-muted">{DIMENSION_LABEL[k] ?? k}</dt><dd className="flex-none font-semibold">{v === null ? "n/a" : `${v} / 10`}</dd></div>)}
          </dl>
          {([["Strengths", ev.strengths], ["Mistakes", ev.mistakes], ["Gaps", ev.gaps], ["How to improve", ev.improvements]] as const).map(([h, items]) => items && items.length > 0 && (
            <div key={h} className="mt-4"><h3 className="text-sm font-semibold">{h}</h3><ul className="mt-1 list-disc pl-5 text-sm text-arc-text-nav">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          ))}
        </div>
      )}
    </li>
  );
}

export default function LabExercise() {
  const { exerciseId = "" } = useParams();
  const state = useFetch(() => getLabExercise(exerciseId), `labx:${exerciseId}`, { refreshOnVisible: true });
  const [ex, setEx] = useState<Ex | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);
  const [subErr, setSubErr] = useState<string | null>(null);
  const [confirmRetry, setConfirmRetry] = useState(false);
  useEffect(() => {
    if (state.status === "ready") setEx(state.data);
  }, [state.status === "ready" ? state.data : null]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn: () => Promise<Ex>, fallback?: string) => {
    setBusy(true);
    setNote(null);
    try {
      setEx(await fn());
    } catch (e) {
      setNote(fallback ?? errorMessage(e));
      const fresh = isApiFailure(e) ? (e.body as { exercise?: Ex } | undefined)?.exercise : undefined;
      if (fresh) setEx(fresh); // a conflict returns the current state
    } finally {
      setBusy(false);
      setConfirmRetry(false);
    }
  };
  const submit = async (id: string, text: string) => {
    setBusy(true);
    setSubErr(null);
    try {
      const r = await submitLabExplanation(exerciseId, id, text);
      setEx(r.exercise);
      setFailed(null);
      setDraft("");
    } catch (e) {
      setFailed({ id, text });
      setSubErr(errorMessage(e));
      const fresh = isApiFailure(e) ? (e.body as { exercise?: Ex } | undefined)?.exercise : undefined;
      if (fresh) setEx(fresh); // shows the saved (pending) explanation
    } finally {
      setBusy(false);
    }
  };

  const completed = ex?.state.status === "completed";
  return (
    <>
      <PageHeader title={ex?.title ?? "Lab exercise"} subtitle={ex ? `${ex.categoryLabel} · ${ex.project}` : undefined}>
        <Link to="/lab" className={btn}>All exercises</Link>
      </PageHeader>
      {state.status === "loading" && <LoadingNote what="exercise" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">{state.httpStatus === 404 ? "This exercise is not available." : "Could not load this exercise"}</h2>
          {state.httpStatus !== 404 && <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>}
          <div className="mt-3">{state.httpStatus === 404 ? <Link to="/lab" className={btn}>Back to the Lab</Link> : <InlineRetry onClick={state.retry} />}</div>
        </section>
      )}
      {ex && (
        <div className="max-w-[820px]">
          <p data-meta="header" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-arc-text-muted">
            {/* The icon and its status text stay together; the size line wraps on its own, so an icon can never sit alone on a line. */}
            <span data-meta="status" className="inline-flex min-w-0 items-center gap-1.5">
              <StatusGlyph status={ex.state.status === "not_started" ? "not_started" : ex.state.status} size={18} />
              <span className="min-w-0 break-words">{ex.state.status === "completed" ? `Completed ${formatDateIst(ex.state.lastCompletedAt)}` : ex.state.status === "in_progress" ? "In progress" : "Not started"}</span>
            </span>
            <span data-meta="size" className="min-w-0 capitalize">{ex.difficulty} · about {ex.estimatedMinutes} min</span>
            {ex.fixture && <Tag dashed>Fixture</Tag>}
            {ex.state.completionCount > 0 && !completed && <Tag dashed icon="reopen">Completed before</Tag>}
          </p>

          {(ex.warnings.prerequisites.length > 0 || ex.warnings.dependencies.length > 0) && (
            <div role="note" aria-label="Prerequisite warnings" className="mb-5 rounded-arc-card border border-arc-border-strong bg-arc-raised p-4 text-sm">
              <p className="inline-flex items-center gap-2 font-semibold"><Icon name="alert" size={16} /> You can still do this exercise.</p>
              {ex.warnings.prerequisites.length > 0 && (
                <p className="mt-2">Prerequisite not completed: {ex.warnings.prerequisites.map((p, i) => <span key={p.id}>{i > 0 ? ", " : ""}<Link to={p.link} className="underline">{p.title}</Link> ({SKILL_STATUS[p.status] ?? p.status})</span>)}.</p>
              )}
              {ex.warnings.dependencies.length > 0 && (
                <p className="mt-2">Recommended first: {ex.warnings.dependencies.map((d, i) => <span key={d.id}>{i > 0 ? ", " : ""}<Link to={`/lab/${d.id}`} className="underline">{d.title}</Link></span>)} (not completed).</p>
              )}
            </div>
          )}
          {ex.skills.length > 0 && (
            <p className="mb-5 text-sm text-arc-text-muted">Related learning: {ex.skills.map((s, i) => <span key={s.id}>{i > 0 ? ", " : ""}<Link to={s.link} className="underline">{s.title}</Link></span>)}</p>
          )}
          <p role="note" className="mb-6 text-sm text-arc-text-muted">Build this in your own editor. ARC does not run, review or verify your code or your test runs: the first four checks below are your own confirmation.</p>

          <Section title="Objective"><p className="text-sm">{ex.objective}</p></Section>
          <Section title="Requirements"><Md source={ex.requirements} title="Requirements" /></Section>
          {ex.constraints.length > 0 && <Section title="Constraints"><ul className="list-disc pl-5 text-sm">{ex.constraints.map((c, i) => <li key={i}>{c}</li>)}</ul></Section>}
          <Section title="Expected behaviour"><Md source={ex.expectedBehaviour} title="Expected behaviour" /></Section>
          <Section title="Test scenarios">
            <ul className="space-y-2">
              {ex.testScenarios.map((t, i) => (
                <li key={i} className={panel}>
                  <p className="text-xs font-semibold tracking-[0.1em] text-arc-text-muted uppercase">{KIND[t.kind]}</p>
                  <p className="mt-1 font-display text-[14.5px] font-semibold">{t.name}</p>
                  <p className="mt-1 text-sm">{t.description}</p>
                  <p className="mt-1 text-sm text-arc-text-nav">Expected: {t.expected}</p>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Hints">
            <p className="mb-2 text-sm text-arc-text-muted">{ex.state.hintsUnlocked} of 3 used. No timer and no penalty; each hint unlocks only when you ask for it.</p>
            <ol className="space-y-2">
              {ex.hints.map((h, i) => <li key={i} className={panel}><p className="mb-1 text-xs text-arc-text-muted">Hint {i + 1} · {["Concept", "Approach", "Partial skeleton"][i]}</p><Md source={h} title={`Hint ${i + 1}`} /></li>)}
            </ol>
            {ex.state.hintsUnlocked < 3 && (
              <button type="button" className={`${btn} mt-3 max-[767px]:w-full`} disabled={busy} onClick={() => void act(() => unlockLabHint(ex.id, ex.state.hintsUnlocked + 1))}>
                Show hint {ex.state.hintsUnlocked + 1}
              </button>
            )}
          </Section>

          <Disclosure className="mb-3" title="Debugging guidance" meta="diagnose it yourself first"><Md source={ex.debuggingGuidance} title="Debugging guidance" /></Disclosure>
          <Disclosure className="mb-6" title="Small requirement change" meta="check 4"><Md source={ex.requirementChange} title="Requirement change" /></Disclosure>

          <Section title="Completion checklist">
            <div className={panel}>
              <ul className="space-y-3">
                {SELF.map((k) => (
                  <li key={k}>
                    <label className="flex items-start gap-3 text-sm">
                      <input type="checkbox" className="mt-0.5 size-5" checked={ex.state.checks[k]} disabled={busy || completed} onChange={(e) => void act(() => setLabCheck(ex.id, k, e.target.checked))} />
                      <span>{ex.checkLabels[k]}</span>
                    </label>
                  </li>
                ))}
                <li className="flex items-start gap-3 text-sm">
                  <span className="mt-0.5 inline-flex size-5 flex-none items-center justify-center">{ex.state.checks.explanation ? <Icon name="check" size={16} /> : <Icon name="clock" size={16} className="text-arc-text-muted" />}</span>
                  <span>{ex.checkLabels.explanation}{ex.state.checks.explanation ? "" : " (submit your written explanation below; any successful evaluation counts, whatever the score)"}</span>
                </li>
              </ul>
              {note && <p role="alert" className="mt-3 text-sm text-arc-danger">{note}</p>}
              {completed ? (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <p className="min-w-0 flex-1 basis-56 text-sm">Completed. The reference solution stays unlocked.</p>
                  <button type="button" className={btn} disabled={busy} onClick={() => setConfirmRetry(true)}>Practise again</button>
                </div>
              ) : (
                <button type="button" className={`${btnPrimary} mt-4 max-[767px]:w-full`} disabled={busy || !ex.canComplete} onClick={() => void act(() => completeLab(ex.id))}>Mark exercise completed</button>
              )}
              {!completed && !ex.canComplete && <p className="mt-2 text-xs text-arc-text-muted">All five checks are required.</p>}
            </div>
          </Section>

          <Section title="Written technical explanation">
            <Md source={ex.explanationInstructions} title="Explanation instructions" />
            {!ex.aiAvailable && <p role="status" className="mt-2 text-sm text-arc-text-muted">The AI evaluator is not available right now. Your explanation is saved and can be evaluated later by sending it again.</p>}
            <label htmlFor="explanation" className="mt-3 block text-xs text-arc-text-muted">Your explanation (written in your own words)</label>
            <textarea id="explanation" className="mt-1 min-h-48 w-full rounded-arc-control border border-arc-border-strong bg-arc-surface p-3 text-sm text-arc-text" maxLength={ex.maxExplanationChars} value={draft} onChange={(e) => setDraft(e.target.value)} disabled={busy} />
            <p className="mt-1 text-xs text-arc-text-muted">{draft.length} / {ex.maxExplanationChars}</p>
            {subErr && (
              <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-arc-card border border-arc-danger/60 bg-arc-surface p-3 text-sm">
                <span className="min-w-0 flex-1 basis-56">{withSavedNote(subErr, "Your explanation is saved.")}</span>
                {failed && <InlineRetry disabled={busy} onClick={() => void submit(failed.id, failed.text)} />}
              </div>
            )}
            <button type="button" className={`${btnPrimary} mt-3 max-[767px]:w-full`} disabled={busy || draft.trim().length === 0} onClick={() => void submit(newId(), draft.trim())}>{busy ? "Working…" : "Submit for evaluation"}</button>
            <p className="mt-2 text-xs text-arc-text-muted">The evaluator reads only this explanation. It does not see or run your code.</p>
          </Section>

          {ex.submissions.length > 0 && <Section title="Evaluation history"><ul className="space-y-3">{[...ex.submissions].reverse().map((s) => <Feedback key={s.id} s={s} />)}</ul></Section>}

          <Section title="Reference solution">
            {ex.solutionUnlocked && ex.solution ? (
              <div className={panel}><p className="mb-2 text-xs text-arc-text-muted">Unlocked after your first completed run. It stays available, also while you practise again.</p><Md source={ex.solution} title="Reference solution" /></div>
            ) : (
              <div className="rounded-arc-card border border-dashed border-arc-border-strong bg-arc-surface p-4 text-sm text-arc-text-muted"><span className="inline-flex items-center gap-2"><Icon name="lock" size={16} /> Locked until all five checks are satisfied and you complete the exercise. No timer, no minimum score.</span></div>
            )}
          </Section>
        </div>
      )}
      {confirmRetry && ex && (
        <ConfirmDialog title="Practise this exercise again?" confirmLabel="Practise again" onCancel={() => setConfirmRetry(false)} onConfirm={() => void act(() => retryLab(ex.id))} busy={busy}>
          The five checks start over for this run. Your earlier completion, evaluations and the unlocked reference solution are kept.
        </ConfirmDialog>
      )}
    </>
  );
}
