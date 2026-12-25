import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { InlineRetry, Tag, btn, btnPrimary } from "../components/practice/bits";
import { Md } from "../components/practice/Markdown";
import { useFetch } from "../hooks/useFetch";
import { errorMessage } from "../lib/api";
import { formatDateIst, withSavedNote } from "../lib/format";
import { newId } from "../lib/interviews";
import { DIMENSION_LABEL, getTrackQuestion, OWNERSHIP_LABEL, submitTrackAnswer, type Submission } from "../lib/tracks";
import { LoadingNote } from "./Curriculum";

function Result({ s }: { s: Submission }) {
  const ev = s.evaluation;
  return (
    <li className="rounded-arc-card border border-arc-border bg-arc-surface p-4 max-[767px]:p-3.5">
      <p className="text-xs text-arc-text-muted">Answer {s.attempt} · {formatDateIst(s.createdAt)} · {s.status === "evaluated" ? "Evaluated" : "Saved, not evaluated yet"}</p>
      <p className="mt-2 break-words text-sm whitespace-pre-wrap">{s.answer}</p>
      {ev && (
        <div className="mt-4 border-t border-arc-border pt-4">
          <p className="font-display text-xl font-bold">Score {ev.score} <span className="text-sm font-normal text-arc-text-muted">of 100 · this is feedback, not a pass mark</span></p>
          <p className="mt-2 text-sm">{ev.summary}</p>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm tablet:grid-cols-2">
            {Object.entries(ev.dimensions).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-arc-border py-1"><dt className="text-arc-text-muted">{DIMENSION_LABEL[k] ?? k}</dt><dd className="font-semibold">{v === null ? "Not applicable" : `${v} / 10`}</dd></div>
            ))}
          </dl>
          {ev.mistakes.length > 0 && (<><h3 className="mt-4 text-sm font-semibold">Mistakes and gaps</h3><ul className="mt-1 list-disc pl-5 text-sm text-arc-text-nav">{ev.mistakes.map((m, i) => <li key={i}>{m}</li>)}</ul></>)}
          {ev.improvements.length > 0 && (<><h3 className="mt-4 text-sm font-semibold">How to improve</h3><ul className="mt-1 list-disc pl-5 text-sm text-arc-text-nav">{ev.improvements.map((m, i) => <li key={i}>{m}</li>)}</ul></>)}
          {s.referenceAnswer && (<><h3 className="mt-4 text-sm font-semibold">Reference answer</h3><div className="mt-1 rounded-arc-control border border-arc-border-strong bg-arc-raised p-3"><Md source={s.referenceAnswer} title="Reference answer" /></div></>)}
        </div>
      )}
    </li>
  );
}

export default function TrackQuestion() {
  const { kind = "experience", questionId = "" } = useParams();
  const state = useFetch(() => getTrackQuestion(questionId), `question:${questionId}`);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; answer: string } | null>(null); // the exact submission to resend with the same id
  const back = `/practice/tracks/${kind}`;
  const q = state.status === "ready" ? state.data : null;

  const submit = async (id: string, answer: string) => {
    setBusy(true);
    setErr(null);
    try {
      await submitTrackAnswer(questionId, id, answer);
      setFailed(null);
      setDraft("");
      state.refresh();
    } catch (e) {
      setFailed({ id, answer });
      setErr(errorMessage(e));
      state.refresh(); // shows the saved (pending) answer from the server
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title={q?.title ?? "Question"} subtitle={q ? `${q.track.title}${q.track.kind === "experience" ? ` · ${OWNERSHIP_LABEL[q.ownership]}` : ""}` : undefined}>
        <Link to={back} className={btn}>Back to list</Link>
      </PageHeader>
      {state.status === "loading" && <LoadingNote what="question" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">{state.httpStatus === 404 ? "This question is not available." : "Could not load this question"}</h2>
          {state.httpStatus !== 404 && <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>}
          <div className="mt-3">{state.httpStatus === 404 ? <Link to={back} className={btn}>Back to the list</Link> : <InlineRetry onClick={state.retry} />}</div>
        </section>
      )}
      {q && (
        <>
          {q.fixture && <p className="mb-3"><Tag dashed>Fixture</Tag></p>}
          <section aria-label="Question" className="max-w-[720px] rounded-arc-card border border-arc-border-strong bg-arc-raised p-4">
            <Md source={q.prompt} title={q.title} />
            {q.track.kind === "experience" && <p className="mt-3 text-xs text-arc-text-muted">Describe only what you actually did. {OWNERSHIP_LABEL[q.ownership]}: claims beyond your real part are marked down.</p>}
          </section>
          {!q.unlocked ? (
            <section aria-label="Locked" className="mt-4 max-w-[720px] rounded-arc-card border border-dashed border-arc-border-strong bg-arc-surface p-4">
              <h2 className="text-base font-medium">Study the learning first</h2>
              <p className="mt-1 text-sm text-arc-text-muted">Written-answer evaluation unlocks when you have marked the linked learning as studied.</p>
              <ul className="mt-3 space-y-1.5 text-sm">
                {q.units.map((u) => <li key={u.id}>{u.completed ? "Studied: " : "Not studied: "}<Link className="underline" to={`/practice/tracks/${kind}/learn/${u.id}`}>{u.title}</Link></li>)}
              </ul>
            </section>
          ) : (
            <section aria-label="Answer form" className="mt-4 max-w-[720px]">
              {!q.aiAvailable && <p role="status" className="mb-3 text-sm text-arc-text-muted">The AI evaluator is not available right now. Your answer is saved and can be evaluated later by sending it again.</p>}
              <label htmlFor="answer" className="block text-xs text-arc-text-muted">Your answer (typed, in your own words)</label>
              <textarea id="answer" className="mt-1 min-h-40 w-full rounded-arc-control border border-arc-border-strong bg-arc-surface p-3 text-sm text-arc-text" maxLength={q.maxAnswerChars} value={draft} onChange={(e) => setDraft(e.target.value)} disabled={busy} />
              <p className="mt-1 text-xs text-arc-text-muted">{draft.length} / {q.maxAnswerChars}</p>
              {err && (
                <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-arc-card border border-arc-danger/60 bg-arc-surface p-3 text-sm">
                  <span className="min-w-0 flex-1 basis-56">{withSavedNote(err, "Your answer is saved.")}</span>
                  {failed && <InlineRetry disabled={busy} onClick={() => void submit(failed.id, failed.answer)} />}
                </div>
              )}
              <button type="button" className={`${btnPrimary} mt-3 max-[767px]:w-full`} disabled={busy || draft.trim().length === 0} onClick={() => void submit(newId(), draft.trim())}>{busy ? "Evaluating…" : "Submit for evaluation"}</button>
            </section>
          )}
          {q.submissions.length > 0 && (
            <section aria-label="Answer history" className="mt-8 max-w-[720px]">
              <h2 className="mb-2 font-display text-lg font-semibold">Your answers</h2>
              <ul className="space-y-3">{[...q.submissions].reverse().map((s) => <Result key={s.id} s={s} />)}</ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
